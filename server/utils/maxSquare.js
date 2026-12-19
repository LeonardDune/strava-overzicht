/**
 * "Max square" analysis for the Squadrats tile game: the largest solid block of
 * KxK visited tiles, and the unvisited tiles you'd need to grow it to (K+1).
 *
 * Tiles are identified by "x,y" keys (slippy-map indices). The visited set is
 * sparse over a huge index range, so we never allocate a grid — the maximal-
 * square DP runs over just the visited tiles via a hash map.
 */

const key = (x, y) => `${x},${y}`;

/**
 * Largest square of contiguous visited tiles.
 * @param {Set<string>} visited - "x,y" tile keys
 * @returns {{size:number, x0?:number, y0?:number, x1?:number, y1?:number}}
 *   size 0 when nothing is visited; otherwise the block covers x0..x1, y0..y1.
 */
function maxSquare(visited) {
    if (!visited || visited.size === 0) return { size: 0 };
    const tiles = [...visited].map((k) => k.split(',').map(Number));
    // Process in (x, then y) order so the three DP neighbours are already known.
    tiles.sort((a, b) => a[0] - b[0] || a[1] - b[1]);

    const dp = new Map();
    let best = { size: 0, x: 0, y: 0 };
    for (const [x, y] of tiles) {
        const a = dp.get(key(x - 1, y)) || 0;
        const b = dp.get(key(x, y - 1)) || 0;
        const c = dp.get(key(x - 1, y - 1)) || 0;
        const v = 1 + Math.min(a, b, c);
        dp.set(key(x, y), v);
        if (v > best.size) best = { size: v, x, y }; // (x, y) = bottom-right corner
    }
    const { size, x, y } = best;
    return { size, x0: x - size + 1, y0: y - size + 1, x1: x, y1: y };
}

/**
 * Unvisited tiles needed to grow the given KxK square to (K+1). Considers the
 * four (K+1)-windows that still contain the current square and picks the one
 * needing the fewest new tiles.
 * @param {Set<string>} visited
 * @param {{size:number,x0:number,y0:number,x1:number,y1:number}} sq
 * @returns {{nextSize:number, needed:string[], window:object|null}}
 */
function tilesToGrowSquare(visited, sq, opts = {}) {
    if (!sq || sq.size === 0) return { nextSize: 1, needed: [], window: null };
    const K = sq.size;
    const windows = [];
    for (const dx of [-1, 0]) {
        for (const dy of [-1, 0]) {
            const wx0 = sq.x0 + dx; // window top-left; dx/dy=0 keeps the square at the corner
            const wy0 = sq.y0 + dy;
            const needed = [];
            for (let x = wx0; x <= wx0 + K; x++) {
                for (let y = wy0; y <= wy0 + K; y++) {
                    if (!visited.has(key(x, y))) needed.push(key(x, y));
                }
            }
            windows.push({ needed, window: { x0: wx0, y0: wy0, x1: wx0 + K, y1: wy0 + K } });
        }
    }
    const fewest = Math.min(...windows.map((w) => w.needed.length));
    let best = windows.find((w) => w.needed.length === fewest);
    // With a start point known (home), prefer the window that is cheapest to
    // ride from there, among those needing at most 2 tiles more than the fewest:
    // 3 tiles on your side of the square beat 2 on the far side.
    if (opts.from) {
        let bestCost = Infinity;
        for (const w of windows) {
            if (w.needed.length > fewest + 2) continue;
            const cost = tourCost(opts.from, w.needed);
            if (cost < bestCost) {
                bestCost = cost;
                best = w;
            }
        }
    }
    return { nextSize: K + 1, needed: best.needed, window: best.window };
}

/**
 * Length (in tiles) of a greedy nearest-neighbour ride from `from` (fractional
 * tile coordinates {fx, fy}) through the centres of the given tiles.
 */
function tourCost(from, keys) {
    const rest = keys.map((k) => {
        const [x, y] = k.split(',').map(Number);
        return { x: x + 0.5, y: y + 0.5 };
    });
    let cur = { x: from.fx, y: from.fy };
    let total = 0;
    while (rest.length) {
        let bi = 0;
        let bd = Infinity;
        rest.forEach((p, i) => {
            const d = Math.hypot(p.x - cur.x, p.y - cur.y);
            if (d < bd) {
                bd = d;
                bi = i;
            }
        });
        total += bd;
        cur = rest.splice(bi, 1)[0];
    }
    return total;
}

/** Convenience: max square + the tiles needed to grow it, in one call. */
function maxSquareInfo(visited, opts = {}) {
    const square = maxSquare(visited);
    const grow = tilesToGrowSquare(visited, square, opts);
    return { square, ...grow };
}

module.exports = { maxSquare, tilesToGrowSquare, maxSquareInfo, tourCost };
