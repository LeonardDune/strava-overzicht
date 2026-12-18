import type { PlannerMode } from '../types';

export const MODE_LABELS: Record<PlannerMode, string> = {
    walk: 'Wandelen',
    run: 'Hardlopen',
    hike: 'Wandeltocht',
    cycling: 'Fietsen',
    race: 'Racefiets',
    mtb: 'MTB',
};

const MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];

/**
 * Automatic name for a route saved with one tap (F19.2), e.g.
 * "Racefiets 42 km rondrit · 18 dec". Can be renamed in the list afterwards.
 */
export function autoRouteName(
    r: { mode: PlannerMode | null; distanceKm: number; roundTrip: boolean },
    date: Date = new Date()
): string {
    const sport = r.mode ? MODE_LABELS[r.mode] ?? r.mode : 'Route';
    const km = String(Math.round(r.distanceKm * 10) / 10).replace('.', ',');
    return `${sport} ${km} km${r.roundTrip ? ' rondrit' : ''} · ${date.getDate()} ${MONTHS[date.getMonth()]}`;
}
