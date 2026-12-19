import { describe, it, expect } from 'vitest';
import { hotTileRects } from '../server/utils/hotTiles.js';
import { lngLatToTile, tileKey, tileToBounds } from '../shared/tiles.js';

const z = 17;
const bbox = { west: 4.9, east: 5.2, south: 51.9, north: 52.1 };
const home = lngLatToTile(52.0, 5.0, z);

/** A horizontal row of `len` tiles starting `dx` tiles east of home, ridden `count` times. */
function row(freq, dx, dy, len, count) {
    for (let i = 0; i < len; i++) freq.set(tileKey(home.x + dx + i, home.y + dy), count);
}

describe('hotTileRects', () => {
    it('merges a hot row into one rectangle and skips rarely ridden tiles', () => {
        const freq = new Map();
        row(freq, 10, 0, 8, 40); // a road ridden 40× (8 tiles long)
        row(freq, 10, 5, 8, 1); // a road ridden once
        for (let i = 0; i < 40; i++) freq.set(tileKey(home.x + 30 + i, home.y + 30), 1); // lots of quiet tiles
        const r = hotTileRects(freq, { z, bbox });
        expect(r.rings.length).toBe(1);
        expect(r.tiles).toBe(8);
        expect(r.rings[0]).toHaveLength(5);
        expect(r.rings[0][0]).toEqual(r.rings[0][4]); // closed ring
    });

    it('never excludes tiles near the points the route must reach', () => {
        const freq = new Map();
        row(freq, -3, 0, 7, 50); // hot road straight through home
        const b = tileToBounds(home.x, home.y, z);
        const homePt = [(b.west + b.east) / 2, (b.north + b.south) / 2];
        const r = hotTileRects(freq, { z, bbox, keepClear: [homePt], clearM: 400 });
        // Tiles within 400 m (~2 tiles) of home are kept; only the far ends may be excluded.
        for (const ring of r.rings) {
            const west = Math.min(...ring.map((p) => p[0]));
            const east = Math.max(...ring.map((p) => p[0]));
            expect(homePt[0] < west || homePt[0] > east).toBe(true);
        }
    });

    it('stays inside the perimeter and vertex budget', () => {
        const freq = new Map();
        for (let k = 0; k < 30; k++) row(freq, 0, 10 + 3 * k, 3, 20); // 30 separate hot stubs
        const r = hotTileRects(freq, { z, bbox, perimeterBudgetM: 10000, vertexBudget: 100 });
        expect(r.perimeterM).toBeLessThanOrEqual(10000);
        expect(r.rings.length * 5).toBeLessThanOrEqual(100);
        expect(r.rings.length).toBeGreaterThan(0);
    });

    it('returns nothing when no tile in the area is hot', () => {
        const freq = new Map([[tileKey(home.x, home.y), 2]]);
        expect(hotTileRects(freq, { z, bbox }).rings).toEqual([]);
    });
});
