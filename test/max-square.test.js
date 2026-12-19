import { describe, it, expect } from 'vitest';
import { maxSquare, tilesToGrowSquare, maxSquareInfo } from '../server/utils/maxSquare.js';

/** Build a Set of "x,y" keys for a solid rectangle of visited tiles. */
function block(x0, y0, w, h) {
    const s = new Set();
    for (let x = x0; x < x0 + w; x++) for (let y = y0; y < y0 + h; y++) s.add(`${x},${y}`);
    return s;
}

describe('maxSquare', () => {
    it('is size 0 for an empty set', () => {
        expect(maxSquare(new Set())).toEqual({ size: 0 });
    });

    it('finds a solid 3x3 block', () => {
        const sq = maxSquare(block(0, 0, 3, 3));
        expect(sq).toEqual({ size: 3, x0: 0, y0: 0, x1: 2, y1: 2 });
    });

    it('caps a rectangle at its shorter side', () => {
        expect(maxSquare(block(10, 20, 5, 2)).size).toBe(2); // 5 wide, 2 tall → 2x2
    });

    it('finds the square, not stray tiles around it', () => {
        const s = block(5, 5, 2, 2); // a 2x2
        s.add('100,100'); // an isolated tile far away
        expect(maxSquare(s).size).toBe(2);
    });
});

describe('tilesToGrowSquare', () => {
    it('needs the whole surrounding ring for a lone 2x2 (5 new tiles → 3x3)', () => {
        const s = block(0, 0, 2, 2);
        const grow = tilesToGrowSquare(s, maxSquare(s));
        expect(grow.nextSize).toBe(3);
        expect(grow.needed.length).toBe(5); // 9 − 4 already visited
        // none of the needed tiles are already visited
        expect(grow.needed.every((k) => !s.has(k))).toBe(true);
    });

    it('picks the cheapest window: only the missing tile when a 3x3 lacks one corner', () => {
        const s = block(0, 0, 3, 3);
        s.delete('2,2'); // now the max solid square is 2x2
        const sq = maxSquare(s);
        expect(sq.size).toBe(2);
        const grow = tilesToGrowSquare(s, sq);
        expect(grow.nextSize).toBe(3);
        expect(grow.needed).toEqual(['2,2']); // completing the 3x3 needs just that tile
    });

    it('with a home, picks the window on the home side (all windows tie)', () => {
        const s = block(10, 10, 2, 2); // lone 2x2: every 3x3 window needs 5 tiles
        const sq = maxSquare(s);
        const west = tilesToGrowSquare(s, sq, { from: { fx: 0, fy: 11 } });
        expect(west.window.x0).toBe(9); // grows toward the west
        const east = tilesToGrowSquare(s, sq, { from: { fx: 30, fy: 11 } });
        expect(east.window.x0).toBe(10); // grows toward the east
    });

    it('does not trade more than 2 extra tiles for a closer window', () => {
        const s = block(0, 0, 3, 3);
        s.delete('2,2'); // the 3x3 at (0,0) needs just 1 tile
        // Home far to the north-west: the NW window needs 5 tiles (4 more than the
        // best), so it is ruled out; a window needing at most 3 is taken.
        const grow = tilesToGrowSquare(s, maxSquare(s), { from: { fx: -50, fy: -50 } });
        expect(grow.needed.length).toBeLessThanOrEqual(3);
        expect(grow.window.x0 === -1 && grow.window.y0 === -1).toBe(false);
    });

    it('handles an empty board', () => {
        expect(tilesToGrowSquare(new Set(), { size: 0 })).toEqual({ nextSize: 1, needed: [], window: null });
    });
});

describe('maxSquareInfo', () => {
    it('returns the square plus the tiles needed to grow it', () => {
        const s = block(0, 0, 2, 2);
        const info = maxSquareInfo(s);
        expect(info.square.size).toBe(2);
        expect(info.nextSize).toBe(3);
        expect(info.needed.length).toBe(5);
    });
});
