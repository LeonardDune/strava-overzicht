import { describe, it, expect } from 'vitest';
import polyline from '@mapbox/polyline';
import {
    lngLatToTile,
    tileToBounds,
    tileCenter,
    polylineToTiles,
    polylineToTilesInset,
    tileToLatLng,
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

describe('polylineToTiles: the line between vertices', () => {
    const z = 17;
    // A straight east-west line of ~2 km with only two vertices.
    const a = [52.0, 5.0];
    const b = [52.0, 5.03];

    it('fills every tile a long straight segment crosses', () => {
        const tiles = polylineToTiles([a, b], z);
        const x0 = lngLatToTile(a[0], a[1], z).x;
        const x1 = lngLatToTile(b[0], b[1], z).x;
        // One row of tiles from x0 to x1, none skipped.
        expect(tiles.size).toBe(x1 - x0 + 1);
    });

    it('counts a tile whose corner the segment only clips', () => {
        // Diagonal through the shared corner region of four tiles, slightly off
        // the exact corner so it passes through a neighbour tile.
        const { x, y } = lngLatToTile(52.0, 5.0, z);
        const nw = tileToLatLng(x + 1, y + 1, z); // SE corner of (x, y)
        const p = [nw.lat + 0.0008, nw.lng - 0.0012];
        const q = [nw.lat - 0.0008, nw.lng + 0.0010];
        const tiles = polylineToTiles([p, q], z);
        expect(tiles.size).toBe(3);
    });

    it('does not fill a gap longer than 3 km (GPS pause or train)', () => {
        const far = [52.0, 5.1]; // ~6.9 km east
        const tiles = polylineToTiles([a, far], z);
        expect(tiles.size).toBe(2);
    });
});

describe('polylineToTilesInset', () => {
    const z = 14;
    const { x, y } = lngLatToTile(52.0, 5.0, z);
    const b = tileToBounds(x, y, z);
    const midLat = (b.north + b.south) / 2;

    it('skips a tile the line only grazes', () => {
        // Runs ~10 m inside the west edge of the neighbour tile (x+1): crosses it, but barely.
        const lng = b.east + 0.00015;
        const line = [[b.north - 0.001, lng], [b.south + 0.001, lng]];
        expect(polylineToTiles(line, z).has(tileKey(x + 1, y))).toBe(true);
        expect(polylineToTilesInset(line, z, 30).has(tileKey(x + 1, y))).toBe(false);
    });

    it('keeps a tile the line enters deep enough', () => {
        const line = [[midLat, b.west - 0.002], [midLat, b.west + 0.003]]; // ~200 m inside
        expect(polylineToTilesInset(line, z, 30).has(tileKey(x, y))).toBe(true);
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
