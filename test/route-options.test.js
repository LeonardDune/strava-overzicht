import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { routeCells, overlapShare, pickDistinctOptions, compassWord, routeDirection } = require('../server/utils/routeOptions');

/** Straight [lng, lat] line from a to b in n steps. */
function line(a, b, n = 40) {
    const out = [];
    for (let i = 0; i <= n; i++) out.push([a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]);
    return out;
}

describe('routeOptions', () => {
    const north = line([4.5, 52.0], [4.5, 52.1]);
    const northShifted = line([4.5005, 52.0], [4.5005, 52.1]); // ~35 m east: same road
    const east = line([4.5, 52.0], [4.65, 52.0]);

    it('overlapShare: same road ≈ 1, different direction ≈ 0', () => {
        expect(overlapShare(routeCells(north), routeCells(northShifted))).toBeGreaterThan(0.8);
        expect(overlapShare(routeCells(north), routeCells(east))).toBeLessThan(0.1);
        expect(overlapShare(new Set(), routeCells(east))).toBe(0);
    });

    it('pickDistinctOptions keeps the best and skips near-duplicates', () => {
        const ranked = [
            { id: 'a', coords: north },
            { id: 'b', coords: northShifted },
            { id: 'c', coords: east },
            { id: 'd', coords: line([4.5, 52.0], [4.4, 51.95]) },
            { id: 'e', coords: line([4.5, 52.0], [4.5, 51.9]) },
        ];
        const cells = (c) => routeCells(c.coords);
        expect(pickDistinctOptions(ranked, cells).map((c) => c.id)).toEqual(['a', 'c', 'd']);
        expect(pickDistinctOptions(ranked, cells, { max: 2 }).map((c) => c.id)).toEqual(['a', 'c']);
        // The gate applies to alternatives only, never to the first option.
        expect(pickDistinctOptions(ranked, cells, { accept: (c) => c.id === 'e' }).map((c) => c.id)).toEqual(['a', 'e']);
    });

    it('compassWord and routeDirection', () => {
        expect(compassWord(0)).toBe('noord');
        expect(compassWord(359)).toBe('noord');
        expect(compassWord(95)).toBe('oost');
        expect(compassWord(-135)).toBe('zuidwest');
        expect(routeDirection(east)).toBe('oost');
        expect(routeDirection(north)).toBe('noord');
        expect(routeDirection([[4.5, 52]])).toBeNull();
    });
});
