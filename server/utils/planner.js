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
 * Detour "anchor" points for a distance-controlled loop. For each leg of the
 * base route it places evenly-spaced points offset perpendicular by `r` metres,
 * alternating the side per leg so a round trip bulges out one way and back the
 * other (a real loop). The routed distance grows monotonically with `r`, so the
 * caller can binary-search `r` on the actual distance to hit a target exactly.
 *
 * @param {Array<[number, number]>} waypoints - ordered [lng, lat] (round-trip
 *   already closed by a repeated start)
 * @param {number} r - perpendicular offset in metres (0 = no detour)
 * @param {number} maxAnchors - total anchors to distribute across the legs
 * @returns {Array<Array<[number, number]>>} per-leg arrays of [lng, lat] anchors
 */
function loopAnchors(waypoints, r, maxAnchors) {
    const n = waypoints.length - 1;
    if (n < 1 || maxAnchors < 1) return waypoints.slice(0, Math.max(n, 0)).map(() => []);
    const lat0 = waypoints.reduce((s, w) => s + w[1], 0) / waypoints.length;
    const kx = Math.cos((lat0 * Math.PI) / 180) * 111320;
    const ky = 110540;
    const toXY = ([lng, lat]) => [lng * kx, lat * ky];
    const fromXY = ([x, y]) => [x / kx, y / ky];

    // All legs use the SAME side value. Because consecutive legs of a round trip
    // point in opposite directions, an identical "left" offset lands them on
    // opposite geographic sides of the axis — the outbound and return legs bulge
    // apart into a real loop instead of retracing. (A one-way multi-leg route then
    // gets a consistent one-sided bulge, which is what we want too.)
    const legs = [];
    let total = 0;
    for (let i = 0; i < n; i++) {
        const A = toXY(waypoints[i]);
        const B = toXY(waypoints[i + 1]);
        const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
        legs.push({ A, B, L, side: 1 });
        total += L;
    }
    return legs.map((l) => {
        const arr = [];
        const k = total > 0 ? Math.round((maxAnchors * l.L) / total) : 0;
        if (k <= 0 || l.L === 0) return arr;
        const ux = (l.B[0] - l.A[0]) / l.L;
        const uy = (l.B[1] - l.A[1]) / l.L;
        const px = -uy * l.side; // unit perpendicular * side
        const py = ux * l.side;
        for (let j = 1; j <= k; j++) {
            const f = j / (k + 1);
            const x = l.A[0] + (l.B[0] - l.A[0]) * f + px * r;
            const y = l.A[1] + (l.B[1] - l.A[1]) * f + py * r;
            arr.push(fromXY([x, y]));
        }
        return arr;
    });
}

/**
 * Which side of the directed segment a→b the point p lies on.
 * @param {[number,number]} a - [lng, lat]
 * @param {[number,number]} b - [lng, lat]
 * @param {[number,number]} p - [lng, lat]
 * @returns {number} +1 (left), -1 (right) or 0 (on the line)
 */
function sideOfSegment(a, b, p) {
    return Math.sign((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]));
}

/**
 * Choose unvisited detour tiles to pad a base route toward a distance budget.
 *
 * Spreads the chosen tiles evenly along the route (one per along-bucket) and
 * prefers, in each bucket, the tile whose out-and-back detour (~2×offset) is
 * closest to the per-slot share of the budget. This uses the coordinate slots to
 * add distance where it's needed instead of spending them all on the nearest,
 * tiniest detours. The out-and-back figure is only a rough estimate, so the
 * caller re-routes and corrects with the real distance; this just proposes a
 * good next batch.
 *
 * @param {Array<{key:string, np:{dist:number, along:number}}>} candidates
 *   unvisited tiles already filtered to the search corridor
 * @param {number} routeLenM  length of the base route (m), for bucketing
 * @param {number} budgetM    distance still to add (> 0)
 * @param {number} slots      max tiles we may insert
 * @returns {Array} chosen subset of `candidates`
 */
function chooseDetourTiles(candidates, routeLenM, budgetM, slots) {
    if (slots <= 0 || budgetM <= 0 || candidates.length === 0) return [];
    const perSlot = budgetM / slots;
    const idealOffset = Math.max(perSlot / 2, 1); // out-and-back ≈ 2×offset
    const nBuckets = Math.min(slots, candidates.length);
    const bucketLen = routeLenM / nBuckets || 1;

    // Best-sized tile per along-bucket → an even spread along the route.
    const byBucket = new Map();
    for (const t of candidates) {
        const b = Math.min(nBuckets - 1, Math.max(0, Math.floor(t.np.along / bucketLen)));
        const cur = byBucket.get(b);
        if (!cur || Math.abs(t.np.dist - idealOffset) < Math.abs(cur.np.dist - idealOffset)) {
            byBucket.set(b, t);
        }
    }
    const chosen = [...byBucket.values()];

    // Top up toward the budget with the remaining tiles closest to the ideal size.
    const inSet = new Set(chosen.map((t) => t.key));
    const estimate = (arr) => arr.reduce((s, t) => s + 2 * t.np.dist, 0);
    const extra = candidates
        .filter((t) => !inSet.has(t.key))
        .sort((a, b) => Math.abs(a.np.dist - idealOffset) - Math.abs(b.np.dist - idealOffset));
    for (const t of extra) {
        if (chosen.length >= slots || estimate(chosen) >= budgetM) break;
        chosen.push(t);
    }
    return chosen;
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

/**
 * Drop detour anchors that would force a near-U-turn — the "uitstulping" where a
 * route pokes into a side street and doubles straight back to the main line.
 *
 * A detour leg is the polyline A → anchor₁ → … → B. At each interior point we
 * compare the incoming direction (prev→point) with the outgoing one
 * (point→next); a sharp reversal (turn beyond `maxTurnDeg`) means the router
 * would go out and come back, so we remove that point. Removal is iterative,
 * because dropping one point changes its neighbours' angles. Endpoints A and B
 * are fixed and never dropped.
 *
 * Points are projected to a local metric frame first (lng is compressed by
 * cos(lat)); otherwise the angle test is skewed at Dutch latitudes.
 *
 * @param {[number,number]} A - leg start [lng, lat]
 * @param {[number,number]} B - leg end [lng, lat]
 * @param {Array<[number,number]>} anchors - ordered interior anchors [lng, lat]
 * @param {number} [maxTurnDeg=100] - drop a point whose turn exceeds this
 * @returns {Array<[number,number]>} the anchors that survive, in order
 */
function dropBacktrackAnchors(A, B, anchors, maxTurnDeg = 100) {
    if (!Array.isArray(anchors) || anchors.length === 0) return [];
    const latRef = A[1];
    const kx = Math.cos((latRef * Math.PI) / 180) * 111320;
    const ky = 110540;
    const xy = ([lng, lat]) => [lng * kx, lat * ky];
    const cosThresh = Math.cos((maxTurnDeg * Math.PI) / 180);

    let pts = [A, ...anchors, B].map((p) => ({ ll: p, m: xy(p) }));
    let changed = true;
    while (changed && pts.length > 2) {
        changed = false;
        for (let i = 1; i < pts.length - 1; i++) {
            const p = pts[i - 1].m;
            const c = pts[i].m;
            const nx = pts[i + 1].m;
            const v1x = c[0] - p[0];
            const v1y = c[1] - p[1];
            const v2x = nx[0] - c[0];
            const v2y = nx[1] - c[1];
            const m1 = Math.hypot(v1x, v1y);
            const m2 = Math.hypot(v2x, v2y);
            // A zero-length step is a duplicate point → drop it.
            if (m1 === 0 || m2 === 0) {
                pts.splice(i, 1);
                changed = true;
                break;
            }
            // cos of the heading change: 1 = straight on, -1 = full reversal.
            const cos = (v1x * v2x + v1y * v2y) / (m1 * m2);
            if (cos < cosThresh) {
                pts.splice(i, 1);
                changed = true;
                break;
            }
        }
    }
    return pts.slice(1, pts.length - 1).map((p) => p.ll);
}

/**
 * Count sharp near-U-turns ("uitstulpingen") in a routed polyline. Unlike the
 * anchor-level filter, this looks at the ACTUAL geometry the engine drew, so it
 * also catches spurs the router creates between reasonable anchors (e.g. a poke
 * into a side street that only connects back the way it came).
 *
 * The line is resampled to ~`stepM`-spaced points so we measure heading change at
 * a street scale rather than per dense vertex; a reversal beyond `turnDeg`
 * between consecutive resampled segments is counted. Coordinates are projected to
 * a local metric frame first (lng compressed by cos(lat)).
 *
 * @param {Array<[number,number]>} coords - [lng,lat] pairs (a LineString)
 * @param {{stepM?:number, turnDeg?:number}} [opts]
 * @returns {number} number of sharp reversals (higher = spikier)
 */
function countSharpReversals(coords, opts = {}) {
    const stepM = opts.stepM ?? 120;
    // 120° catches both out-and-back spurs (~180°) and jagged zig-zag "combs"
    // (~130°), while an ordinary 90° street corner stays under it.
    const turnDeg = opts.turnDeg ?? 120;
    if (!Array.isArray(coords) || coords.length < 3) return 0;
    const latRef = coords[0][1];
    const kx = Math.cos((latRef * Math.PI) / 180) * 111320;
    const ky = 110540;
    const xy = ([lng, lat]) => [lng * kx, lat * ky];

    // Resample to roughly stepM spacing.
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
 * Points spread along an arc of a circle around `center`, in order. Routing
 * start → P1 → … → PK → start through these traces a rough loop where every leg
 * is a natural shortest path and consecutive turns are gentle — so it can't form
 * the out-and-back "combs" that offset via-points do.
 *
 * @param {{lat:number,lng:number}} center
 * @param {number} radiusM
 * @param {number} count - number of points (K)
 * @param {number} arcDeg - angular span of the arc (e.g. 280 for a near-full loop)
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
 * highest — used to aim the loop at the most unridden terrain. `scoreAt([lng,lat])`
 * returns a per-point score (higher = more desirable, e.g. unridden tiles).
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
 * Points along a smooth bow (half-sine) that bulges perpendicular to the A→B
 * line — the one-way analogue of the ring loop. Few points, offset most in the
 * middle and zero at the ends, so routing A → …points… → B curves out and back
 * gently: no comb of via-points.
 *
 * @param {{lat:number,lng:number}} A
 * @param {{lat:number,lng:number}} B
 * @param {number} bulgeM - max perpendicular offset (mid-bow)
 * @param {number} count - interior points
 * @param {number} side - +1 or -1 (which side to bow toward)
 * @returns {Array<[number, number]>} [lng, lat] points from near A to near B
 */
function bowPoints(A, B, bulgeM, count, side) {
    const latRef = (A.lat + B.lat) / 2;
    const kx = Math.cos((latRef * Math.PI) / 180) * 111320;
    const ky = 110540;
    const ax = A.lng * kx;
    const ay = A.lat * ky;
    const dx = B.lng * kx - ax;
    const dy = B.lat * ky - ay;
    const L = Math.hypot(dx, dy) || 1;
    const px = (-dy / L) * side; // unit perpendicular * side
    const py = (dx / L) * side;
    const pts = [];
    for (let i = 1; i <= count; i++) {
        const f = i / (count + 1);
        const off = bulgeM * Math.sin(Math.PI * f); // 0 at ends, max in the middle
        const x = ax + dx * f + px * off;
        const y = ay + dy * f + py * off;
        pts.push([x / kx, y / ky]);
    }
    return pts;
}

/**
 * Resample a polyline to points roughly `stepM` apart (keeps first & last).
 * Used to derive `exclude_locations` along an outbound leg so the return leg
 * avoids those roads.
 * @param {Array<[number,number]>} coords - [lng,lat]
 * @param {number} stepM
 * @returns {Array<[number,number]>} [lng,lat]
 */
function resamplePolyline(coords, stepM) {
    if (!Array.isArray(coords) || coords.length === 0) return [];
    const out = [coords[0]];
    let acc = 0;
    for (let i = 1; i < coords.length; i++) {
        acc += haversineMeters([coords[i - 1][1], coords[i - 1][0]], [coords[i][1], coords[i][0]]);
        if (acc >= stepM) {
            out.push(coords[i]);
            acc = 0;
        }
    }
    const last = coords[coords.length - 1];
    if (out[out.length - 1] !== last) out.push(last);
    return out;
}

/**
 * Fraction of polyline B whose points lie within `tolM` of any point of A.
 * ~1 means B retraces A (a degenerate out-and-back); low means a real loop.
 * O(n·m) but only used on two legs of one candidate.
 * @param {Array<[number,number]>} a - [lng,lat]
 * @param {Array<[number,number]>} b - [lng,lat]
 * @param {number} tolM
 * @returns {number} 0..1
 */
function polylineOverlapFraction(a, b, tolM) {
    if (!a.length || !b.length) return 0;
    // Sample both sides so the cost stays bounded on dense geometry.
    const sa = resamplePolyline(a, Math.max(tolM, 60));
    const sb = resamplePolyline(b, Math.max(tolM, 60));
    let near = 0;
    for (const [blng, blat] of sb) {
        let hit = false;
        for (const [alng, alat] of sa) {
            if (haversineMeters([alat, alng], [blat, blng]) <= tolM) {
                hit = true;
                break;
            }
        }
        if (hit) near++;
    }
    return near / sb.length;
}

module.exports = { haversineMeters, tilesInBounds, pointInPolygon, radiusBounds, greedyTour, nearestOnPath, chooseDetourTiles, sideOfSegment, loopAnchors, dropBacktrackAnchors, countSharpReversals, destPoint, ringLoopPoints, bestArcBearing, bowPoints, resamplePolyline, polylineOverlapFraction };
