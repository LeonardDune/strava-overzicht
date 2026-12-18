import { describe, it, expect } from 'vitest';
import { syncPercent, syncText } from '../client/src/lib/syncProgress';

describe('first-sync progress text and bar', () => {
    it('has no percentage without an estimate', () => {
        expect(syncPercent({ active: true, fetched: 400, expected: null })).toBeNull();
        expect(syncPercent(undefined)).toBeNull();
    });

    it('caps the bar at 95% because the estimate can be low', () => {
        expect(syncPercent({ active: true, fetched: 400, expected: 1000 })).toBe(40);
        expect(syncPercent({ active: true, fetched: 1200, expected: 1000 })).toBe(95);
        expect(syncPercent({ active: true, fetched: 0, expected: 1000 })).toBe(2);
    });

    it('says what is happening', () => {
        expect(syncText({ active: false, fetched: 0, expected: null })).toBe('Verbinden met Strava…');
        expect(syncText({ active: true, fetched: 400, expected: 1450 })).toBe('400 van ongeveer 1.450 activiteiten opgehaald');
        expect(syncText({ active: true, fetched: 1600, expected: 1450 })).toBe('1.600 activiteiten opgehaald');
    });
});
