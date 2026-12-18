import { describe, it, expect } from 'vitest';
import {
    filterActivities,
    monthlyHistogram,
    rangeLabel,
    rangeYear,
    isFiltered,
    addMonths,
    normalizeText,
    EMPTY_FILTER,
} from '../client/src/lib/filters';
import { visibleWindow } from '../client/src/lib/virtualList';
import type { Activity } from '../client/src/types';

function act(id: number, name: string, type: string, date: string, km: number): Activity {
    return { id, name, type, start_date: date, distance: km * 1000 } as Activity;
}

const list = [
    act(1, 'Rondje Crème-meer', 'Ride', '2024-01-15T10:00:00Z', 40),
    act(2, 'Ochtendloop', 'Run', '2024-03-02T07:00:00Z', 10),
    act(3, 'Avondrit', 'Ride', '2025-06-20T18:00:00Z', 60),
];

describe('filters', () => {
    it('filters by type, month range and name', () => {
        expect(filterActivities(list, { ...EMPTY_FILTER, type: 'Ride' }).map((a) => a.id)).toEqual([1, 3]);
        expect(filterActivities(list, { ...EMPTY_FILTER, from: '2024-02', to: '2024-12' }).map((a) => a.id)).toEqual([2]);
        expect(filterActivities(list, { ...EMPTY_FILTER, from: '2025-01' }).map((a) => a.id)).toEqual([3]);
        expect(filterActivities(list, { ...EMPTY_FILTER, query: 'creme rondje' }).map((a) => a.id)).toEqual([1]);
        expect(filterActivities(list, EMPTY_FILTER)).toHaveLength(3);
    });

    it('normalizes accents and case', () => {
        expect(normalizeText('Crème BRÛLÉE')).toBe('creme brulee');
    });

    it('knows when a filter is set', () => {
        expect(isFiltered(EMPTY_FILTER)).toBe(false);
        expect(isFiltered({ ...EMPTY_FILTER, query: '  ' })).toBe(false);
        expect(isFiltered({ ...EMPTY_FILTER, from: '2024-01' })).toBe(true);
    });

    it('builds a monthly histogram without gaps', () => {
        const bars = monthlyHistogram(list, new Date('2025-07-10T12:00:00Z'));
        expect(bars[0]).toMatchObject({ month: '2024-01', km: 40, count: 1 });
        expect(bars).toHaveLength(19); // jan 2024 .. jul 2025
        expect(bars.find((b) => b.month === '2024-02')).toMatchObject({ km: 0, count: 0 });
        expect(bars.find((b) => b.month === '2025-06')).toMatchObject({ km: 60, count: 1 });
    });

    it('labels ranges', () => {
        expect(rangeLabel({ from: null, to: null })).toBe('Alles');
        expect(rangeLabel({ from: '2024-01', to: '2024-12' })).toBe('2024');
        expect(rangeLabel({ from: '2024-03', to: null })).toBe('mrt 2024 – nu');
        expect(rangeYear({ from: '2024-01', to: '2024-11' })).toBeNull();
    });

    it('adds months across years', () => {
        expect(addMonths('2024-11', 3)).toBe('2025-02');
        expect(addMonths('2025-01', -1)).toBe('2024-12');
    });
});

describe('virtual list window', () => {
    it('renders the rows in view plus overscan', () => {
        expect(visibleWindow(0, 400, 50, 1000, 5)).toEqual({ start: 0, end: 14 });
        expect(visibleWindow(5000, 400, 50, 1000, 5)).toEqual({ start: 95, end: 114 });
        expect(visibleWindow(49900, 400, 50, 1000, 5)).toEqual({ start: 993, end: 1000 });
        expect(visibleWindow(0, 400, 50, 0)).toEqual({ start: 0, end: 0 });
    });
});
