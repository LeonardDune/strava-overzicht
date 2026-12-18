import type { SyncProgress } from '../api/client';

/**
 * Percentage for the first-sync bar (F23.3), or null when the total is not
 * known (the bar then just moves). Strava's totals leave some sports out, so
 * the estimate can be low: the bar stops at 95% until the sync is done.
 */
export function syncPercent(p: SyncProgress | undefined): number | null {
    if (!p || !p.active || !p.expected) return null;
    return Math.max(2, Math.min(95, Math.round((p.fetched / p.expected) * 100)));
}

/** "312 van ongeveer 1.450 activiteiten opgehaald". */
export function syncText(p: SyncProgress | undefined): string {
    if (!p || !p.active || p.fetched === 0) return 'Verbinden met Strava…';
    const n = p.fetched.toLocaleString('nl-NL');
    if (p.expected && p.expected > p.fetched) {
        return `${n} van ongeveer ${p.expected.toLocaleString('nl-NL')} activiteiten opgehaald`;
    }
    return `${n} activiteiten opgehaald`;
}
