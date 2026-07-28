const path = require('path');
const { lngLatToTile, tileCenter, tileKey } = require(path.join(__dirname, '..', '..', 'shared', 'tiles'));

/**
 * Pure planner helpers for the Squadrats route planner. No network here: the
 * routing engine supplies the distance matrix; these functions do the geometry
 * and the orienteering heuristic, so they are fully unit-testable.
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
 * All tiles at zoom z in the index range covering the given geographic bounds.
 * Candidates are refined afterwards by polygon/radius, so covering the region
 * is enough here.
 * @param {{north:number,south:number,east:number,west:number}} bounds
 * @returns {Array<{x:number,y:number,key:string,center:{lat:number,lng:number}}>}
 */
function tilesInBounds(bounds, z) {
    const nw = lngLatToTile(bounds.north, bounds.west, z);
    const se = lngLatToTile(bounds.south, bounds.east, z);
    const tiles = [];
    for (let x = nw.x; x <= se.x; x++) {
        for (let y = nw.y; y <= se.y; y++) {
            tiles.push({ x, y, key: tileKey(x, y), center: tileCenter(x, y, z) });
        }
    }
    return tiles;
}

/**
 * Ray-casting point-in-polygon test.
 * @param {[number, number]} point - [lng, lat]
 * @param {Array<[number, number]>} polygon - ring of [lng, lat]
 */
function pointInPolygon(point, polygon) {
    const [x, y] = point;
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const [xi, yi] = polygon[i];
        const [xj, yj] = polygon[j];
        const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
        if (intersect) inside = !inside;
    }
    return inside;
}

/**
 * A bounding box around a centre point for a straight-line radius in metres.
 * Used as a fallback when an isochrone is unavailable.
 */
function radiusBounds(center, radiusMeters) {
    const dLat = radiusMeters / 111320;
    const dLng = radiusMeters / (111320 * Math.cos((center.lat * Math.PI) / 180));
    return {
        north: center.lat + dLat,
        south: center.lat - dLat,
        east: center.lng + dLng,
        west: center.lng - dLng,
    };
}

/**
 * Greedy orienteering: from the start (matrix index 0), repeatedly visit the
 * nearest not-yet-visited candidate that still leaves the tour within budget.
 * For a round trip the return leg to the start must also fit.
 *
 * @param {Array<Array<number|null>>} matrix - (n+1)x(n+1), index 0 = start,
 *   distances in metres; null means unreachable.
 * @param {number} budgetMeters
 * @param {'round'|'one-way'} tripType
 * @returns {{selected:number[], traveledMeters:number}} selected candidate
 *   indices (1..n) in visiting order.
 */
function greedyTour(matrix, budgetMeters, tripType) {
    const n = matrix.length - 1;
    const used = new Set();
    const selected = [];
    let current = 0;
    let traveled = 0;

    while (true) {
        let best = -1;
        let bestDist = Infinity;
        for (let j = 1; j <= n; j++) {
            if (used.has(j)) continue;
            const d = matrix[current][j];
            if (d == null) continue;
            const back = tripType === 'round' ? matrix[j][0] : 0;
            if (back == null) continue;
            if (traveled + d + back <= budgetMeters && d < bestDist) {
                bestDist = d;
                best = j;
            }
        }
        if (best === -1) break;
        traveled += matrix[current][best];
        used.add(best);
        selected.push(best);
        current = best;
    }

    if (tripType === 'round' && selected.length > 0) {
        traveled += matrix[current][0] ?? 0;
    }

    return { selected, traveledMeters: traveled };
}

/**
 * Nearest approach of a point to a path, with the distance travelled along the
 * path to that point and the vertex index. Vertex-based (paths from ORS are
 * densely sampled), which is accurate enough to place squadrats detours in
 * route order.
 *
 * `fromIdx` restricts the search to vertices at or after that index — pass the
 * previous waypoint's index to get *monotonic* along-values, so a round trip
 * whose return equals the start still resolves to the end of the route rather
 * than collapsing back to along 0.
 *
 * @param {[number,number]} point - [lat, lng]
 * @param {Array<[number,number]>} path - [[lat, lng], ...]
 * @param {number} [fromIdx=0]
 * @returns {{dist:number, along:number, idx:number}} metres / vertex index
 */
function nearestOnPath(point, path, fromIdx = 0) {
    let best = { dist: Infinity, along: 0, idx: fromIdx };
    let cum = 0;
    for (let i = 0; i < path.length; i++) {
        if (i > 0) cum += haversineMeters(path[i - 1], path[i]);
        if (i < fromIdx) continue;
        const d = haversineMeters(point, path[i]);
        if (d < best.dist) best = { dist: d, along: cum, idx: i };
    }
    return best;
}

module.exports = { haversineMeters, tilesInBounds, pointInPolygon, radiusBounds, greedyTour, nearestOnPath };
