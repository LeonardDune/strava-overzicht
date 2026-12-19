import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { createRequire } from 'module';

// Strava is stubbed by replacing functions on the module objects the webhook
// service calls through (same approach as activity-sync.test.js).
const require = createRequire(import.meta.url);
let strava;
let session;
let tokens;
let webhook;
let db;
let remote; // activities "at Strava", by id
let fetches;

const ATHLETE = 1;
const act = (id, date, extra = {}) => ({
    id,
    name: `Rit ${id}`,
    type: 'Ride',
    start_date: date,
    athlete: { id: ATHLETE },
    map: { summary_polyline: `p${id}` },
    ...extra,
});
const notFound = () => Object.assign(new Error('404'), { response: { status: 404, headers: {} } });
const ev = (aspect, objectId, extra = {}) => ({
    object_type: 'activity',
    aspect_type: aspect,
    object_id: objectId,
    owner_id: ATHLETE,
    subscription_id: 7,
    event_time: 1,
    ...extra,
});
const ids = async () => (await strava.readActivitiesFromCache(ATHLETE)).map((a) => a.id);

beforeAll(() => {
    db = require('../server/services/db');
    strava = require('../server/services/strava');
    session = require('../server/services/session');
    tokens = require('../server/services/athleteTokens');
    webhook = require('../server/services/webhook');
    strava.fetchActivity = async (token, id) => {
        fetches.push({ token, id: String(id) });
        const a = remote.get(String(id));
        if (!a) throw notFound();
        return { activity: a, headers: {} };
    };
    tokens.tokenForAthlete = async (id) => (String(id) === String(ATHLETE) ? 'tok' : null);
});

beforeEach(async () => {
    webhook.setSubscriptionId(null);
    fetches = [];
    remote = new Map();
    db.getDb().prepare('DELETE FROM activities').run();
    db.getDb().prepare('DELETE FROM athlete_state').run();
    await strava.writeActivitiesToCache(ATHLETE, [act(2, '2026-12-10T08:00:00Z'), act(1, '2026-12-01T08:00:00Z')]);
});

describe('verification (GET)', () => {
    it('echoes the challenge only with the right verify token', () => {
        const ok = { 'hub.mode': 'subscribe', 'hub.verify_token': 'geheim', 'hub.challenge': 'abc' };
        expect(webhook.challengeFor(ok, 'geheim')).toBe('abc');
        expect(webhook.challengeFor({ ...ok, 'hub.verify_token': 'fout' }, 'geheim')).toBeNull();
        expect(webhook.challengeFor({ ...ok, 'hub.mode': 'x' }, 'geheim')).toBeNull();
        expect(webhook.challengeFor({}, 'geheim')).toBeNull();
    });

    it('derives a stable verify token from the client secret', () => {
        const before = process.env.STRAVA_CLIENT_SECRET;
        process.env.STRAVA_CLIENT_SECRET = 's3cret';
        const t = webhook.verifyToken();
        expect(t).toHaveLength(32);
        expect(webhook.verifyToken()).toBe(t);
        expect(t).not.toContain('s3cret');
        process.env.STRAVA_CLIENT_SECRET = before;
    });

    it('builds the callback URL from REDIRECT_URI, only for https', () => {
        expect(webhook.callbackUrl({ REDIRECT_URI: 'https://ritten.example.nl/redirect' })).toBe('https://ritten.example.nl/webhooks/strava');
        expect(webhook.callbackUrl({ REDIRECT_URI: 'http://localhost:3000/redirect' })).toBeNull();
        expect(webhook.callbackUrl({})).toBeNull();
        expect(webhook.callbackUrl({ STRAVA_WEBHOOK_CALLBACK_URL: 'https://x.nl/hook' })).toBe('https://x.nl/hook');
    });
});

describe('activity events', () => {
    it('adds a new ride in date order and reports the change', async () => {
        remote.set('3', act(3, '2026-12-15T08:00:00Z'));
        const seen = [];
        const r = await webhook.handleEvent(ev('create', 3), { onChange: (id, info) => seen.push([id, info.aspect]) });
        expect(r).toEqual({ created: '3' });
        expect(await ids()).toEqual([3, 2, 1]);
        expect(seen).toEqual([[ATHLETE, 'created']]);
        expect(webhook.lastChange(ATHLETE)).toMatchObject({ activityId: '3', aspect: 'created' });
        expect(webhook.lastChange(ATHLETE).version).toBeGreaterThan(0);
    });

    it('places a late upload with an older date in the right spot', async () => {
        remote.set('9', act(9, '2026-12-05T08:00:00Z'));
        await webhook.handleEvent(ev('create', 9));
        expect(await ids()).toEqual([2, 9, 1]);
    });

    it('updates a ride and refetches its track only when the route changed', async () => {
        strava.storeActivityDetail(ATHLETE, 2, 'ok', 'track');
        remote.set('2', act(2, '2026-12-10T08:00:00Z', { name: 'Nieuwe naam' }));
        expect(await webhook.handleEvent(ev('update', 2, { updates: { title: 'Nieuwe naam' } }))).toEqual({ updated: '2' });
        const cached = await strava.readActivitiesFromCache(ATHLETE);
        expect(cached.find((a) => a.id === 2).name).toBe('Nieuwe naam');
        expect(strava.pendingDetailActivities(ATHLETE)).not.toContain('2');

        remote.set('2', act(2, '2026-12-10T08:00:00Z', { map: { summary_polyline: 'ingekort' } }));
        await webhook.handleEvent(ev('update', 2));
        expect(strava.pendingDetailActivities(ATHLETE)).toContain('2');
    });

    it('deletes a ride only when Strava confirms it is gone', async () => {
        remote.set('2', act(2, '2026-12-10T08:00:00Z'));
        // A forged delete: Strava still has the ride, so it stays.
        expect(await webhook.handleEvent(ev('delete', 2))).not.toHaveProperty('deleted');
        expect(await ids()).toEqual([2, 1]);

        remote.delete('2');
        expect(await webhook.handleEvent(ev('delete', 2))).toEqual({ deleted: '2' });
        expect(await ids()).toEqual([1]);
    });

    it("ignores an activity that is not the owner's", async () => {
        remote.set('5', { ...act(5, '2026-12-15T08:00:00Z'), athlete: { id: 99 } });
        expect(await webhook.handleEvent(ev('create', 5))).toEqual({ ignored: 'owner' });
        expect(await ids()).toEqual([2, 1]);
    });

    it('ignores events for an athlete without a session or a first sync', async () => {
        expect(await webhook.handleEvent(ev('create', 3, { owner_id: 42 }))).toEqual({ ignored: 'no cache' });
        expect(fetches).toEqual([]);
    });

    it('ignores events of another subscription and bad input', async () => {
        webhook.setSubscriptionId(8);
        expect(await webhook.handleEvent(ev('create', 3))).toEqual({ ignored: 'subscription' });
        webhook.setSubscriptionId(null);
        expect(await webhook.handleEvent(ev('create', '3; drop'))).toEqual({ ignored: 'ids' });
        expect(await webhook.handleEvent(null)).toEqual({ ignored: 'no event' });
        expect(fetches).toEqual([]);
    });

    it('handles events of one athlete one at a time', async () => {
        remote.set('3', act(3, '2026-12-15T08:00:00Z'));
        remote.set('4', act(4, '2026-12-16T08:00:00Z'));
        await Promise.all([webhook.handleEvent(ev('create', 3)), webhook.handleEvent(ev('create', 4))]);
        expect(await ids()).toEqual([4, 3, 2, 1]);
    });
});

describe('deauthorization', () => {
    it("drops the athlete's sessions when they revoke access", async () => {
        const mine = session.createSession({ access_token: 'a', refresh_token: 'r', expires_at: 2e9, athlete_id: 55 });
        const other = session.createSession({ access_token: 'b', refresh_token: 'r', expires_at: 2e9, athlete_id: 56 });
        const r = await webhook.handleEvent({
            object_type: 'athlete',
            aspect_type: 'update',
            object_id: 55,
            owner_id: 55,
            updates: { authorized: 'false' },
        });
        expect(r).toEqual({ deauthorized: true, sessions: 1 });
        expect(session.getSession(mine)).toBeUndefined();
        expect(session.getSession(other)).toBeDefined();
    });
});

describe('subscription', () => {
    const URL_ = 'https://ritten.example.nl/webhooks/strava';
    beforeEach(() => {
        process.env.STRAVA_CLIENT_ID = '1';
        process.env.STRAVA_CLIENT_SECRET = 's';
    });

    it('creates one when the app has none', async () => {
        const created = [];
        strava.listPushSubscriptions = async () => [];
        strava.createPushSubscription = async (url, token) => {
            created.push([url, token]);
            return { id: 77 };
        };
        expect(await webhook.ensureSubscription(URL_)).toEqual({ id: '77', status: 'created' });
        expect(created).toEqual([[URL_, webhook.verifyToken()]]);
    });

    it('keeps an existing one for this URL and leaves one for another URL alone', async () => {
        let created = 0;
        strava.createPushSubscription = async () => {
            created++;
            return { id: 1 };
        };
        strava.listPushSubscriptions = async () => [{ id: 5, callback_url: URL_ }];
        expect(await webhook.ensureSubscription(URL_)).toEqual({ id: '5', status: 'exists' });
        strava.listPushSubscriptions = async () => [{ id: 6, callback_url: 'https://elders.nl/hook' }];
        expect(await webhook.ensureSubscription(URL_)).toEqual({ status: 'other url' });
        expect(created).toBe(0);
    });

    it('does nothing without a public URL', async () => {
        expect(await webhook.ensureSubscription(null)).toEqual({ status: 'no public url' });
    });
});

describe('ride summary (card after the ride)', () => {
    it('counts what a new ride added', async () => {
        const { rideSummary } = require('../server/services/rideSummary');
        const polyline = require('@mapbox/polyline');
        // Two rides in Utrecht; the new one goes somewhere else.
        const old = act(1, '2026-12-01T08:00:00Z', { map: { summary_polyline: polyline.encode([[52.09, 5.12], [52.1, 5.13]]) } });
        const fresh = act(3, '2026-12-15T08:00:00Z', { distance: 42000, map: { summary_polyline: polyline.encode([[52.2, 5.3], [52.25, 5.4]]) } });
        await strava.writeActivitiesToCache(ATHLETE, [fresh, old]);
        const s = await rideSummary(ATHLETE, 3);
        expect(s).toMatchObject({ activityId: '3', name: 'Rit 3', distance: 42000 });
        expect(s.after.squadrats).toBeGreaterThan(s.before.squadrats);
        expect(s.after.squadratinhos).toBeGreaterThan(s.before.squadratinhos);
        expect(await rideSummary(ATHLETE, 404)).toBeNull();
    });

    it('keeps the last summary on later changes and bumps the version', async () => {
        webhook.recordSummary(ATHLETE, { activityId: '3' });
        const v = webhook.lastChange(ATHLETE).version;
        remote.set('2', act(2, '2026-12-10T08:00:00Z', { name: 'x' }));
        await webhook.handleEvent(ev('update', 2));
        const now = webhook.lastChange(ATHLETE);
        expect(now.version).toBeGreaterThan(v);
        expect(now.summary).toEqual({ activityId: '3' });
    });
});
