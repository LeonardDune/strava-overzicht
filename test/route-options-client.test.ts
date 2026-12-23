import { describe, it, expect } from 'vitest';
import { deviationLabel, optionColor, optionTags, planOptions, viewOfOption } from '../client/src/lib/routeOptions';
import type { PlanOption, PlanResponse } from '../client/src/types';

const geom = (n: number) => ({ type: 'LineString' as const, coordinates: [[4.5, 52], [4.5 + n / 100, 52.01]] as [number, number][] });
function opt(n: number, s: Partial<PlanOption['stats']>): PlanOption {
    return { geometry: geom(n), distanceMeters: 40000 + n, newTiles: [], direction: 'noord', stats: { distanceKm: 40, newTileCount: 0, detours: 0, ...s } };
}
const base: PlanResponse = {
    route: { geometry: geom(0), distanceMeters: 40000 },
    newTiles: ['1,1'],
    stats: { distanceKm: 40, newTileCount: 1, waypointCount: 1, insertedCount: 8 },
    warnings: [],
};

describe('routeOptions (client)', () => {
    it('planOptions falls back to the single route of an older server', () => {
        expect(planOptions(null)).toEqual([]);
        const one = planOptions(base);
        expect(one).toHaveLength(1);
        expect(one[0].geometry).toBe(base.route!.geometry);
        expect(one[0].stats.newTileCount).toBe(1);
    });

    it('viewOfOption swaps in the chosen option', () => {
        const plan = { ...base, options: [opt(0, { newTileCount: 1 }), opt(1, { distanceKm: 41.2, newTileCount: 7 })] };
        expect(viewOfOption(plan, 0)).toBe(plan);
        const v = viewOfOption(plan, 1)!;
        expect(v.route!.geometry).toBe(plan.options[1].geometry);
        expect(v.stats.distanceKm).toBe(41.2);
        expect(v.stats.newTileCount).toBe(7);
        expect(v.stats.insertedCount).toBe(8);
        expect(viewOfOption(plan, 5)).toBe(plan);
    });

    it('optionTags marks the planner pick and the clear winner per preference', () => {
        const tags = optionTags([
            opt(0, { newTileCount: 3, unriddenPct: 40, ascentM: 50, detours: 1 }),
            opt(1, { newTileCount: 9, unriddenPct: 41, ascentM: 45, detours: 3 }),
            opt(2, { newTileCount: 2, unriddenPct: 60, ascentM: 20, detours: 2 }),
        ]);
        expect(tags[0]).toEqual(['Aanbevolen', 'Minste uitstulpingen']);
        expect(tags[1]).toEqual(['Meeste squadrats']);
        expect(tags[2]).toEqual(['Meest ongereden', 'Vlakst']);
        // Ties and tiny leads get no tag.
        const tie = optionTags([opt(0, { detours: 1, ascentM: 30 }), opt(1, { detours: 1, ascentM: 25 })]);
        expect(tie).toEqual([['Aanbevolen'], []]);
    });

    it('labels and colours', () => {
        expect(deviationLabel(undefined)).toBeNull();
        expect(deviationLabel(0.3)).toBe('op streef');
        expect(deviationLabel(4.6)).toBe('+5%');
        expect(deviationLabel(-2.2)).toBe('−2%');
        expect(optionColor(0)).toBe('#ff2d95');
        expect(optionColor(3)).toBe(optionColor(0));
    });
});
