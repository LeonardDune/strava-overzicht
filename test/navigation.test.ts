import { describe, it, expect } from 'vitest';
import { parseUrlState, buildUrlSearch, modeOf, MODE_VIEWS, DEFAULT_URL_STATE } from '../client/src/lib/navigation';

describe('navigation: modes', () => {
    it('groups the four views into two modes', () => {
        expect(MODE_VIEWS.verkennen).toEqual(['filters', 'stats']);
        expect(MODE_VIEWS.plannen).toEqual(['planner', 'saved']);
        expect(modeOf('stats')).toBe('verkennen');
        expect(modeOf('saved')).toBe('plannen');
    });
});

describe('navigation: URL state', () => {
    it('defaults to the map view without filters', () => {
        expect(parseUrlState('')).toEqual(DEFAULT_URL_STATE);
        expect(buildUrlSearch(DEFAULT_URL_STATE)).toBe('');
    });

    it('round-trips view, filters and route', () => {
        const state = { view: 'saved' as const, type: 'Ride', year: '2025', routeId: null };
        const search = buildUrlSearch(state);
        expect(search).toBe('?modus=plannen&weergave=bewaard&type=Ride&jaar=2025');
        expect(parseUrlState(search)).toEqual(state);
    });

    it('opens the planner for a route link', () => {
        const s = parseUrlState('?route=abc&weergave=scorebord');
        expect(s.view).toBe('planner');
        expect(s.routeId).toBe('abc');
    });

    it('opens the first view of a mode given on its own', () => {
        expect(parseUrlState('?modus=plannen').view).toBe('planner');
    });

    it('ignores unknown values', () => {
        expect(parseUrlState('?weergave=onzin&jaar=vorig').view).toBe('filters');
        expect(parseUrlState('?jaar=vorig').year).toBe('All');
    });

    it('keeps unrelated parameters', () => {
        const search = buildUrlSearch({ ...DEFAULT_URL_STATE, view: 'stats' }, '?foo=1&weergave=kaart');
        expect(search).toBe('?foo=1&modus=verkennen&weergave=scorebord');
    });
});
