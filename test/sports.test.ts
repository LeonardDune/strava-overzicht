import { describe, it, expect } from 'vitest';
import { stravaSport, PLANNER_SPORTS } from '../client/src/lib/sports';
import { filterActivities, selectedTypes, typeValue, singleType, EMPTY_FILTER } from '../client/src/lib/filters';
import type { Activity } from '../client/src/types';

const act = (id: number, type: string) => ({ id, name: 'x', type, start_date: '2025-01-01T10:00:00Z', distance: 1000 }) as Activity;

describe('sport catalogue', () => {
    it('gives Dutch names, with the Strava type as fallback', () => {
        expect(stravaSport('Ride').label).toBe('Fietsen');
        expect(stravaSport('Hike').label).toBe('Wandeltocht');
        expect(stravaSport('Snowboard').label).toBe('Snowboard');
    });

    it('uses the same name and icon for the same sport in Verkennen and the planner', () => {
        const plannerRide = PLANNER_SPORTS.find((s) => s.key === 'cycling')!;
        expect(plannerRide.label).toBe(stravaSport('Ride').label);
        expect(plannerRide.icon).toBe(stravaSport('Ride').icon);
        const plannerHike = PLANNER_SPORTS.find((s) => s.key === 'hike')!;
        expect(plannerHike.icon).toBe(stravaSport('Hike').icon);
    });
});

describe('several sports in the filter', () => {
    const list = [act(1, 'Ride'), act(2, 'EBikeRide'), act(3, 'Run')];

    it('round-trips the type value', () => {
        expect(selectedTypes('All')).toEqual([]);
        expect(selectedTypes('Ride,EBikeRide')).toEqual(['Ride', 'EBikeRide']);
        expect(typeValue([])).toBe('All');
        expect(typeValue(['Ride', 'Run'])).toBe('Ride,Run');
    });

    it('keeps every chosen type', () => {
        expect(filterActivities(list, { ...EMPTY_FILTER, type: 'Ride,EBikeRide' }).map((a) => a.id)).toEqual([1, 2]);
        expect(filterActivities(list, { ...EMPTY_FILTER, type: 'Run' }).map((a) => a.id)).toEqual([3]);
    });

    it('hands the stats one type only when exactly one is chosen', () => {
        expect(singleType('Ride')).toBe('Ride');
        expect(singleType('Ride,Run')).toBe('All');
        expect(singleType('All')).toBe('All');
    });
});
