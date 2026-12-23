/**
 * Pure geometry helpers for the round-trip planner. No network here — the route
 * handler supplies the routing calls; these functions do only the geometry, so
 * they are fully unit-testable.
 *
 * The planner builds a loop from a few control points on a circle and lets the
 * routing engine draw the roads between them, giving each intermediate point a
 * `heading` (its tangent along the loop) so the engine can't arrive-and-reverse
 * — that per-point heading is what keeps the loop free of out-and-back "spurs".
 */

/** Metres between two [lat, lng] points (Haversine). */
function haversineMeters(a, b) {
    const R = 6371e3;
    const φ1 = (a[0] * Math.PI) / 180;
    const φ2 = (b[0] * Math.PI) / 180;
    const Δφ = ((b[0] - a[0]) * Math.PI) / 180;
    const Δλ = ((b[1] - a[1]) * Math.PI) / 180;
    const h = Math.sin(Δφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) ** 2;
    return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/**
 * Destination point a given distance and bearing from a centre (equirectangular
 * approximation — fine for the sub-30 km radii we use).
 * @param {{lat:number,lng:number}} center
 * @param {number} bearingDeg - 0 = north, 90 = east
 * @param {number} distM
 * @returns {[number, number]} [lng, lat]
 */
function destPoint(center, bearingDeg, distM) {
    const br = (bearingDeg * Math.PI) / 180;
    const dLat = (distM * Math.cos(br)) / 110540;
    const dLng = (distM * Math.sin(br)) / (111320 * Math.cos((center.lat * Math.PI) / 180));
    return [center.lng + dLng, center.lat + dLat];
}

/**
 * Initial bearing (0 = north, 90 = east) from point a to point b, both [lng,lat].
 * Same convention as destPoint, so `destPoint(a, bearingBetween(a,b), d)` steps
 * from a toward b.
 * @param {[number,number]} a - [lng, lat]
 * @param {[number,number]} b - [lng, lat]
 * @returns {number} bearing in degrees [0, 360)
 */
function bearingBetween(a, b) {
    const lat0 = (((a[1] + b[1]) / 2) * Math.PI) / 180;
    const east = (b[0] - a[0]) * Math.cos(lat0);
    const north = b[1] - a[1];
    const deg = (Math.atan2(east, north) * 180) / Math.PI;
    return (deg + 360) % 360;
}

/**
 * Per-point travel headings along an ordered path: heading[i] is the bearing
 * from point i toward point i+1 (where it should be *leaving* that point). The
 * final point is the destination, so its heading is null.
 * @param {Array<[number,number]>} coords - [lng, lat] pairs
 * @returns {Array<number|null>}
 */
function headingsAlong(coords) {
    return coords.map((p, i) => (i < coords.length - 1 ? bearingBetween(p, coords[i + 1]) : null));
}

/**
 * `count` points on an arc of a circle around `center`, in order. Routing
 * start → P1 → … → PK → start through these traces a loop where every leg is a
 * natural shortest path between neighbouring points.
 *
 * @param {{lat:number,lng:number}} center
 * @param {number} radiusM
 * @param {number} count - number of points (K)
 * @param {number} arcDeg - angular span of the arc (e.g. 300 for a near-full loop)
 * @param {number} startBearingDeg
 * @returns {Array<[number, number]>} K [lng, lat] points
 */
function ringLoopPoints(center, radiusM, count, arcDeg, startBearingDeg) {
    const pts = [];
    for (let i = 0; i < count; i++) {
        const b = startBearingDeg + (count > 1 ? (arcDeg * i) / (count - 1) : 0);
        pts.push(destPoint(center, b, radiusM));
    }
    return pts;
}

/**
 * Pick the start bearing of the arc (width `arcDeg`) around `center` that scores
 * highest — used to aim the loop at the most desirable (e.g. unridden) terrain.
 * `scoreAt([lng,lat])` returns a per-point score (higher = better).
 *
 * @param {{lat:number,lng:number}} center
 * @param {number} radiusM - sample radius
 * @param {(p:[number,number]) => number} scoreAt
 * @param {{samples?:number, arcDeg?:number}} [opts]
 * @returns {number} start bearing in degrees [0,360)
 */
function bestArcBearing(center, radiusM, scoreAt, opts = {}) {
    const samples = opts.samples ?? 36;
    const arcDeg = opts.arcDeg ?? 280;
    const scores = [];
    for (let i = 0; i < samples; i++) {
        const b = (360 * i) / samples;
        scores.push(scoreAt(destPoint(center, b, radiusM)));
    }
    const win = Math.max(1, Math.round((arcDeg / 360) * samples));
    let best = 0;
    let bestSum = -Infinity;
    for (let s = 0; s < samples; s++) {
        let sum = 0;
        for (let k = 0; k < win; k++) sum += scores[(s + k) % samples];
        if (sum > bestSum) {
            bestSum = sum;
            best = s;
        }
    }
    return (360 * best) / samples;
}

/**
 * Count sharp near-U-turns ("uitstulpingen"/spurs) in a routed polyline — used
 * only as a diagnostic (the heading mechanism is what prevents them; this just
 * measures how well it worked). The line is resampled to ~`stepM`-spaced points
 * so heading change is measured at a street scale, and a reversal beyond
 * `turnDeg` between consecutive resampled segments is counted.
 *
 * @param {Array<[number,number]>} coords - [lng,lat] pairs (a LineString)
 * @param {{stepM?:number, turnDeg?:number}} [opts]
 * @returns {number} number of sharp reversals (higher = spikier)
 */
function countSharpReversals(coords, opts = {}) {
    const stepM = opts.stepM ?? 120;
    const turnDeg = opts.turnDeg ?? 120;
    if (!Array.isArray(coords) || coords.length < 3) return 0;
    const latRef = coords[0][1];
    const kx = Math.cos((latRef * Math.PI) / 180) * 111320;
    const ky = 110540;
    const xy = ([lng, lat]) => [lng * kx, lat * ky];

    const pts = [xy(coords[0])];
    let prev = pts[0];
    let acc = 0;
    for (let i = 1; i < coords.length; i++) {
        const cur = xy(coords[i]);
        acc += Math.hypot(cur[0] - prev[0], cur[1] - prev[1]);
        if (acc >= stepM) {
            pts.push(cur);
            acc = 0;
        }
        prev = cur;
    }
    const cosThresh = Math.cos((turnDeg * Math.PI) / 180);
    let count = 0;
    for (let i = 1; i < pts.length - 1; i++) {
        const a = pts[i - 1];
        const b = pts[i];
        const c = pts[i + 1];
        const v1x = b[0] - a[0];
        const v1y = b[1] - a[1];
        const v2x = c[0] - b[0];
        const v2y = c[1] - b[1];
        const m1 = Math.hypot(v1x, v1y);
        const m2 = Math.hypot(v2x, v2y);
        if (m1 === 0 || m2 === 0) continue;
        const cos = (v1x * v2x + v1y * v2y) / (m1 * m2);
        if (cos < cosThresh) count++;
    }
    return count;
}

/**
 * Count "detour" blobs in a routed polyline: places where the route comes back
 * near itself after a short excursion. This catches what the eye sees as an
 * "uitstulping" — out-and-back needles AND rectangular combs (which have 90°
 * corners, so the reversal-angle test misses them). For each sampled point we
 * look for a later point that is geographically close (< `nearM`) yet reached
 * only after `minAlongM`–`maxAlongM` of travel: that gap means the route left
 * and came back. Nearby events are merged so one blob counts once.
 *
 * @param {Array<[number,number]>} coords - [lng,lat] pairs
 * @param {{nearM?:number, minAlongM?:number, maxAlongM?:number, mergeM?:number}} [opts]
 * @returns {number} number of distinct detour blobs (higher = messier)
 */
function detourCount(coords, opts = {}) {
    const nearM = opts.nearM ?? 45;
    const minAlongM = opts.minAlongM ?? 150;
    const maxAlongM = opts.maxAlongM ?? 4000;
    const mergeM = opts.mergeM ?? 300;
    if (!Array.isArray(coords) || coords.length < 4) return 0;

    const cum = [0];
    for (let i = 1; i < coords.length; i++) {
        cum[i] = cum[i - 1] + haversineMeters([coords[i - 1][1], coords[i - 1][0]], [coords[i][1], coords[i][0]]);
    }
    // Subsample to ~every 40 m to bound the work.
    const idx = [];
    let last = -Infinity;
    for (let i = 0; i < coords.length; i++) {
        if (cum[i] - last >= 40) {
            idx.push(i);
            last = cum[i];
        }
    }
    const cell = nearM;
    const kx = (lat) => (111320 * Math.cos((lat * Math.PI) / 180)) / cell;
    const ky = 110540 / cell;
    const cellOf = (lng, lat) => [Math.round(lng * kx(lat)), Math.round(lat * ky)];
    const grid = new Map();
    for (const i of idx) {
        const [lng, lat] = coords[i];
        const [cx, cy] = cellOf(lng, lat);
        const key = cx + '_' + cy;
        (grid.get(key) || grid.set(key, []).get(key)).push(i);
    }
    let count = 0;
    const marked = [];
    for (const i of idx) {
        const [lng, lat] = coords[i];
        const [cx, cy] = cellOf(lng, lat);
        let hit = false;
        for (let dx = -1; dx <= 1 && !hit; dx++) {
            for (let dy = -1; dy <= 1 && !hit; dy++) {
                const arr = grid.get(cx + dx + '_' + (cy + dy));
                if (!arr) continue;
                for (const j of arr) {
                    const along = Math.abs(cum[j] - cum[i]);
                    if (along >= minAlongM && along <= maxAlongM
                        && haversineMeters([lat, lng], [coords[j][1], coords[j][0]]) <= nearM) {
                        hit = true;
                        break;
                    }
                }
            }
        }
        if (hit && !marked.some((mm) => Math.abs(cum[i] - mm) < mergeM)) {
            count++;
            marked.push(cum[i]);
        }
    }
    return count;
}

/**
 * Share (0..1) of a line's length that runs through tiles NOT in `visited`, at
 * zoom z. Sampled every ~25 m. Measures how much of a route is new terrain.
 * @param {Array<[number,number]>} coords - [lng,lat] pairs
 * @param {Set<string>} visited - tile keys
 * @param {number} z
 * @param {(lat:number,lng:number,z:number)=>{x:number,y:number}} toTile
 * @returns {number}
 */
function unriddenShare(coords, visited, z, toTile) {
    let total = 0;
    let fresh = 0;
    for (let i = 1; i < coords.length; i++) {
        const a = coords[i - 1];
        const b = coords[i];
        const len = haversineMeters([a[1], a[0]], [b[1], b[0]]);
        if (len === 0) continue;
        const steps = Math.max(1, Math.ceil(len / 25));
        for (let k = 0; k < steps; k++) {
            const f = (k + 0.5) / steps;
            const t = toTile(a[1] + (b[1] - a[1]) * f, a[0] + (b[0] - a[0]) * f, z);
            total += len / steps;
            if (!visited.has(`${t.x},${t.y}`)) fresh += len / steps;
        }
    }
    return total > 0 ? fresh / total : 0;
}

// Candidate selection weights. Distance error and roughness are in "share of the
// target distance"; goal bonuses only apply to candidates inside the distance
// band, so they decide BETWEEN good loops and never pull a loop off-distance.
const COST = {
    revCost: 0.02, // each detour blob costs ~2% of the target
    tileBonus: 0.01, // each new squadrat is worth ~1% of the target ...
    tileBonusCap: 0.1, // ... up to 10%
    newRoadBonus: 0.15, // a fully unridden loop is worth 15%
    // Wind (F28.3): each 10% of extra effort against the wind costs 3% of the
    // target at Bft 5+, less in a lighter wind (g.windFactor 0..1). Kept below
    // the goal bonuses on purpose: unridden road stays the main goal, wind
    // decides between loops that score about the same on it.
    windWeight: 0.3,
};

/**
 * Cost of a candidate route (lower = better).
 * @param {{dist:number, rev:number, newTiles?:number, newShare?:number, windEffort?:number|null}} c
 * @param {{targetM:number, band:number, squadrats?:boolean, preferNewRoads?:boolean, wind?:boolean, windFactor?:number}} g
 *   band = allowed relative error (e.g. 0.05); windFactor 0..1 by wind strength
 */
function candidateCost(c, g) {
    const e = Math.abs(c.dist - g.targetM) / g.targetM;
    let cost = e + COST.revCost * (c.rev || 0);
    if (e <= g.band) {
        if (g.squadrats) cost -= Math.min(COST.tileBonus * (c.newTiles || 0), COST.tileBonusCap);
        if (g.preferNewRoads) cost -= COST.newRoadBonus * (c.newShare || 0);
        if (g.wind && typeof c.windEffort === 'number') cost += COST.windWeight * (g.windFactor ?? 1) * c.windEffort;
    }
    return cost;
}

/**
 * Smallest angle (degrees, 0..180) between two bearings.
 */
function angleDiff(a, b) {
    const d = Math.abs((((a - b) % 360) + 540) % 360 - 180);
    return d;
}

/**
 * Score each loop orientation on the WHOLE circle it would ride, not on one
 * point: for bearing o the circle has its centre `radiusM` from the start in
 * direction o, so the start lies on it. Returns orientations sorted best first.
 * @param {{lat:number,lng:number}} start
 * @param {number} radiusM
 * @param {(p:[number,number])=>number} scoreAt - [lng,lat] → desirability
 * @param {{orientations?:number, spacingM?:number, blocked?:(o:number)=>number}} [opts]
 *   blocked(o) = penalty for an orientation (e.g. share of unroutable probes)
 * @returns {Array<{bearing:number, score:number}>}
 */
function rankLoopOrientations(start, radiusM, scoreAt, opts = {}) {
    const n = opts.orientations ?? 24;
    const spacing = opts.spacingM ?? 400;
    const k = Math.max(24, Math.min(200, Math.round((2 * Math.PI * radiusM) / spacing)));
    const out = [];
    for (let i = 0; i < n; i++) {
        const o = (360 * i) / n;
        const c = destPoint(start, o, radiusM);
        const center = { lat: c[1], lng: c[0] };
        let sum = 0;
        for (let j = 0; j < k; j++) sum += scoreAt(destPoint(center, (360 * j) / k, radiusM));
        const penalty = opts.blocked ? opts.blocked(o) : 0;
        out.push({ bearing: o, score: sum / k - penalty });
    }
    return out.sort((a, b) => b.score - a.score);
}

/**
 * The best orientation plus up to `count - 1` others that differ by at least
 * `minSepDeg`, so alternative candidates really go somewhere else.
 */
function distinctOrientations(ranked, count = 2, minSepDeg = 60) {
    const picked = [];
    for (const r of ranked) {
        if (picked.length >= count) break;
        if (picked.every((p) => angleDiff(p.bearing, r.bearing) >= minSepDeg)) picked.push(r);
    }
    return picked;
}

/**
 * Run async task functions with at most `limit` in flight; results keep order.
 * @template T
 * @param {Array<() => Promise<T>>} tasks
 * @param {number} limit
 * @returns {Promise<T[]>}
 */
async function runLimited(tasks, limit) {
    const results = new Array(tasks.length);
    let next = 0;
    const worker = async () => {
        while (next < tasks.length) {
            const i = next++;
            results[i] = await tasks[i]();
        }
    };
    await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
    return results;
}

module.exports = {
    haversineMeters,
    destPoint,
    bearingBetween,
    headingsAlong,
    ringLoopPoints,
    bestArcBearing,
    countSharpReversals,
    detourCount,
    unriddenShare,
    candidateCost,
    angleDiff,
    rankLoopOrientations,
    distinctOrientations,
    runLimited,
    COST,
};
