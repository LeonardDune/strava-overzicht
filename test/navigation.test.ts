import { describe, it, expect } from 'vitest';
import { parseUrlState, buildUrlSearch, modeOf, MODE_VIEWS, DEFAULT_URL_STATE } from '../client/src/lib/navigation';

describe('navigation: modes', () => {
    it('groups the four views into two modes', () => {
        expect(MODE_VIEWS.verkennen).toEqual(['filters', 'list', 'stats']);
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
        const state = { view: 'saved' as const, type: 'Ride', from: '2025-01', to: '2025-12', query: '', routeId: null };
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
        expect(parseUrlState('?jaar=vorig').from).toBeNull();
        expect(parseUrlState('?van=2024-13').from).toBeNull();
    });

    it('writes a month range and a search', () => {
        const state = { ...DEFAULT_URL_STATE, view: 'list' as const, from: '2024-03', to: null, query: ' Ronde  ' };
        const search = buildUrlSearch(state);
        expect(search).toBe('?modus=verkennen&weergave=lijst&van=2024-03&zoek=Ronde');
        expect(parseUrlState(search)).toMatchObject({ view: 'list', from: '2024-03', to: null, query: 'Ronde' });
    });

    it('keeps unrelated parameters', () => {
        const search = buildUrlSearch({ ...DEFAULT_URL_STATE, view: 'stats' }, '?foo=1&weergave=kaart');
        expect(search).toBe('?foo=1&modus=verkennen&weergave=scorebord');
    });
});
