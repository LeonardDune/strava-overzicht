import type { DetailProgress } from '../types';

/**
 * Text for the accurate-tiles progress (F4.1.7). The short label only shows
 * while tracks are still being fetched; the title always says where it stands.
 */
export function detailProgressLabel(p: DetailProgress | undefined): string | null {
    if (!p || p.total === 0 || p.done >= p.total) return null;
    return `tegels ${Math.floor((p.done / p.total) * 100)}%`;
}

export function detailProgressTitle(p: DetailProgress | undefined): string | null {
    if (!p || p.total === 0) return null;
    if (p.done >= p.total) return `Nauwkeurige tegels: alle ${p.total} activiteiten`;
    return `Nauwkeurige tegels: ${p.done} van ${p.total} activiteiten (wordt geleidelijk aangevuld)`;
}

/** Poll every 2 minutes while tracks are still coming in; stop once complete. */
export function detailRefetchInterval(p: DetailProgress | undefined): number | false {
    return p && p.total > 0 && p.done < p.total ? 2 * 60 * 1000 : false;
}
