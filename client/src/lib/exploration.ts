import type { ExplorationResponse } from '../types';

const MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const MONTHS_LONG = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];

/** "2026-12" -> "dec" (with "'26" when `withYear`). */
export function monthLabel(month: string, withYear = false): string {
    const [y, m] = month.split('-').map(Number);
    return withYear ? `${MONTHS[m - 1]} '${String(y).slice(2)}` : MONTHS[m - 1];
}

export function monthLong(month: string): string {
    const m = Number(month.split('-')[1]);
    return MONTHS_LONG[m - 1] ?? month;
}

/**
 * Share of squadrat visits that were new ground, over the given months:
 * "ontdekking tegenover herhaling". Null when nothing was ridden.
 */
export function discoveryShare(months: ExplorationResponse['months']): number | null {
    let fresh = 0;
    let total = 0;
    for (const m of months) {
        fresh += m.newTiles;
        total += m.newTiles + m.repeatTiles;
    }
    return total > 0 ? Math.round((fresh / total) * 100) : null;
}

export interface CalendarCell {
    date: string;
    newTiles: number;
    /** 0 = nothing new, 1..4 = intensity bucket. */
    level: 0 | 1 | 2 | 3 | 4;
}

function isoDate(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Calendar heatmap of new squadrats per day: `weeks` columns of 7 days
 * (Monday on top), ending with the week of `today`. Days after today are left out.
 */
export function calendarWeeks(days: ExplorationResponse['days'], today: Date, weeks = 53): (CalendarCell | null)[][] {
    const counts = new Map(days.map((d) => [d.date, d.newTiles]));
    const max = Math.max(1, ...days.map((d) => d.newTiles));
    const level = (n: number): CalendarCell['level'] => {
        if (n <= 0) return 0;
        const q = n / max;
        return q > 0.75 ? 4 : q > 0.5 ? 3 : q > 0.25 ? 2 : 1;
    };
    const end = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const weekday = (end.getDay() + 6) % 7; // Monday = 0
    const start = new Date(end.getFullYear(), end.getMonth(), end.getDate() - weekday - (weeks - 1) * 7);
    const out: (CalendarCell | null)[][] = [];
    for (let w = 0; w < weeks; w++) {
        const col: (CalendarCell | null)[] = [];
        for (let d = 0; d < 7; d++) {
            const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7 + d);
            if (day > end) {
                col.push(null);
                continue;
            }
            const date = isoDate(day);
            const n = counts.get(date) ?? 0;
            col.push({ date, newTiles: n, level: level(n) });
        }
        out.push(col);
    }
    return out;
}
