/**
 * "Drukste wegen": turn the tiles you ride most often into a few rectangles the
 * routing engine must avoid (Valhalla `exclude_polygons`, ORS `avoid_polygons`).
 *
 * Valhalla caps exclude polygons per request on total PERIMETER (default
 * 10 km) and total vertex count (default 100), so the rectangles are chosen
 * greedily on "ride count per metre of perimeter": merged blocks of hot tiles
 * first, scattered single tiles last. Tiles near the user's own points are never
 * excluded, otherwise the route could not start or pass there.
 *
 * Pure: no network, unit-tested.
 */
const path = require('path');
const { tileToLatLng } = require(path.join(__dirname, '..', '..', 'shared', 'tiles'));

const EARTH_M = 40075016.686;

function parseKey(k) {
    const i = k.indexOf(',');
    return [Number(k.slice(0, i)), Number(k.slice(i + 1))];
}

/**
 * @param {Map<string, number>} freq - tile key → ride count, at zoom z
 * @param {object} o
 * @param {number} o.z
 * @param {{west:number,south:number,east:number,north:number}} o.bbox - only tiles inside count
 * @param {Array<[number,number]>} [o.keepClear] - [lng,lat] points that must stay reachable
 * @param {number} [o.clearM=400] - no exclusion within this distance of keepClear points
 * @param {number} [o.perimeterBudgetM=10000]
 * @param {number} [o.vertexBudget=100]
 * @param {number} [o.minCount=5] - a tile is "hot" from this many rides
 * @param {number} [o.percentile=0.9] - ... and at least this percentile of the area's counts
 * @returns {{rings: Array<Array<[number,number]>>, perimeterM: number, tiles: number, threshold: number}}
 */
function hotTileRects(freq, o) {
    const z = o.z;
    const clearM = o.clearM ?? 400;
    const perimBudget = o.perimeterBudgetM ?? 10000;
    const vertBudget = o.vertexBudget ?? 100;
    const keepClear = o.keepClear || [];
    const n = Math.pow(2, z);
    const midLat = (o.bbox.north + o.bbox.south) / 2;
    const tileM = (EARTH_M * Math.cos((midLat * Math.PI) / 180)) / n;

    // Tiles inside the bbox with their counts.
    const inside = [];
    for (const [k, c] of freq) {
        const [x, y] = parseKey(k);
        const nw = tileToLatLng(x, y, z);
        const se = tileToLatLng(x + 1, y + 1, z);
        if (se.lng < o.bbox.west || nw.lng > o.bbox.east || nw.lat < o.bbox.south || se.lat > o.bbox.north) continue;
        inside.push({ x, y, c, nw, se });
    }
    if (!inside.length) return { rings: [], perimeterM: 0, tiles: 0, threshold: Infinity };
    const counts = inside.map((t) => t.c).sort((a, b) => a - b);
    const pct = counts[Math.min(counts.length - 1, Math.floor((o.percentile ?? 0.9) * counts.length))];
    const threshold = Math.max(o.minCount ?? 5, pct);

    const nearKeep = (t) =>
        keepClear.some(([lng, lat]) => {
            // Distance from the point to the tile rectangle (0 when inside).
            const dLng = lng < t.nw.lng ? t.nw.lng - lng : lng > t.se.lng ? lng - t.se.lng : 0;
            const dLat = lat > t.nw.lat ? lat - t.nw.lat : lat < t.se.lat ? t.se.lat - lat : 0;
            const dx = dLng * Math.cos((lat * Math.PI) / 180) * 111320;
            const dy = dLat * 110540;
            return Math.hypot(dx, dy) < clearM;
        });

    const hot = new Map(); // key → count
    for (const t of inside) if (t.c >= threshold && !nearKeep(t)) hot.set(`${t.x},${t.y}`, t.c);
    if (!hot.size) return { rings: [], perimeterM: 0, tiles: 0, threshold };

    // Row runs, then stack identical runs from consecutive rows into rectangles.
    const rows = new Map(); // y → sorted xs
    for (const k of hot.keys()) {
        const [x, y] = parseKey(k);
        if (!rows.has(y)) rows.set(y, []);
        rows.get(y).push(x);
    }
    const runsByRow = new Map(); // y → [{x0,x1}]
    for (const [y, xs] of rows) {
        xs.sort((a, b) => a - b);
        const runs = [];
        let s = xs[0];
        let p = xs[0];
        for (let i = 1; i <= xs.length; i++) {
            if (i < xs.length && xs[i] === p + 1) {
                p = xs[i];
                continue;
            }
            runs.push({ x0: s, x1: p });
            if (i < xs.length) {
                s = xs[i];
                p = xs[i];
            }
        }
        runsByRow.set(y, runs);
    }
    const ys = [...runsByRow.keys()].sort((a, b) => a - b);
    const used = new Set();
    const rects = [];
    for (const y of ys) {
        for (const r of runsByRow.get(y)) {
            const id = `${y}:${r.x0}:${r.x1}`;
            if (used.has(id)) continue;
            used.add(id);
            let y1 = y;
            while ((runsByRow.get(y1 + 1) || []).some((q) => q.x0 === r.x0 && q.x1 === r.x1)) {
                y1++;
                used.add(`${y1}:${r.x0}:${r.x1}`);
            }
            let sum = 0;
            for (let yy = y; yy <= y1; yy++) for (let xx = r.x0; xx <= r.x1; xx++) sum += hot.get(`${xx},${yy}`) || 0;
            const w = r.x1 - r.x0 + 1;
            const h = y1 - y + 1;
            const perim = 2 * (w + h) * tileM;
            rects.push({ x0: r.x0, x1: r.x1, y0: y, y1, sum, perim, tiles: w * h });
        }
    }
    rects.sort((a, b) => b.sum / b.perim - a.sum / a.perim);

    const rings = [];
    let perimeterM = 0;
    let vertices = 0;
    let tiles = 0;
    for (const r of rects) {
        if (perimeterM + r.perim > perimBudget || vertices + 5 > vertBudget) continue;
        const nw = tileToLatLng(r.x0, r.y0, z);
        const se = tileToLatLng(r.x1 + 1, r.y1 + 1, z);
        rings.push([
            [nw.lng, nw.lat],
            [se.lng, nw.lat],
            [se.lng, se.lat],
            [nw.lng, se.lat],
            [nw.lng, nw.lat],
        ]);
        perimeterM += r.perim;
        vertices += 5;
        tiles += r.tiles;
    }
    return { rings, perimeterM: Math.round(perimeterM), tiles, threshold };
}

module.exports = { hotTileRects };
