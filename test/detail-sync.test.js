import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
let db, strava, detail, budgetMod, tiles, polyline;

const act = (id, withRoute = true) => ({
    id,
    name: `Rit ${id}`,
    type: 'Ride',
    start_date: `2026-01-${String(id).padStart(2, '0')}T08:00:00Z`,
    athlete: { id: 1 },
    map: { summary_polyline: withRoute ? '_p~iF~ps|U_ulLnnqC' : '' },
});

const QUARTER = 15 * 60 * 1000;
function err(status, headers = {}) {
    const e = new Error(`HTTP ${status}`);
    e.response = { status, headers };
    return e;
}

beforeAll(() => {
    db = require('../server/services/db');
    strava = require('../server/services/strava');
    detail = require('../server/services/detailSync');
    budgetMod = require('../server/services/stravaBudget');
    tiles = require('../shared/tiles');
    polyline = require('@mapbox/polyline');
});

let fetched;
beforeEach(async () => {
    db.getDb().exec('DELETE FROM activities; DELETE FROM athlete_state; DELETE FROM imports;');
    fetched = [];
    // Newest first, as the sync writes them; activity 2 has no GPS route.
    await strava.writeActivitiesToCache(1, [act(4), act(3), act(2, false), act(1)]);
});

const freshBudget = () => budgetMod.createBudget({ per15: 100, perDay: 1000 });

describe('stravaBudget', () => {
    it('stops at the 15-minute limit and resets at the next quarter', () => {
        let t = 3 * QUARTER + 1000;
        const b = budgetMod.createBudget({ per15: 2, perDay: 10, now: () => t });
        b.spend();
        b.spend();
        expect(b.canSpend()).toBe(false);
        t = 4 * QUARTER;
        expect(b.canSpend()).toBe(true);
    });

    it('adopts Strava\'s own usage when it is higher', () => {
        const b = budgetMod.createBudget({ per15: 80, perDay: 900, now: () => QUARTER + 5 });
        b.noteHeaders({ 'x-readratelimit-usage': '80,120' });
        expect(b.canSpend()).toBe(false);
        expect(b.state()).toMatchObject({ used15: 80, usedDay: 120 });
    });

    it('waits for the next window after a 429', () => {
        let t = 2 * QUARTER + 60 * 1000;
        const b = budgetMod.createBudget({ now: () => t });
        b.block();
        expect(b.canSpend()).toBe(false);
        t = 3 * QUARTER;
        expect(b.canSpend()).toBe(true);
    });
});

describe('runDetailBatch (F4.1.7)', () => {
    const track = [[52, 5], [52.001, 5.001], [52.002, 5.002]];

    it('fetches newest first, skips activities without a route, and stores the tracks', async () => {
        strava.fetchActivityLatLng = async (_t, id) => {
            fetched.push(id);
            return { latlngs: id === '3' ? [] : track, headers: {} };
        };
        let notified = null;
        const r = await detail.runDetailBatch(1, 'tok', { budget: freshBudget(), onStored: (a) => (notified = a) });
        expect(r).toEqual({ stored: 3 });
        expect(fetched).toEqual(['4', '3', '1']);
        expect(notified).toBe(1);
        expect(strava.detailProgress(1)).toEqual({ total: 3, done: 3 });

        const acts = await strava.readActivitiesWithDetail(1);
        expect(acts.find((a) => a.id === 4).map.polyline).toBe(polyline.encode(track));
        expect(acts.find((a) => a.id === 3).map.polyline).toBeUndefined(); // no track: summary stays in use
        // The cached list itself is untouched.
        expect((await strava.readActivitiesFromCache(1)).find((a) => a.id === 4).map.polyline).toBeUndefined();
    });

    it('keeps the fetched track when the activity list is written again', async () => {
        strava.fetchActivityLatLng = async () => ({ latlngs: track, headers: {} });
        await detail.runDetailBatch(1, 'tok', { budget: freshBudget() });
        await strava.writeActivitiesToCache(1, [act(5), act(4, true), act(3), act(2, false), act(1)]);
        expect(strava.pendingDetailActivities(1)).toEqual(['5']);
    });

    it('stops on a 429 and blocks the budget', async () => {
        const b = freshBudget();
        strava.fetchActivityLatLng = async (_t, id) => {
            fetched.push(id);
            if (id === '3') throw err(429, { 'x-readratelimit-usage': '100,300' });
            return { latlngs: track, headers: {} };
        };
        const r = await detail.runDetailBatch(1, 'tok', { budget: b });
        expect(r).toEqual({ stored: 1, stopped: 'rate-limited' });
        expect(b.canSpend()).toBe(false);
        expect(strava.pendingDetailActivities(1)).toEqual(['3', '1']);
    });

    it('marks a 404 as having no track, and retries later after a server error', async () => {
        strava.fetchActivityLatLng = async (_t, id) => {
            if (id === '4') throw err(404);
            if (id === '3') throw err(503);
            return { latlngs: track, headers: {} };
        };
        const r = await detail.runDetailBatch(1, 'tok', { budget: freshBudget() });
        expect(r).toEqual({ stored: 1, stopped: 'error' });
        expect(strava.pendingDetailActivities(1)).toEqual(['3', '1']);
    });

    it('respects the budget', async () => {
        strava.fetchActivityLatLng = async (_t, id) => {
            fetched.push(id);
            return { latlngs: track, headers: {} };
        };
        const b = budgetMod.createBudget({ per15: 1, perDay: 10 });
        const r = await detail.runDetailBatch(1, 'tok', { budget: b });
        expect(r).toEqual({ stored: 1, stopped: 'budget' });
        expect(fetched).toEqual(['4']);
    });
});

describe('tiles from detailed tracks', () => {
    it('prefers map.polyline over the summary polyline', () => {
        const summary = polyline.encode([[52, 5], [52.2, 5.2]]);
        const full = polyline.encode([[52, 5], [52.1, 5.1], [52.2, 5.2]]);
        const withSummary = tiles.visitedTiles([{ map: { summary_polyline: summary } }], 14, polyline.decode);
        const withFull = tiles.visitedTiles([{ map: { summary_polyline: summary, polyline: full } }], 14, polyline.decode);
        expect(withFull.size).toBeGreaterThan(withSummary.size);
    });
});
