import { describe, it, expect } from 'vitest';
import { tileSamples, insideTile, bestEntry, corridorTiles, insertAlongRoute } from '../server/utils/tileTargets.js';
import { lngLatToTile, tileKey, tileCenter } from '../shared/tiles.js';

const z = 14;
const t = lngLatToTile(52.0, 5.0, z);

describe('tile targets (squadrats aantikken)', () => {
    it('samples points inside the tile, away from its edges', () => {
        const pts = tileSamples(t.x, t.y, z, 60, 3);
        expect(pts).toHaveLength(9);
        for (const p of pts) expect(insideTile(p, t.x, t.y, z, 55)).toBe(true);
    });

    it('picks the road point inside the tile that adds the least between neighbours', () => {
        const pts = tileSamples(t.x, t.y, z, 60, 3);
        const snapped = pts.map(([lng, lat]) => ({ lng, lat }));
        const c = tileCenter(t.x, t.y, z);
        // Neighbours far to the west: the entry should be on the west side, not the centre.
        const prev = [c.lng - 0.05, c.lat];
        const next = [c.lng - 0.05, c.lat + 0.01];
        const e = bestEntry(snapped, t.x, t.y, z, prev, next, 30);
        expect(e[0]).toBeLessThan(c.lng);
    });

    it('ignores snapped points that fell outside the tile', () => {
        const c = tileCenter(t.x, t.y, z);
        const outside = { lng: c.lng + 0.05, lat: c.lat };
        expect(bestEntry([outside, null], t.x, t.y, z, null, null, 30)).toBeNull();
    });

    it('finds unvisited, uncaught tiles near a route, nearest first', () => {
        const c = tileCenter(t.x, t.y, z);
        // A route running through the middle of row t.y, west to east over 3 tiles.
        const coords = [];
        for (let i = 0; i <= 60; i++) coords.push([c.lng + i * 0.001, c.lat]);
        const visited = new Set([tileKey(t.x, t.y)]);
        const caught = new Set([tileKey(t.x + 1, t.y), tileKey(t.x + 2, t.y), tileKey(t.x + 3, t.y)]);
        const res = corridorTiles(coords, visited, caught, z, 900, 50);
        const keys = res.map((r) => r.key);
        expect(keys).not.toContain(tileKey(t.x, t.y));
        expect(keys).not.toContain(tileKey(t.x + 1, t.y));
        // The rows above and below are ~0.8 km from the centre line: in range.
        expect(keys).toContain(tileKey(t.x + 1, t.y - 1));
        for (let i = 1; i < res.length; i++) expect(res[i].distM).toBeGreaterThanOrEqual(res[i - 1].distM);
    });

    it('inserts extra points between controls by their position along the route', () => {
        const route = [];
        for (let i = 0; i <= 100; i++) route.push([5 + i * 0.001, 52]);
        const controls = [route[0], route[50], route[100]];
        const out = insertAlongRoute(controls, [{ pt: [9, 9], index: 70 }, { pt: [8, 8], index: 20 }], route);
        expect(out).toEqual([route[0], [8, 8], route[50], [9, 9], route[100]]);
    });
});
