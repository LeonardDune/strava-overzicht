import { describe, it, expect } from 'vitest';
import { autoRouteName } from '../client/src/lib/routeName';

describe('autoRouteName (F19.2)', () => {
    const date = new Date(2026, 11, 18);

    it('names a route after sport, distance, round trip and date', () => {
        expect(autoRouteName({ mode: 'race', distanceKm: 42.46, roundTrip: true }, date)).toBe('Racefiets 42,5 km rondrit · 18 dec');
        expect(autoRouteName({ mode: 'walk', distanceKm: 8, roundTrip: false }, date)).toBe('Wandelen 8 km · 18 dec');
    });

    it('falls back when the sport is unknown', () => {
        expect(autoRouteName({ mode: null, distanceKm: 10, roundTrip: false }, date)).toBe('Route 10 km · 18 dec');
    });
});
