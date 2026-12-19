import { describe, it, expect } from 'vitest';
import { presetSummary, presetMatches, presetOptionsFrom } from '../client/src/lib/presets';
import { DEFAULT_PLANNER_OPTIONS } from '../client/src/lib/plannerOptions';
import type { PlannerPreset } from '../client/src/types';

const preset = (options: PlannerPreset['options'], fromHome = false): PlannerPreset => ({ id: 'x', name: 'P', options, fromHome });

describe('presetSummary (F24.5)', () => {
    it('says what a preset holds', () => {
        expect(
            presetSummary(preset({ mode: 'race', vibe: 'vlot', roundTrip: true, targetKm: 80, squadrats: true }, true))
        ).toBe('Racefiets · Vlot · 80 km rondrit vanaf thuis · squadrats');
    });

    it('leaves out the default vibe and joins goals', () => {
        expect(
            presetSummary(preset({ mode: 'mtb', vibe: 'standaard', targetKm: 30, squadrats: true, preferNewRoads: true }))
        ).toBe('MTB · 30 km · squadrats + ongereden wegen');
        expect(presetSummary(preset({}, true))).toBe('vanaf thuis');
        expect(presetSummary(preset({}))).toBe('');
    });
});

describe('presetMatches', () => {
    it('matches when every stored choice equals the current one', () => {
        const opts = { ...DEFAULT_PLANNER_OPTIONS, mode: 'race' as const, targetKm: 80 };
        expect(presetMatches(preset(presetOptionsFrom(opts)), opts)).toBe(true);
        expect(presetMatches(preset({ mode: 'race' }), opts)).toBe(true);
        expect(presetMatches(preset({ mode: 'race', targetKm: 60 }), opts)).toBe(false);
        expect(presetMatches(preset({}), opts)).toBe(false);
    });

    it('does not store the session-only max-square goal', () => {
        expect(presetOptionsFrom({ ...DEFAULT_PLANNER_OPTIONS, growSquare: true })).not.toHaveProperty('growSquare');
    });
});
