// Activity filters (EPIC 22): type, a month range from the timeline, and a
// text search on the name. Pure functions, unit-tested; the components only
// hold the state.
import type { Activity } from '../types';

export interface ActivityFilter {
    type: string; // 'All' = every type; several types joined with a comma ("Ride,EBikeRide")
    from: string | null; // 'YYYY-MM', inclusive; null = from the first activity
    to: string | null; // 'YYYY-MM', inclusive; null = up to now
    query: string; // text search on the name
}

export const EMPTY_FILTER: ActivityFilter = { type: 'All', from: null, to: null, query: '' };

export function monthKey(date: string | Date): string {
    const d = typeof date === 'string' ? new Date(date) : date;
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** Lower case without accents, so "creme" finds "Crème". */
export function normalizeText(s: string): string {
    return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/** The chosen types; empty = every type. */
export function selectedTypes(type: string): string[] {
    return type === 'All' ? [] : type.split(',').filter(Boolean);
}

/** Inverse of selectedTypes: [] → 'All'. */
export function typeValue(types: string[]): string {
    return types.length ? types.join(',') : 'All';
}

/** The one chosen type, or 'All' when none or several are chosen (stats work per type). */
export function singleType(type: string): string {
    const t = selectedTypes(type);
    return t.length === 1 ? t[0] : 'All';
}

export function filterActivities(activities: Activity[], f: ActivityFilter): Activity[] {
    const words = normalizeText(f.query).split(/\s+/).filter(Boolean);
    const types = new Set(selectedTypes(f.type));
    return activities.filter((a) => {
        if (types.size && !types.has(a.type)) return false;
        if (f.from || f.to) {
            const m = monthKey(a.start_date);
            if (f.from && m < f.from) return false;
            if (f.to && m > f.to) return false;
        }
        if (words.length) {
            const name = normalizeText(a.name ?? '');
            if (!words.every((w) => name.includes(w))) return false;
        }
        return true;
    });
}

export function isFiltered(f: ActivityFilter): boolean {
    return f.type !== 'All' || !!f.from || !!f.to || f.query.trim() !== '';
}

/** The year a range covers exactly (Jan–Dec), for the stats that work per year. */
export function rangeYear(f: Pick<ActivityFilter, 'from' | 'to'>): string | null {
    if (!f.from || !f.to) return null;
    const y = f.from.slice(0, 4);
    return f.from === `${y}-01` && f.to === `${y}-12` ? y : null;
}

export function yearRange(year: string): Pick<ActivityFilter, 'from' | 'to'> {
    return { from: `${year}-01`, to: `${year}-12` };
}

export function addMonths(key: string, n: number): string {
    const [y, m] = key.split('-').map(Number);
    const d = new Date(y, m - 1 + n, 1);
    return monthKey(d);
}

/** Every month from first to last, inclusive. */
export function monthsBetween(first: string, last: string): string[] {
    const out: string[] = [];
    for (let k = first; k <= last && out.length < 1200; k = addMonths(k, 1)) out.push(k);
    return out;
}

export interface MonthBar {
    month: string;
    km: number;
    count: number;
}

/**
 * Distance per month for the timeline histogram, without gaps, from the first
 * activity up to `now`. Uses the type filter and search, not the range, so the
 * bars show where you can drag to.
 */
export function monthlyHistogram(activities: Activity[], now: Date = new Date()): MonthBar[] {
    if (!activities.length) return [];
    const byMonth = new Map<string, MonthBar>();
    let first = monthKey(now);
    for (const a of activities) {
        const m = monthKey(a.start_date);
        if (m < first) first = m;
        const bar = byMonth.get(m) ?? { month: m, km: 0, count: 0 };
        bar.km += (a.distance ?? 0) / 1000;
        bar.count += 1;
        byMonth.set(m, bar);
    }
    return monthsBetween(first, monthKey(now)).map((m) => byMonth.get(m) ?? { month: m, km: 0, count: 0 });
}

const MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];

export function monthShort(key: string): string {
    const [y, m] = key.split('-');
    return `${MONTHS[Number(m) - 1]} ${y}`;
}

/** "jan 2024 – mrt 2025", "2024" for a whole year, "Alles" without a range. */
export function rangeLabel(f: Pick<ActivityFilter, 'from' | 'to'>): string {
    const y = rangeYear(f);
    if (y) return y;
    if (!f.from && !f.to) return 'Alles';
    if (f.from && f.to && f.from === f.to) return monthShort(f.from);
    return `${f.from ? monthShort(f.from) : 'begin'} – ${f.to ? monthShort(f.to) : 'nu'}`;
}
