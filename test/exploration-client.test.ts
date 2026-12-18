import { describe, it, expect } from 'vitest';
import { calendarWeeks, discoveryShare, monthLabel } from '../client/src/lib/exploration';

describe('exploration helpers (EPIC 21)', () => {
    it('labels months in Dutch', () => {
        expect(monthLabel('2026-03')).toBe('mrt');
        expect(monthLabel('2026-12', true)).toBe("dec '26");
    });

    it('computes the share of new ground', () => {
        expect(discoveryShare([{ month: '2026-12', newTiles: 2, repeatTiles: 6, newTiles17: 0, rides: 2, maxSquare: 1 }])).toBe(25);
        expect(discoveryShare([])).toBeNull();
    });

    it('builds a calendar ending on today, Monday on top', () => {
        const today = new Date(2026, 11, 18); // Friday
        const weeks = calendarWeeks([{ date: '2026-12-18', newTiles: 4 }, { date: '2026-12-14', newTiles: 1 }], today, 2);
        expect(weeks).toHaveLength(2);
        const last = weeks[1];
        expect(last[0]?.date).toBe('2026-12-14'); // Monday
        expect(last[0]?.level).toBe(1);
        expect(last[4]).toMatchObject({ date: '2026-12-18', newTiles: 4, level: 4 });
        expect(last[5]).toBeNull(); // Saturday: after today
        expect(weeks[0][0]?.date).toBe('2026-12-07');
    });
});
