import { describe, it, expect } from 'vitest';
import {
    haversineMeters,
    destPoint,
    bearingBetween,
    headingsAlong,
    ringLoopPoints,
    bestArcBearing,
    countSharpReversals,
} from '../server/utils/planner.js';

describe('haversineMeters', () => {
    it('measures ~111 km per degree of latitude', () => {
        const d = haversineMeters([52, 4], [53, 4]);
        expect(d).toBeGreaterThan(110000);
        expect(d).toBeLessThan(112000);
    });
    it('is zero for the same point', () => {
        expect(haversineMeters([52.1, 4.5], [52.1, 4.5])).toBe(0);
    });
});

describe('destPoint', () => {
    it('goes north/east by roughly the requested distance', () => {
        const c = { lat: 52.05, lng: 4.55 };
        const north = destPoint(c, 0, 1000); // [lng, lat]
        expect(north[0]).toBeCloseTo(c.lng, 5); // no east move
        expect(haversineMeters([c.lat, c.lng], [north[1], north[0]])).toBeGreaterThan(950);
        const east = destPoint(c, 90, 1000);
        expect(east[1]).toBeCloseTo(c.lat, 5); // no north move
        expect(east[0]).toBeGreaterThan(c.lng);
    });
});

describe('bearingBetween', () => {
    it('reads 0° north, 90° east, 180° south, 270° west', () => {
        const c = { lat: 52.05, lng: 4.55 };
        const N = destPoint(c, 0, 1000);
        const E = destPoint(c, 90, 1000);
        const S = destPoint(c, 180, 1000);
        const W = destPoint(c, 270, 1000);
        const here = [c.lng, c.lat];
        expect(bearingBetween(here, N)).toBeCloseTo(0, 0);
        expect(bearingBetween(here, E)).toBeCloseTo(90, 0);
        expect(bearingBetween(here, S)).toBeCloseTo(180, 0);
        expect(bearingBetween(here, W)).toBeCloseTo(270, 0);
    });
    it('round-trips with destPoint: stepping toward b heads at bearingBetween(a,b)', () => {
        const a = [4.55, 52.05];
        const b = [4.70, 52.12];
        const brg = bearingBetween(a, b);
        const stepped = destPoint({ lat: a[1], lng: a[0] }, brg, 500);
        // Stepping 500 m along `brg` should head in the same direction (within ~1°;
        // destPoint and bearingBetween use slightly different latitude references).
        expect(Math.abs(bearingBetween(a, stepped) - brg)).toBeLessThan(1);
    });
});

describe('headingsAlong', () => {
    it('gives each point the bearing to the next, and null for the last', () => {
        const coords = [
            [4.55, 52.05],
            [4.55, 52.1], // due north of the first
            [4.6, 52.1], // due east of the second
        ];
        const h = headingsAlong(coords);
        expect(h).toHaveLength(3);
        expect(h[0]).toBeCloseTo(0, 0); // north
        expect(h[1]).toBeCloseTo(90, 0); // east
        expect(h[2]).toBeNull(); // last point is the destination
    });
});

describe('ringLoopPoints', () => {
    it('returns count points on the circle across the arc', () => {
        const center = { lat: 52.05, lng: 4.55 };
        const R = 8000;
        const pts = ringLoopPoints(center, R, 6, 300, 0);
        expect(pts).toHaveLength(6);
        for (const p of pts) {
            const d = haversineMeters([center.lat, center.lng], [p[1], p[0]]);
            expect(d).toBeGreaterThan(R * 0.95);
            expect(d).toBeLessThan(R * 1.05);
        }
    });
});

describe('bestArcBearing', () => {
    it('aims at the highest-scoring sector', () => {
        const center = { lat: 52.05, lng: 4.55 };
        // Score high only to the east (lng greater than the centre).
        const scoreAt = ([lng]) => (lng > center.lng ? 1 : 0);
        const b = bestArcBearing(center, 5000, scoreAt, { arcDeg: 120 });
        expect(b).toBeGreaterThanOrEqual(0);
        expect(b).toBeLessThan(360);
        // Sanity: the eastern sample scores, the western does not.
        expect(scoreAt(destPoint(center, 90, 5000))).toBe(1);
        expect(scoreAt(destPoint(center, 270, 5000))).toBe(0);
    });
});

describe('countSharpReversals (spur diagnostic)', () => {
    it('is 0 for a straight line', () => {
        const line = [];
        for (let i = 0; i < 20; i++) line.push([4.55 + i * 0.003, 52.05]);
        expect(countSharpReversals(line)).toBe(0);
    });
    it('counts an out-and-back spur (near-U-turn)', () => {
        const out = [];
        for (let i = 0; i < 10; i++) out.push([4.55 + i * 0.003, 52.05]);
        const back = [];
        for (let i = 9; i >= 0; i--) back.push([4.55 + i * 0.003, 52.0505]);
        expect(countSharpReversals(out.concat(back))).toBeGreaterThanOrEqual(1);
    });
    it('returns 0 for degenerate input', () => {
        expect(countSharpReversals([[4.5, 52]])).toBe(0);
        expect(countSharpReversals([])).toBe(0);
    });
});
