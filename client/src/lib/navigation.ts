// Navigation model (EPIC 20). The panel has two modes instead of four tabs:
//   - Verkennen: looking back — filters and layers ('filters'), scoreboard and stats ('stats').
//   - Plannen: looking ahead — the planner ('planner') and saved routes ('saved').
// Each mode has two views; the mode remembers the view you last used.
// The current view, the filters and an opened saved route live in the URL
// (F20.2), so a link opens the app in the same place. Kept DOM-free so it is
// unit-tested; App does the history calls.

export type Mode = 'verkennen' | 'plannen';
export type View = 'filters' | 'stats' | 'planner' | 'saved';

export const MODE_VIEWS: Record<Mode, View[]> = {
    verkennen: ['filters', 'stats'],
    plannen: ['planner', 'saved'],
};

export const VIEW_LABELS: Record<View, string> = {
    filters: 'Kaart',
    stats: 'Scorebord',
    planner: 'Route',
    saved: 'Bewaard',
};

export function modeOf(view: View): Mode {
    return view === 'planner' || view === 'saved' ? 'plannen' : 'verkennen';
}

// URL values are Dutch, so a shared link reads naturally.
const VIEW_SLUGS: Record<View, string> = {
    filters: 'kaart',
    stats: 'scorebord',
    planner: 'route',
    saved: 'bewaard',
};
const SLUG_VIEWS: Record<string, View> = Object.fromEntries(
    Object.entries(VIEW_SLUGS).map(([v, s]) => [s, v as View])
);

export interface UrlState {
    view: View;
    type: string; // activity type filter, 'All' = no filter
    year: string; // year filter, 'All' = no filter
    routeId: string | null; // saved route to open
}

export const DEFAULT_URL_STATE: UrlState = { view: 'filters', type: 'All', year: 'All', routeId: null };

export function parseUrlState(search: string): UrlState {
    const q = new URLSearchParams(search);
    const routeId = q.get('route') || null;
    const slug = q.get('weergave') ?? '';
    const modeParam = q.get('modus');
    let view: View = SLUG_VIEWS[slug] ?? DEFAULT_URL_STATE.view;
    // Only a mode given: open its first view. A route link always opens the planner.
    if (!SLUG_VIEWS[slug] && (modeParam === 'plannen' || modeParam === 'verkennen')) view = MODE_VIEWS[modeParam][0];
    if (routeId) view = 'planner';
    const year = q.get('jaar');
    return {
        view,
        type: q.get('type') || 'All',
        year: year && /^\d{4}$/.test(year) ? year : 'All',
        routeId,
    };
}

/** The query string for a state ('' for the defaults), keeping unrelated params. */
export function buildUrlSearch(state: UrlState, currentSearch = ''): string {
    const q = new URLSearchParams(currentSearch);
    for (const k of ['modus', 'weergave', 'type', 'jaar', 'route']) q.delete(k);
    if (state.view !== DEFAULT_URL_STATE.view) {
        q.set('modus', modeOf(state.view));
        q.set('weergave', VIEW_SLUGS[state.view]);
    }
    if (state.type !== 'All') q.set('type', state.type);
    if (state.year !== 'All') q.set('jaar', state.year);
    if (state.routeId) q.set('route', state.routeId);
    const s = q.toString();
    return s ? `?${s}` : '';
}
