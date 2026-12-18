import { describe, it, expect } from 'vitest';
import {
    geoDistance,
    identifyFrequentPoints,
    markHomeBasedCircularActivities,
    markCommuteActivities,
    localStartTime,
    isCommuteTime,
} from '../server/utils/activityProcessing.js';

// Home and work ~6.9 km apart at the same latitude (Utrecht-ish).
const HOME = [52.09, 5.10];
const WORK = [52.09, 5.20];
const ELSEWHERE = [52.30, 5.60];

let nextId = 1;
/**
 * Build a Strava-like activity. `local` is the local wall-clock start
 * (written with Strava's misleading Z suffix); `utcOffsetH` is the offset
 * Strava reports. start_date is derived as real UTC.
 */
function ride({ from, to, local, utcOffsetH = 1, commute = false }) {
    const localDate = new Date(local);
    const utc = new Date(localDate.getTime() - utcOffsetH * 3600 * 1000);
    return {
        id: nextId++,
        start_latlng: from,
        end_latlng: to,
        start_date: utc.toISOString().replace('.000Z', 'Z'),
        start_date_local: local,
        utc_offset: utcOffsetH * 3600,
        commute,
    };
}

function classify(activities, frequentPoints) {
    markHomeBasedCircularActivities(activities, frequentPoints, 500, 1000, geoDistance);
    markCommuteActivities(activities, frequentPoints, 500, 2000, geoDistance);
    return activities;
}

describe('localStartTime / isCommuteTime', () => {
    it('uses start_date_local, not the server time zone', () => {
        // 07:30 local in winter = 06:30 UTC; 10:30 local in summer = 08:30 UTC.
        const winter = ride({ from: HOME, to: WORK, local: '2026-01-14T07:30:00Z', utcOffsetH: 1 });
        expect(localStartTime(winter).getUTCHours()).toBe(7);
        const summerLate = ride({ from: HOME, to: WORK, local: '2026-06-17T10:30:00Z', utcOffsetH: 2 });
        expect(localStartTime(summerLate).getUTCHours()).toBe(10);
    });

    it('falls back to start_date + utc_offset when start_date_local is missing', () => {
        const act = { start_date: '2026-06-17T15:10:00Z', utc_offset: 7200 };
        expect(localStartTime(act).getUTCHours()).toBe(17);
    });

    it('takes the weekday from local time', () => {
        // Monday 00:30 local (+2) is still Sunday in UTC.
        const act = ride({ from: HOME, to: WORK, local: '2026-06-15T00:30:00Z', utcOffsetH: 2 });
        expect(localStartTime(act).getUTCDay()).toBe(1);
    });

    it('accepts weekday morning and evening windows only', () => {
        expect(isCommuteTime(new Date('2026-01-14T07:30:00Z'))).toBe(true); // Wed morning
        expect(isCommuteTime(new Date('2026-01-14T17:45:00Z'))).toBe(true); // Wed evening
        expect(isCommuteTime(new Date('2026-01-14T13:00:00Z'))).toBe(false); // Wed midday
        expect(isCommuteTime(new Date('2026-01-17T07:30:00Z'))).toBe(false); // Saturday
    });
});

describe('identifyFrequentPoints', () => {
    it('merges a place split over grid cells instead of dropping it', async () => {
        // 6 starts at home, scattered around a 0.001° grid line: 3 + 3 per
        // cell, each cell under the threshold of 5 on its own.
        const acts = [];
        [52.0904, 52.0904, 52.0904, 52.0906, 52.0906, 52.0906].forEach((lat, i) => {
            acts.push({ start_latlng: [lat, 5.1001], end_latlng: [52.2 + i * 0.05, 5.6] });
        });
        const points = await identifyFrequentPoints(acts, 5, 300);
        expect(points).toHaveLength(1);
        expect(geoDistance(points[0], [52.0905, 5.1001])).toBeLessThan(50);
    });

    it('keeps places further apart than the radius separate', async () => {
        const acts = [];
        for (let i = 0; i < 5; i++) acts.push({ start_latlng: HOME, end_latlng: WORK });
        const points = await identifyFrequentPoints(acts, 5, 300);
        expect(points).toHaveLength(2);
    });
});

describe('markCommuteActivities', () => {
    it('detects weekday home-work rides in both directions', async () => {
        const acts = [];
        // Two weeks of commuting, Mon-Fri, winter time.
        for (const day of [12, 13, 14, 15, 16, 19, 20]) {
            const d = String(day).padStart(2, '0');
            acts.push(ride({ from: HOME, to: WORK, local: `2026-01-${d}T07:45:00Z` }));
            acts.push(ride({ from: WORK, to: HOME, local: `2026-01-${d}T17:15:00Z` }));
        }
        const points = await identifyFrequentPoints(acts, 5, 300);
        classify(acts, points);
        expect(acts.every(a => a.is_commute)).toBe(true);
    });

    it('catches an early summer ride that UTC-based reading missed', () => {
        // 05:30 local (+2) = 03:30 UTC: the old
        // code (UTC container) dropped it.
        const early = ride({ from: HOME, to: WORK, local: '2026-06-17T05:30:00Z', utcOffsetH: 2 });
        classify([early], [HOME, WORK]);
        expect(early.is_commute).toBe(true);
    });

    it('rejects a ride that is only in the window in UTC', () => {
        // 11:30 local (+2) = 09:30 UTC: outside the local morning window.
        const act = ride({ from: HOME, to: WORK, local: '2026-06-17T11:30:00Z', utcOffsetH: 2 });
        classify([act], [HOME, WORK]);
        expect(act.is_commute).toBe(false);
    });

    it('does not mark weekend, midday or non-frequent rides', () => {
        const weekend = ride({ from: HOME, to: WORK, local: '2026-01-17T08:00:00Z' });
        const midday = ride({ from: HOME, to: WORK, local: '2026-01-14T13:00:00Z' });
        const trip = ride({ from: HOME, to: ELSEWHERE, local: '2026-01-14T08:00:00Z' });
        classify([weekend, midday, trip], [HOME, WORK]);
        expect(weekend.is_commute).toBe(false);
        expect(midday.is_commute).toBe(false);
        expect(trip.is_commute).toBe(false);
    });

    it('does not mark home-based circular rides', () => {
        const loop = ride({ from: HOME, to: [52.0905, 5.1005], local: '2026-01-14T07:30:00Z' });
        classify([loop], [HOME, WORK]);
        expect(loop.is_home_based_circular).toBe(true);
        expect(loop.is_commute).toBe(false);
    });

    it('needs start and end at two different frequent points', () => {
        // Starts at home, ends 2.1 km away but still inside the (large) radius
        // of the same frequent point: not a home-work ride.
        const act = ride({ from: HOME, to: [52.09, 5.131], local: '2026-01-14T07:30:00Z' });
        markCommuteActivities([act], [HOME], 3000, 2000, geoDistance);
        expect(act.is_commute).toBe(false);
    });

    it('always honours the commute flag set on Strava', () => {
        const flagged = ride({ from: HOME, to: ELSEWHERE, local: '2026-01-17T13:00:00Z', commute: true });
        classify([flagged], [HOME, WORK]);
        expect(flagged.is_commute).toBe(true);
    });

    it('resets a stale is_commute flag', () => {
        const act = ride({ from: HOME, to: ELSEWHERE, local: '2026-01-14T08:00:00Z' });
        act.is_commute = true;
        classify([act], [HOME, WORK]);
        expect(act.is_commute).toBe(false);
    });
});
