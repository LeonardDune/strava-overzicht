import { describe, it, expect } from 'vitest';
import { geoDistance, roundCoords } from '../server/utils/activityProcessing.js';

describe('geoDistance (Haversine)', () => {
    it('accounts for longitude differences (regression for the Δλ bug)', () => {
        // Same latitude, 0.1° longitude apart at ~52°N.
        // Expected ≈ 0.1° * 111320 m/° * cos(52°) ≈ 6854 m.
        const d = geoDistance([52.0, 5.0], [52.0, 5.1]);
        expect(d).toBeGreaterThan(6700);
        expect(d).toBeLessThan(7000);
    });

    it('handles pure north-south distance', () => {
        // 0.1° latitude ≈ 11132 m.
        const d = geoDistance([52.0, 5.0], [52.1, 5.0]);
        expect(d).toBeGreaterThan(11000);
        expect(d).toBeLessThan(11300);
    });

    it('returns 0 for identical points', () => {
        expect(geoDistance([52.0, 5.0], [52.0, 5.0])).toBeCloseTo(0, 5);
    });
});

describe('roundCoords', () => {
    it('rounds to the given precision', () => {
        expect(roundCoords([52.00567, 5.12345], 3)).toBe('52.006,5.123');
    });

    it('defaults to 3 decimals', () => {
        expect(roundCoords([52.00567, 5.12345])).toBe('52.006,5.123');
    });
});
