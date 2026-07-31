// Ordering the "grow my max square" tiles into a sane visiting order.
//
// The tiles come out of the max-square finder as an unordered set. Stringing
// them together with plain nearest-neighbour (visit the closest, then the
// closest of the rest…) produces a zig-zag that doubles back on itself — and
// because the planned route passes through each tile centre as a waypoint, those
// backtracks become literal "uitstulpingen" on the map.
//
// So: nearest-neighbour for a quick starting tour, then 2-opt to iron out the
// crossings. 2-opt repeatedly reverses a stretch of the tour whenever doing so
// shortens the total path — which is exactly what removes the self-crossings and
// the out-and-back spikes. The start point is fixed at the front (it's your
// Home/GPS/first waypoint); the end is free (a one-way ride).

export interface Pt {
    lat: number;
    lng: number;
}

/** Longitude scale at a reference latitude, so distances aren't skewed (NL ≈ 0.6). */
function lngScale(latRef: number): number {
    return Math.cos((latRef * Math.PI) / 180);
}

function dist(a: Pt, b: Pt, kLng: number): number {
    const dx = (a.lng - b.lng) * kLng;
    const dy = a.lat - b.lat;
    return Math.hypot(dx, dy);
}

/** Greedy nearest-neighbour order starting from `start` (start not included in the result). */
export function nearestNeighbourOrder(start: Pt, points: Pt[], kLng: number): Pt[] {
    const rem = points.slice();
    const out: Pt[] = [];
    let cur = start;
    while (rem.length) {
        let bi = 0;
        let bd = Infinity;
        for (let i = 0; i < rem.length; i++) {
            const d = dist(cur, rem[i], kLng);
            if (d < bd) {
                bd = d;
                bi = i;
            }
        }
        cur = rem[bi];
        out.push(cur);
        rem.splice(bi, 1);
    }
    return out;
}

/**
 * 2-opt on an OPEN path whose first node is fixed. Mutates and returns `tour`
 * (tour[0] stays put). Reversing the segment tour[i..j] swaps the edges
 * (i-1,i)+(j,j+1) for (i-1,j)+(i,j+1); when j is the last node there is no
 * (j,j+1) edge, so flipping the tail only re-attaches at i-1.
 */
export function twoOpt(tour: Pt[], kLng: number): Pt[] {
    const n = tour.length;
    if (n < 4) return tour; // start + <3 points: nothing to uncross
    let improved = true;
    while (improved) {
        improved = false;
        for (let i = 1; i < n - 1; i++) {
            for (let j = i + 1; j < n; j++) {
                const a = tour[i - 1];
                const b = tour[i];
                const c = tour[j];
                const d = j + 1 < n ? tour[j + 1] : null;
                const before = dist(a, b, kLng) + (d ? dist(c, d, kLng) : 0);
                const after = dist(a, c, kLng) + (d ? dist(b, d, kLng) : 0);
                if (after + 1e-12 < before) {
                    // reverse tour[i..j] in place
                    let lo = i;
                    let hi = j;
                    while (lo < hi) {
                        const tmp = tour[lo];
                        tour[lo] = tour[hi];
                        tour[hi] = tmp;
                        lo++;
                        hi--;
                    }
                    improved = true;
                }
            }
        }
    }
    return tour;
}

/**
 * Order `points` into a low-backtrack visiting sequence from `start`.
 * Caps to the nearest `maxPoints` first (routing engines limit waypoints), then
 * 2-opt-improves that subset. Returns the ordered points WITHOUT `start`.
 */
export function orderTour(start: Pt, points: Pt[], maxPoints = 46): Pt[] {
    if (points.length === 0) return [];
    const kLng = lngScale(start.lat);
    const nn = nearestNeighbourOrder(start, points, kLng).slice(0, maxPoints);
    const tour = twoOpt([start, ...nn], kLng);
    return tour.slice(1);
}

/**
 * Weave extra points (e.g. max-square tiles) INTO an existing ordered route
 * without disturbing it: the `anchors` (your placed waypoints) keep their order
 * and stay the route's start and end; each tile is dropped onto the edge where it
 * adds the least detour (cheapest-insertion). This is how "grow my square" can
 * honour the points you placed instead of throwing them away.
 *
 * Tiles are only inserted BETWEEN anchors, so the first and last anchor remain
 * the true start/end of a one-way ride. Total length is capped at `maxTotal`.
 *
 * @param anchors ordered placed points (>= 1)
 * @param tiles extra points to weave in
 * @param maxTotal cap on the returned sequence length (routing waypoint budget)
 */
export function weaveTiles(anchors: Pt[], tiles: Pt[], maxTotal = 48): Pt[] {
    if (anchors.length === 0) return tiles.slice(0, maxTotal);
    if (anchors.length === 1) {
        // Only a start → nothing to insert between; just order the tiles after it.
        return [anchors[0], ...orderTour(anchors[0], tiles, Math.max(0, maxTotal - 1))];
    }
    const kLng = lngScale(anchors[0].lat);
    const route = anchors.slice();
    const rem = tiles.slice();
    while (rem.length && route.length < maxTotal) {
        let bestTile = -1;
        let bestPos = -1;
        let bestCost = Infinity;
        for (let t = 0; t < rem.length; t++) {
            // interior edges only (positions 1..route.length-1), so the endpoints stay put
            for (let i = 0; i < route.length - 1; i++) {
                const cost =
                    dist(route[i], rem[t], kLng) +
                    dist(rem[t], route[i + 1], kLng) -
                    dist(route[i], route[i + 1], kLng);
                if (cost < bestCost) {
                    bestCost = cost;
                    bestTile = t;
                    bestPos = i + 1;
                }
            }
        }
        if (bestTile < 0) break;
        route.splice(bestPos, 0, rem[bestTile]);
        rem.splice(bestTile, 1);
    }
    return route;
}
