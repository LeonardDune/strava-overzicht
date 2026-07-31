import { describe, it, expect } from 'vitest';
import polyline from '@mapbox/polyline';
import {
    lngLatToTile,
    tileToBounds,
    tileCenter,
    polylineToTiles,
    visitedTiles,
    visitFrequency,
    tileKey,
} from '../shared/tiles.js';

describe('lngLatToTile', () => {
    it('computes the expected z14 tile for a known point', () => {
        // Utrecht-ish (52.0, 5.0) at zoom 14.
        expect(lngLatToTile(52.0, 5.0, 14)).toEqual({ x: 8419, y: 5411 });
    });

    it('round-trips: a tile centre maps back to the same tile', () => {
        const z = 14;
        const { x, y } = lngLatToTile(52.09, 5.12, z);
        const c = tileCenter(x, y, z);
        expect(lngLatToTile(c.lat, c.lng, z)).toEqual({ x, y });
    });
});

describe('tileToBounds', () => {
    it('produces a box that contains its own centre', () => {
        const z = 14;
        const { x, y } = lngLatToTile(52.09, 5.12, z);
        const b = tileToBounds(x, y, z);
        const c = tileCenter(x, y, z);
        expect(c.lat).toBeLessThan(b.north);
        expect(c.lat).toBeGreaterThan(b.south);
        expect(c.lng).toBeGreaterThan(b.west);
        expect(c.lng).toBeLessThan(b.east);
    });
});

describe('polylineToTiles', () => {
    it('deduplicates repeated points within the same tile', () => {
        const latlngs = [[52.0, 5.0], [52.0, 5.0], [52.00001, 5.00001]];
        const tiles = polylineToTiles(latlngs, 14);
        expect(tiles.size).toBe(1);
        expect(tiles.has(tileKey(8419, 5411))).toBe(true);
    });
});

describe('visitedTiles', () => {
    it('unions tiles across activities and reads both polyline shapes', () => {
        const line = polyline.encode([[52.0, 5.0], [52.02, 5.05]]);
        const activities = [
            { polyline: line },                       // client shape
            { map: { summary_polyline: line } },      // raw Strava shape
            { name: 'no gps' },                        // skipped
        ];
        const set = visitedTiles(activities, 14, polyline.decode);
        expect(set.size).toBeGreaterThan(0);
        // Both activities describe the same line, so the union equals one line's tiles.
        const single = polylineToTiles(polyline.decode(line), 14);
        expect(set.size).toBe(single.size);
    });

    it('throws without a decode function when no global is present', () => {
        expect(() => visitedTiles([{ polyline: 'abc' }], 14)).toThrow();
    });
});

describe('visitFrequency', () => {
    // Two activities: one along ~52.00, one partly overlapping it.
    const encode = (pts) => polyline.encode(pts);
    const a1 = { polyline: encode([[52.00, 5.00], [52.00, 5.02]]) };
    const a2 = { polyline: encode([[52.00, 5.00], [52.00, 5.05]]) }; // overlaps the start of a1

    it('counts how many activities pass through each tile (once per activity)', () => {
        const freq = visitFrequency([a1, a2], 14, polyline.decode);
        const startTile = (() => { const { x, y } = lngLatToTile(52.0, 5.0, 14); return tileKey(x, y); })();
        // The shared start tile is used by both activities → count 2.
        expect(freq.get(startTile)).toBe(2);
        // Every counted tile is also in the visited set, and counts are >= 1.
        const visited = visitedTiles([a1, a2], 14, polyline.decode);
        for (const [k, n] of freq) {
            expect(n).toBeGreaterThanOrEqual(1);
            expect(visited.has(k)).toBe(true);
        }
    });

    it('is empty for activities without a polyline', () => {
        expect(visitFrequency([{}, { map: {} }], 14, polyline.decode).size).toBe(0);
    });
});
