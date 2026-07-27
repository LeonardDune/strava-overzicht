import { describe, it, expect } from 'vitest';
import {
    greedyTour,
    tilesInBounds,
    pointInPolygon,
    radiusBounds,
    haversineMeters,
    nearestOnPath,
} from '../server/utils/planner.js';
import { lngLatToTile, tileKey } from '../shared/tiles.js';

describe('greedyTour', () => {
    // start(0) + 2 candidates
    const matrix = [
        [0, 1000, 3000],
        [1000, 0, 1000],
        [3000, 1000, 0],
    ];

    it('one-way visits the nearest reachable candidates within budget', () => {
        const { selected } = greedyTour(matrix, 2500, 'one-way');
        expect(selected).toEqual([1, 2]); // 0->1 (1000) then 1->2 (1000) = 2000 <= 2500
    });

    it('round trip reserves budget for the return leg', () => {
        const { selected, traveledMeters } = greedyTour(matrix, 2500, 'round');
        expect(selected).toEqual([1]); // adding 2 would need a 3000 m return, over budget
        expect(traveledMeters).toBe(2000); // 0->1 (1000) + return 1->0 (1000)
    });

    it('skips a candidate unreachable from the start but reaches it via another', () => {
        const m = [
            [0, null, 800],
            [null, 0, 500],
            [800, 500, 0],
        ];
        // Start cannot reach 1 directly (null), but 0->2->1 works.
        const { selected } = greedyTour(m, 10000, 'one-way');
        expect(selected).toEqual([2, 1]);
    });

    it('leaves out a candidate unreachable by any path', () => {
        const m = [
            [0, 800, null],
            [800, 0, null],
            [null, null, 0],
        ];
        const { selected } = greedyTour(m, 10000, 'one-way');
        expect(selected).toEqual([1]); // candidate 2 unreachable from anywhere used
    });

    it('returns nothing when the budget fits no candidate', () => {
        expect(greedyTour(matrix, 500, 'one-way').selected).toEqual([]);
    });
});

describe('pointInPolygon', () => {
    const square = [
        [0, 0],
        [0, 10],
        [10, 10],
        [10, 0],
    ];
    it('detects inside and outside points', () => {
        expect(pointInPolygon([5, 5], square)).toBe(true);
        expect(pointInPolygon([15, 5], square)).toBe(false);
    });
});

describe('tilesInBounds', () => {
    it('covers the tile containing a point inside the bounds', () => {
        const p = { lat: 52.09, lng: 5.11 };
        const bounds = { north: p.lat + 0.02, south: p.lat - 0.02, east: p.lng + 0.02, west: p.lng - 0.02 };
        const keys = tilesInBounds(bounds, 14).map((t) => t.key);
        const { x, y } = lngLatToTile(p.lat, p.lng, 14);
        expect(keys).toContain(tileKey(x, y));
    });
});

describe('nearestOnPath', () => {
    // A path heading east along ~52.0.
    const path = [
        [52.0, 5.0],
        [52.0, 5.01],
        [52.0, 5.02],
        [52.0, 5.03],
    ];

    it('finds the closest vertex and its along-distance', () => {
        const r = nearestOnPath([52.0, 5.02], path);
        expect(r.dist).toBeLessThan(5); // essentially on the path
        expect(r.along).toBeGreaterThan(1000); // ~2 km along (2 * ~687 m)
        expect(r.along).toBeLessThan(1600);
    });

    it('reports the perpendicular offset for a point beside the path', () => {
        const r = nearestOnPath([52.01, 5.0], path); // ~1.1 km north of the start
        expect(r.dist).toBeGreaterThan(1000);
        expect(r.dist).toBeLessThan(1200);
        expect(r.along).toBe(0);
    });
});

describe('radiusBounds', () => {
    it('produces a box roughly the radius in size', () => {
        const b = radiusBounds({ lat: 52, lng: 5 }, 10000); // 10 km
        // ~0.09° latitude for 10 km
        expect(b.north - b.south).toBeGreaterThan(0.16);
        expect(b.north - b.south).toBeLessThan(0.20);
        expect(haversineMeters([b.south, 5], [b.north, 5])).toBeGreaterThan(19000);
    });
});
