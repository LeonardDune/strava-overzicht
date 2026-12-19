import { describe, it, expect } from 'vitest';
import { rideCardMessage, rideGains, shouldShowCard, CARD_MAX_AGE_MS, type RideSummary } from '../client/src/lib/afterRide';

const base: RideSummary = {
    activityId: '3',
    name: 'Ochtendrit',
    type: 'Ride',
    distance: 42340,
    startDate: '2026-12-19T07:00:00Z',
    before: { squadrats: 100, squadratinhos: 900, maxSquare: 18 },
    after: { squadrats: 107, squadratinhos: 931, maxSquare: 19 },
};

describe('card after the ride (F24.1b)', () => {
    it('says what the ride added', () => {
        expect(rideCardMessage(base)).toBe('Nieuwe rit: Ochtendrit, 42,3 km. +7 squadrats, +31 squadratinhos, max square 18 → 19.');
    });

    it('uses the singular and leaves out what did not change', () => {
        const s = { ...base, after: { squadrats: 101, squadratinhos: 900, maxSquare: 18 } };
        expect(rideGains(s)).toBe('+1 squadrat');
    });

    it('says so when nothing new was ridden, and skips tiles without a route', () => {
        expect(rideCardMessage({ ...base, after: base.before })).toBe('Nieuwe rit: Ochtendrit, 42,3 km. Geen nieuwe tegels.');
        expect(rideCardMessage({ ...base, before: null, after: null, distance: 0 })).toBe('Nieuwe rit: Ochtendrit.');
    });

    it('shows a card once, and only for a recent ride', () => {
        const now = new Date('2026-12-19T09:00:00Z').getTime();
        expect(shouldShowCard(base, null, now)).toBe(true);
        expect(shouldShowCard(base, '3', now)).toBe(false);
        expect(shouldShowCard(null, null, now)).toBe(false);
        expect(shouldShowCard(base, null, new Date(base.startDate!).getTime() + CARD_MAX_AGE_MS + 1)).toBe(false);
    });
});
