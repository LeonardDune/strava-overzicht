import type { PlanOption, PlanResponse } from '../types';

/**
 * Route options (F27.6): colours, the option list of a plan result and short
 * tags that say what each option does best. Pure, so it is unit-tested.
 */

/** One colour per option; the first is the planner's own route colour. */
export const OPTION_COLORS = ['#ff2d95', '#2563eb', '#7c3aed'] as const;

export function optionColor(i: number): string {
    return OPTION_COLORS[i % OPTION_COLORS.length];
}

/** The options of a plan; an older server without `options` gives its one route. */
export function planOptions(plan: PlanResponse | null | undefined): PlanOption[] {
    if (!plan?.route) return [];
    if (plan.options?.length) return plan.options;
    return [
        {
            geometry: plan.route.geometry,
            distanceMeters: plan.route.distanceMeters,
            newTiles: plan.newTiles,
            direction: null,
            stats: { distanceKm: plan.stats.distanceKm, newTileCount: plan.stats.newTileCount, detours: 0 },
        },
    ];
}

/**
 * The plan as if option `i` were the planned route, so saving, GPX and the
 * elevation profile work on the chosen option unchanged.
 */
export function viewOfOption(plan: PlanResponse | null | undefined, i: number): PlanResponse | null {
    if (!plan?.route) return plan ?? null;
    const opts = planOptions(plan);
    const o = opts[i];
    if (!o || i === 0) return plan;
    return {
        ...plan,
        route: { geometry: o.geometry, distanceMeters: o.distanceMeters },
        newTiles: o.newTiles,
        stats: { ...plan.stats, distanceKm: o.stats.distanceKm, newTileCount: o.stats.newTileCount },
    };
}

/** Index of the single best option by `score` (higher = better), or -1 on a tie or no data. */
function uniqueBest(opts: PlanOption[], score: (o: PlanOption) => number | undefined, minLead = 0): number {
    let best = -1;
    let bestV = -Infinity;
    let second = -Infinity;
    opts.forEach((o, i) => {
        const v = score(o);
        if (v == null || !Number.isFinite(v)) return;
        if (v > bestV) {
            second = bestV;
            bestV = v;
            best = i;
        } else if (v > second) {
            second = v;
        }
    });
    if (best < 0 || bestV - second <= minLead) return -1;
    return best;
}

/**
 * Short tags per option: "Aanbevolen" for the planner's pick, and for every
 * preference the option that clearly scores best on it.
 */
export function optionTags(opts: PlanOption[]): string[][] {
    const tags = opts.map((_, i) => (i === 0 ? ['Aanbevolen'] : []));
    if (opts.length < 2) return tags;
    const add = (i: number, t: string) => i >= 0 && tags[i].push(t);
    add(uniqueBest(opts, (o) => o.stats.newTileCount || undefined), 'Meeste squadrats');
    add(uniqueBest(opts, (o) => o.stats.unriddenPct, 2), 'Meest ongereden');
    add(uniqueBest(opts, (o) => (o.stats.ascentM == null ? undefined : -o.stats.ascentM), 10), 'Vlakst');
    add(uniqueBest(opts, (o) => -o.stats.detours), 'Minste uitstulpingen');
    add(uniqueBest(opts, (o) => (o.stats.wind ? -o.stats.wind.headKm : undefined), 1), 'Minste tegenwind');
    return tags;
}

/** "+3%", "−2%" or "op streef" for a distance deviation. */
export function deviationLabel(pct: number | undefined): string | null {
    if (pct == null) return null;
    const r = Math.round(pct);
    if (r === 0) return 'op streef';
    return `${r > 0 ? '+' : '−'}${Math.abs(r)}%`;
}
