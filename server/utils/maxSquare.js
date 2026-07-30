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
function tilesToGrowSquare(visited, sq) {
    if (!sq || sq.size === 0) return { nextSize: 1, needed: [], window: null };
    const K = sq.size;
    let best = null;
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
            if (!best || needed.length < best.needed.length) {
                best = { needed, window: { x0: wx0, y0: wy0, x1: wx0 + K, y1: wy0 + K } };
            }
        }
    }
    return { nextSize: K + 1, needed: best.needed, window: best.window };
}

/** Convenience: max square + the tiles needed to grow it, in one call. */
function maxSquareInfo(visited) {
    const square = maxSquare(visited);
    const grow = tilesToGrowSquare(visited, square);
    return { square, ...grow };
}

module.exports = { maxSquare, tilesToGrowSquare, maxSquareInfo };
