import { describe, it, expect } from 'vitest';
import {
    greedyTour,
    tilesInBounds,
    pointInPolygon,
    radiusBounds,
    haversineMeters,
    nearestOnPath,
    chooseDetourTiles,
    sideOfSegment,
    loopAnchors,
    dropBacktrackAnchors,
    countSharpReversals,
    destPoint,
    ringLoopPoints,
    bestArcBearing,
    bowPoints,
    resamplePolyline,
    polylineOverlapFraction,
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

describe('chooseDetourTiles', () => {
    const est = (arr) => arr.reduce((s, t) => s + 2 * t.np.dist, 0);

    it('returns nothing for empty/degenerate inputs', () => {
        expect(chooseDetourTiles([], 10000, 8000, 4)).toEqual([]);
        const some = [{ key: 'a', np: { dist: 1000, along: 500 } }];
        expect(chooseDetourTiles(some, 10000, 0, 4)).toEqual([]);
        expect(chooseDetourTiles(some, 10000, 8000, 0)).toEqual([]);
    });

    it('spreads along the route and prefers budget-sized detours over tiny ones', () => {
        const cands = [
            { key: 'a', np: { dist: 1000, along: 500 } },
            { key: 'b', np: { dist: 1000, along: 3000 } },
            { key: 'c', np: { dist: 1000, along: 6000 } },
            { key: 'd', np: { dist: 1000, along: 9000 } },
            { key: 'tiny', np: { dist: 50, along: 5000 } }, // near-zero detour
        ];
        const chosen = chooseDetourTiles(cands, 10000, 8000, 4);
        const keys = chosen.map((t) => t.key).sort();
        expect(keys).toEqual(['a', 'b', 'c', 'd']); // the tiny one is skipped
        expect(est(chosen)).toBe(8000); // ~fills the budget
    });

    it('never exceeds the slot cap', () => {
        const cands = Array.from({ length: 20 }, (_, i) => ({
            key: `t${i}`,
            np: { dist: 800, along: i * 500 },
        }));
        expect(chooseDetourTiles(cands, 10000, 40000, 3).length).toBe(3);
    });

    it('tops up toward the budget when tiles cluster in one area', () => {
        const cands = Array.from({ length: 5 }, (_, i) => ({
            key: `c${i}`,
            np: { dist: 500, along: 5000 }, // all in the same bucket
        }));
        const chosen = chooseDetourTiles(cands, 10000, 6000, 5);
        expect(chosen.length).toBe(5); // uses the slots instead of a single tile
    });
});

describe('sideOfSegment', () => {
    // Directed segment west→east along [lng,lat]. "Left" is north (+lat).
    const a = [0, 0];
    const b = [1, 0];
    it('classifies left / right / on-line', () => {
        expect(sideOfSegment(a, b, [0.5, 1])).toBe(1); // north = left
        expect(sideOfSegment(a, b, [0.5, -1])).toBe(-1); // south = right
        expect(sideOfSegment(a, b, [0.5, 0])).toBe(0); // on the line
    });
    it('flips when the segment direction reverses (so a loop uses both sides)', () => {
        expect(sideOfSegment(a, b, [0.5, 1])).toBe(-sideOfSegment(b, a, [0.5, 1]));
    });
});

describe('loopAnchors', () => {
    const S = [5.0, 52.0];
    const P = [5.2, 52.0]; // due east of S

    it('offsets anchors ~r metres perpendicular to the leg, capped at maxAnchors', () => {
        const anchors = loopAnchors([S, P], 1000, 10).flat();
        expect(anchors.length).toBeGreaterThan(0);
        expect(anchors.length).toBeLessThanOrEqual(10);
        for (const [, lat] of anchors) {
            const offM = Math.abs(lat - 52.0) * 110540; // perpendicular to an E-W leg
            expect(offM).toBeGreaterThan(700);
            expect(offM).toBeLessThan(1300);
        }
    });

    it('makes a round trip bulge to opposite sides (a real loop, not a retrace)', () => {
        const [leg0, leg1] = loopAnchors([S, P, S], 1000, 8);
        expect(Math.sign(leg0[0][1] - 52.0)).toBe(-Math.sign(leg1[0][1] - 52.0));
    });

    it('grows monotonically: bigger r pushes anchors further out', () => {
        const near = loopAnchors([S, P], 500, 6).flat()[0][1] - 52.0;
        const far = loopAnchors([S, P], 2000, 6).flat()[0][1] - 52.0;
        expect(Math.abs(far)).toBeGreaterThan(Math.abs(near));
    });
});

describe('dropBacktrackAnchors (anti-spur / "uitstulping")', () => {
    // Leg roughly W→E at Dutch latitude.
    const A = [5.0, 52.0];

    it('keeps a gentle detour bulge along the leg', () => {
        const B = [5.02, 52.0];
        const anchors = [
            [5.005, 52.002],
            [5.01, 52.0025],
            [5.015, 52.002],
        ];
        expect(dropBacktrackAnchors(A, B, anchors)).toEqual(anchors);
    });

    it('drops a single far side-anchor that pokes out and back (a spur)', () => {
        const B = [5.01, 52.0];
        // ~2.2 km north offset on a ~0.7 km leg → an out-and-back spur.
        expect(dropBacktrackAnchors(A, B, [[5.005, 52.02]])).toEqual([]);
    });

    it('removes the reversal tip but keeps the smooth anchors around it', () => {
        const B = [5.03, 52.0];
        const anchors = [
            [5.007, 52.002], // gentle
            [5.014, 52.03], // spike far north
            [5.015, 52.002], // back down → 5.014 is a U-turn tip
            [5.023, 52.002], // gentle
        ];
        const kept = dropBacktrackAnchors(A, B, anchors);
        expect(kept).not.toContainEqual([5.014, 52.03]);
        expect(kept).toContainEqual([5.007, 52.002]);
        expect(kept).toContainEqual([5.023, 52.002]);
    });

    it('keeps a legitimate ~90° corner (below the reversal threshold)', () => {
        const B = [5.005, 52.01]; // leg turns north at the anchor
        expect(dropBacktrackAnchors(A, B, [[5.005, 52.0]])).toEqual([[5.005, 52.0]]);
    });

    it('drops a duplicated anchor (zero-length step)', () => {
        const B = [5.01, 52.0];
        const kept = dropBacktrackAnchors(A, B, [[5.005, 52.0], [5.005, 52.0]]);
        expect(kept).toEqual([[5.005, 52.0]]);
    });

    it('returns [] for no anchors', () => {
        expect(dropBacktrackAnchors(A, [5.01, 52.0], [])).toEqual([]);
    });
});

describe('countSharpReversals (spurs in the routed geometry)', () => {
    it('is 0 for a straight line', () => {
        const straight = [];
        for (let i = 0; i < 10; i++) straight.push([4.4 + i * 0.003, 52.0]);
        expect(countSharpReversals(straight)).toBe(0);
    });

    it('is 0 for a gentle bend', () => {
        expect(countSharpReversals([[4.4, 52.0], [4.404, 52.0], [4.408, 52.002]])).toBe(0);
    });

    it('counts an out-and-back spur (near-U-turn)', () => {
        const spur = [
            [4.4, 52.0],
            [4.403, 52.0],
            [4.406, 52.0],
            [4.406, 52.004], // ~440 m north …
            [4.406, 52.0], // … and straight back → a spike
            [4.409, 52.0],
            [4.412, 52.0],
        ];
        expect(countSharpReversals(spur)).toBeGreaterThanOrEqual(1);
    });

    it('a spikier route scores higher than a smoother one', () => {
        const smooth = [];
        for (let i = 0; i < 12; i++) smooth.push([4.4 + i * 0.003, 52.0]);
        const spiky = [];
        for (let i = 0; i < 12; i++) spiky.push([4.4 + i * 0.003, 52.0 + (i % 2) * 0.004]);
        expect(countSharpReversals(spiky)).toBeGreaterThan(countSharpReversals(smooth));
    });

    it('returns 0 for degenerate input', () => {
        expect(countSharpReversals([])).toBe(0);
        expect(countSharpReversals([[4.4, 52.0]])).toBe(0);
    });
});

describe('ring-loop geometry (option 1)', () => {
    const C = { lat: 52.0, lng: 4.5 };

    it('destPoint goes north/east by roughly the requested distance', () => {
        const [lng, lat] = destPoint(C, 0, 1000); // due north
        expect(lng).toBeCloseTo(4.5, 4);
        expect((lat - 52.0) * 110540).toBeCloseTo(1000, -1);
        const [lng2] = destPoint(C, 90, 1000); // due east
        expect(lng2).toBeGreaterThan(4.5);
    });

    it('ringLoopPoints returns count points on the circle across the arc', () => {
        const R = 8000;
        const pts = ringLoopPoints(C, R, 5, 280, 30);
        expect(pts).toHaveLength(5);
        for (const [lng, lat] of pts) {
            const dx = (lng - C.lng) * 111320 * Math.cos((C.lat * Math.PI) / 180);
            const dy = (lat - C.lat) * 110540;
            expect(Math.hypot(dx, dy)).toBeCloseTo(R, -2); // on the radius-R circle
        }
    });

    it('routing start→ring→start is a smooth loop (few sharp reversals)', () => {
        const ring = ringLoopPoints(C, 8000, 6, 300, 0);
        const loop = [[C.lng, C.lat], ...ring, [C.lng, C.lat]];
        // straight-line loop through evenly-spread ring points barely reverses
        expect(countSharpReversals(loop)).toBeLessThanOrEqual(1);
    });

    it('bestArcBearing aims at the highest-scoring sector', () => {
        // Score high only to the east (bearing ~90°).
        const scoreAt = ([lng]) => (lng > C.lng ? 1 : 0);
        const start = bestArcBearing(C, 8000, scoreAt, { arcDeg: 120, samples: 36 });
        // The 120° arc centred on east (30–150°) should be chosen → start near 30°.
        const mid = start + 60;
        expect(Math.cos(((mid - 90) * Math.PI) / 180)).toBeGreaterThan(0.5);
    });

    it('bowPoints bows to one side, max in the middle, and flips with side', () => {
        const A = { lat: 52.0, lng: 4.4 };
        const B = { lat: 52.0, lng: 4.5 }; // due east
        const left = bowPoints(A, B, 2000, 5, 1);
        expect(left).toHaveLength(5);
        // For an eastward leg, side +1 (perpendicular = north) bows north (higher lat).
        const lats = left.map((p) => p[1]);
        expect(Math.min(...lats)).toBeGreaterThan(52.0); // all north of the line
        expect(lats[2]).toBeGreaterThan(lats[0]); // middle bulges most
        expect(lats[2]).toBeGreaterThan(lats[4]);
        // Endpoints stay between A and B in longitude, in order.
        expect(left[0][0]).toBeGreaterThan(4.4);
        expect(left[4][0]).toBeLessThan(4.5);
        // Opposite side bows the other way.
        const right = bowPoints(A, B, 2000, 5, -1);
        expect(Math.max(...right.map((p) => p[1]))).toBeLessThan(52.0);
    });

    it('a straight-line bow route has no sharp reversals', () => {
        const A = { lat: 52.0, lng: 4.4 };
        const B = { lat: 52.0, lng: 4.55 };
        const route = [[A.lng, A.lat], ...bowPoints(A, B, 3000, 4, 1), [B.lng, B.lat]];
        expect(countSharpReversals(route)).toBe(0);
    });

    it('resamplePolyline spaces points and keeps the ends', () => {
        const line = [];
        for (let i = 0; i <= 20; i++) line.push([4.4 + i * 0.001, 52.0]); // ~1.4 km, ~68 m steps
        const rs = resamplePolyline(line, 300);
        expect(rs[0]).toEqual(line[0]);
        expect(rs[rs.length - 1]).toEqual(line[line.length - 1]);
        expect(rs.length).toBeLessThan(line.length); // thinned
        expect(rs.length).toBeGreaterThan(2);
    });

    it('polylineOverlapFraction: retrace ≈ 1, a separate loop ≈ 0', () => {
        const out = [];
        for (let i = 0; i <= 20; i++) out.push([4.4 + i * 0.003, 52.0]);
        const backSame = [...out].reverse(); // retraces
        expect(polylineOverlapFraction(out, backSame, 60)).toBeGreaterThan(0.9);
        const backAway = out.map(([lng]) => [lng, 52.03]); // ~3.3 km north — a real loop
        expect(polylineOverlapFraction(out, backAway, 60)).toBeLessThan(0.1);
    });
});
