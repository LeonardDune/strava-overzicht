import { describe, it, expect } from 'vitest';
import { aggregateActivities, calculateRollingAverage } from '../server/utils/aggregation.js';

describe('aggregateActivities', () => {
    const activities = [
        { start_date: '2024-03-01T10:00:00Z', distance: 1000 },
        { start_date: '2024-06-01T10:00:00Z', distance: 2000 },
        { start_date: '2023-05-01T10:00:00Z', distance: 500 },
    ];

    it('groups by year and sorts chronologically', () => {
        const result = aggregateActivities(activities, 'year');
        expect(result).toHaveLength(2);
        expect(result[0].totalDistance).toBe(500); // 2023
        expect(result[0].activityCount).toBe(1);
        expect(result[1].totalDistance).toBe(3000); // 2024
        expect(result[1].activityCount).toBe(2);
    });

    it('throws on an invalid interval', () => {
        expect(() => aggregateActivities(activities, 'decade')).toThrow();
    });
});

describe('calculateRollingAverage', () => {
    it('returns null until the window is full, then the average', () => {
        expect(calculateRollingAverage([1, 2, 3, 4, 5], 4)).toEqual([null, null, null, 2.5, 3.5]);
    });

    it('handles a window larger than the data', () => {
        expect(calculateRollingAverage([1, 2], 4)).toEqual([null, null]);
    });
});
