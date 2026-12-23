import type { PlannerPreset } from '../types';
import type { PlannerOptions } from './plannerOptions';
import { PLANNER_SPORTS } from './sports';

/** Labels as the planner shows them (Sfeer-segmenten). */
const VIBE_LABELS: Record<string, string> = {
    standaard: 'Normaal',
    natuur: 'Rustig',
    vlak: 'Vlak',
    klimmen: 'Klimmen',
    vlot: 'Vlot',
};

/**
 * One line that says what a preset holds (F24.5), e.g.
 * "Racefiets · Vlot · 80 km rondrit vanaf thuis · squadrats".
 * Sfeer "Normaal" is left out: that is the default and says nothing.
 */
export function presetSummary(p: Pick<PlannerPreset, 'options' | 'fromHome'>): string {
    const o = p.options;
    const parts: string[] = [];
    const sport = PLANNER_SPORTS.find((s) => s.key === o.mode);
    if (sport) parts.push(sport.label);
    if (o.vibe && o.vibe !== 'standaard') parts.push(VIBE_LABELS[o.vibe] ?? o.vibe);
    let route = '';
    if (o.roundTrip && o.targetKm) route = `${o.targetKm} km rondrit`;
    else if (o.roundTrip) route = 'rondrit';
    else if (o.targetKm) route = `${o.targetKm} km`;
    if (p.fromHome) route = route ? `${route} vanaf thuis` : 'vanaf thuis';
    if (route) parts.push(route);
    const goals: string[] = [];
    if (o.squadrats) goals.push('squadrats');
    if (o.preferNewRoads) goals.push('ongereden wegen');
    if (o.wind) goals.push('meewind');
    if (goals.length) parts.push(goals.join(' + '));
    return parts.join(' · ');
}

/** The planner choices a preset stores, taken from the current options. */
export function presetOptionsFrom(opts: PlannerOptions): PlannerPreset['options'] {
    const { mode, vibe, roundTrip, squadrats, preferNewRoads, targetKm, wind } = opts;
    return { mode, vibe, roundTrip, squadrats, preferNewRoads, targetKm, wind };
}

/** True when every choice the preset holds equals the current planner choice. */
export function presetMatches(p: PlannerPreset, opts: PlannerOptions): boolean {
    const o = p.options;
    const keys = Object.keys(o) as (keyof PlannerPreset['options'])[];
    if (keys.length === 0) return false;
    return keys.every((k) => o[k] === opts[k]);
}
