/**
 * Squadrats "aantikken": a tile counts once your track is inside it, so the
 * cheapest way to catch it is the road point INSIDE the tile closest to where
 * you ride anyway, not its centre. Pure helpers (no network), unit-tested; the
 * route handler snaps the candidate points with the engine's locate.
 */
const path = require('path');
const { tileToBounds, lngLatToTile, tileKey } = require(path.join(__dirname, '..', '..', 'shared', 'tiles'));
const { haversineMeters } = require('./planner');

const M_PER_DEG_LAT = 110540;
const mPerDegLng = (lat) => 111320 * Math.cos((lat * Math.PI) / 180);

/** Tile bounds shrunk by `insetM` on every side. */
function insetBounds(x, y, z, insetM) {
    const b = tileToBounds(x, y, z);
    const mid = (b.north + b.south) / 2;
    const dLat = insetM / M_PER_DEG_LAT;
    const dLng = insetM / mPerDegLng(mid);
    return { north: b.north - dLat, south: b.south + dLat, west: b.west + dLng, east: b.east - dLng };
}

/** n×n grid of [lng,lat] sample points inside the tile, `insetM` from its edges. */
function tileSamples(x, y, z, insetM = 60, n = 3) {
    const b = insetBounds(x, y, z, insetM);
    const out = [];
    for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
            const fx = n === 1 ? 0.5 : i / (n - 1);
            const fy = n === 1 ? 0.5 : j / (n - 1);
            out.push([b.west + (b.east - b.west) * fx, b.north + (b.south - b.north) * fy]);
        }
    }
    return out;
}

/** True when [lng,lat] lies inside tile (x,y) at least `insetM` from its edges. */
function insideTile(pt, x, y, z, insetM = 30) {
    const b = insetBounds(x, y, z, insetM);
    return pt[0] >= b.west && pt[0] <= b.east && pt[1] <= b.north && pt[1] >= b.south;
}

const dist = (a, b) => haversineMeters([a[1], a[0]], [b[1], b[0]]);

/**
 * Of the snapped candidate points (null = no road), the one inside the tile that
 * adds the least to prev → p → next. `prev`/`next` may be null (start/end).
 * @returns {[number,number]|null}
 */
function bestEntry(snapped, x, y, z, prev, next, insetM = 30) {
    let best = null;
    let bestCost = Infinity;
    for (const s of snapped) {
        if (!s) continue;
        const p = [s.lng, s.lat];
        if (!insideTile(p, x, y, z, insetM)) continue;
        const cost = (prev ? dist(prev, p) : 0) + (next ? dist(p, next) : 0);
        if (cost < bestCost) {
            bestCost = cost;
            best = p;
        }
    }
    return best;
}

/** Distance (m) from [lng,lat] to the nearest vertex of `coords` and that vertex's index. */
function nearestVertex(pt, coords, from = 0) {
    let bi = from;
    let bd = Infinity;
    for (let i = from; i < coords.length; i++) {
        const d = dist(pt, coords[i]);
        if (d < bd) {
            bd = d;
            bi = i;
        }
    }
    return { index: bi, distM: bd };
}

/**
 * Unvisited, not-yet-caught tiles within `maxDistM` of a route, nearest first.
 * @param {Array<[number,number]>} coords - route [lng,lat]
 * @param {Set<string>} visited
 * @param {Set<string>} caught - tiles the route already catches
 * @param {number} z
 * @param {number} maxDistM
 * @param {number} [limit=20]
 * @returns {Array<{key:string,x:number,y:number,distM:number,index:number}>}
 */
function corridorTiles(coords, visited, caught, z, maxDistM, limit = 20) {
    if (!coords.length) return [];
    // Thin the route to ~100 m steps for the distance search.
    const thin = [coords[0]];
    for (const c of coords) if (dist(thin[thin.length - 1], c) >= 100) thin.push(c);
    const idxOf = thin.map((t) => coords.indexOf(t));
    const seen = new Map();
    const lat0 = coords[0][1];
    const padTiles = 1 + Math.ceil(maxDistM / ((40075016.686 * Math.cos((lat0 * Math.PI) / 180)) / Math.pow(2, z)));
    for (let ti = 0; ti < thin.length; ti++) {
        const [lng, lat] = thin[ti];
        const { x, y } = lngLatToTile(lat, lng, z);
        for (let dx = -padTiles; dx <= padTiles; dx++) {
            for (let dy = -padTiles; dy <= padTiles; dy++) {
                const k = tileKey(x + dx, y + dy);
                if (visited.has(k) || caught.has(k)) continue;
                // Distance from this route point to the tile rectangle.
                const b = tileToBounds(x + dx, y + dy, z);
                const cl = [Math.min(Math.max(lng, b.west), b.east), Math.min(Math.max(lat, b.south), b.north)];
                const d = dist(thin[ti], cl);
                if (d > maxDistM) continue;
                const prev = seen.get(k);
                if (!prev || d < prev.distM) seen.set(k, { key: k, x: x + dx, y: y + dy, distM: d, index: idxOf[ti] });
            }
        }
    }
    return [...seen.values()].sort((a, b) => a.distM - b.distM).slice(0, limit);
}

/**
 * Insert extra points into an ordered control sequence by their position along
 * the routed line, so the loop keeps its direction.
 * @param {Array<[number,number]>} controls - the control points the route was built from
 * @param {Array<{pt:[number,number], index:number}>} extras - index = position on `routeCoords`
 * @param {Array<[number,number]>} routeCoords
 */
function insertAlongRoute(controls, extras, routeCoords) {
    // Positions of the controls along the route, monotonic.
    const ctrlIdx = [];
    let from = 0;
    for (let i = 0; i < controls.length; i++) {
        const isLast = i === controls.length - 1;
        const { index } = isLast ? { index: routeCoords.length - 1 } : nearestVertex(controls[i], routeCoords, from);
        ctrlIdx.push(index);
        from = index;
    }
    const sorted = extras.slice().sort((a, b) => a.index - b.index);
    const out = [];
    let e = 0;
    for (let i = 0; i < controls.length; i++) {
        out.push(controls[i]);
        if (i === controls.length - 1) break;
        while (e < sorted.length && sorted[e].index < ctrlIdx[i + 1]) {
            if (sorted[e].index >= ctrlIdx[i]) out.push(sorted[e].pt);
            e++;
        }
    }
    return out;
}

module.exports = { insetBounds, tileSamples, insideTile, bestEntry, nearestVertex, corridorTiles, insertAlongRoute };
