import { describe, it, expect } from 'vitest';
import {
    DEFAULT_PLANNER_OPTIONS,
    parsePlannerOptions,
    serializePlannerOptions,
    optionsFromSavedRoute,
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

describe('optionsFromSavedRoute (F13.4)', () => {
    const saved = { mode: 'run' as const, roundTrip: true, squadrats: false, targetKm: 12, preferNewRoads: true, vibe: 'natuur' as const };

    it('returns every choice the route was planned with', () => {
        expect(optionsFromSavedRoute(saved)).toEqual(saved);
    });

    it('leaves out what an older saved route lacks', () => {
        const patch = optionsFromSavedRoute({ mode: null, roundTrip: false, squadrats: true, targetKm: 0 });
        expect(patch).toEqual({ roundTrip: false, squadrats: true });
    });

    it('drops unknown values and clamps the target distance', () => {
        const patch = optionsFromSavedRoute({ ...saved, mode: 'swim' as never, vibe: 'snel' as never, targetKm: 500 });
        expect(patch).not.toHaveProperty('mode');
        expect(patch).not.toHaveProperty('vibe');
        expect(patch.targetKm).toBe(200);
    });
});
