import { describe, it, expect } from 'vitest';
import {
    DEFAULT_PLANNER_OPTIONS,
    parsePlannerOptions,
    serializePlannerOptions,
} from '../client/src/lib/plannerOptions';

describe('planner options', () => {
    it('falls back to the defaults for missing or broken input', () => {
        expect(parsePlannerOptions(null)).toEqual(DEFAULT_PLANNER_OPTIONS);
        expect(parsePlannerOptions('nonsense')).toEqual(DEFAULT_PLANNER_OPTIONS);
        expect(parsePlannerOptions({ mode: 'swim', vibe: 'snel', roundTrip: 'ja', targetKm: 'veel' })).toEqual(
            DEFAULT_PLANNER_OPTIONS
        );
    });

    it('round-trips the stored choices', () => {
        const opts = { ...DEFAULT_PLANNER_OPTIONS, mode: 'race' as const, vibe: 'vlot' as const, roundTrip: true, targetKm: 85 };
        expect(parsePlannerOptions(JSON.parse(serializePlannerOptions(opts)))).toEqual(opts);
    });

    it('never stores or restores the max-square goal', () => {
        const stored = JSON.parse(serializePlannerOptions({ ...DEFAULT_PLANNER_OPTIONS, growSquare: true }));
        expect(stored).not.toHaveProperty('growSquare');
        expect(parsePlannerOptions({ growSquare: true }).growSquare).toBe(false);
    });

    it('clamps the target distance to the slider range', () => {
        expect(parsePlannerOptions({ targetKm: 1 }).targetKm).toBe(5);
        expect(parsePlannerOptions({ targetKm: 999 }).targetKm).toBe(200);
        expect(parsePlannerOptions({ targetKm: 62.4 }).targetKm).toBe(62);
    });
});
