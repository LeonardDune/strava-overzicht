// Navigation model (EPIC 20). The panel has two modes instead of four tabs:
//   - Verkennen: looking back — filters and layers ('filters'), the activity list
//     ('list', EPIC 22), scoreboard and stats ('stats').
//   - Plannen: looking ahead — the planner ('planner') and saved routes ('saved').
// Each mode has its views as sub-tabs; the mode remembers the view you last used.
// The current view, the filters and an opened saved route live in the URL
// (F20.2), so a link opens the app in the same place. Kept DOM-free so it is
// unit-tested; App does the history calls.

export type Mode = 'verkennen' | 'plannen';
export type View = 'filters' | 'list' | 'stats' | 'planner' | 'saved';

export const MODE_VIEWS: Record<Mode, View[]> = {
    verkennen: ['filters', 'list', 'stats'],
    plannen: ['planner', 'saved'],
};

export const VIEW_LABELS: Record<View, string> = {
    filters: 'Kaart',
    list: 'Lijst',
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
    list: 'lijst',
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
    from: string | null; // month range 'YYYY-MM', inclusive
    to: string | null;
    query: string; // text search on the activity name
    routeId: string | null; // saved route to open
}

export const DEFAULT_URL_STATE: UrlState = { view: 'filters', type: 'All', from: null, to: null, query: '', routeId: null };

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export function parseUrlState(search: string): UrlState {
    const q = new URLSearchParams(search);
    const routeId = q.get('route') || null;
    const slug = q.get('weergave') ?? '';
    const modeParam = q.get('modus');
    let view: View = SLUG_VIEWS[slug] ?? DEFAULT_URL_STATE.view;
    // Only a mode given: open its first view. A route link always opens the planner.
    if (!SLUG_VIEWS[slug] && (modeParam === 'plannen' || modeParam === 'verkennen')) view = MODE_VIEWS[modeParam][0];
    if (routeId) view = 'planner';
    // A whole year is written as jaar=YYYY; any other range as van/tot.
    const year = q.get('jaar');
    let from = q.get('van');
    let to = q.get('tot');
    if (year && /^\d{4}$/.test(year)) {
        from = `${year}-01`;
        to = `${year}-12`;
    }
    return {
        view,
        type: q.get('type') || 'All',
        from: from && MONTH_RE.test(from) ? from : null,
        to: to && MONTH_RE.test(to) ? to : null,
        query: q.get('zoek') ?? '',
        routeId,
    };
}

/** The query string for a state ('' for the defaults), keeping unrelated params. */
export function buildUrlSearch(state: UrlState, currentSearch = ''): string {
    const q = new URLSearchParams(currentSearch);
    for (const k of ['modus', 'weergave', 'type', 'jaar', 'van', 'tot', 'zoek', 'route']) q.delete(k);
    if (state.view !== DEFAULT_URL_STATE.view) {
        q.set('modus', modeOf(state.view));
        q.set('weergave', VIEW_SLUGS[state.view]);
    }
    if (state.type !== 'All') q.set('type', state.type);
    const y = state.from && state.to && state.from === `${state.from.slice(0, 4)}-01` && state.to === `${state.from.slice(0, 4)}-12`;
    if (y) q.set('jaar', state.from!.slice(0, 4));
    else {
        if (state.from) q.set('van', state.from);
        if (state.to) q.set('tot', state.to);
    }
    if (state.query.trim()) q.set('zoek', state.query.trim());
    if (state.routeId) q.set('route', state.routeId);
    const s = q.toString();
    return s ? `?${s}` : '';
}
