import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { createRequire } from 'module';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

// The strava service reads DATA_DIR at import, so point it at a throwaway dir
// first. Strava itself is stubbed by replacing fetchAllStravaActivities on the
// module object that activitySync calls through.
const require = createRequire(import.meta.url);
let dataDir;
let strava;
let sync;
let db;
let calls;
let remote; // what "Strava" currently holds, per athlete

const DAY = 24 * 60 * 60 * 1000;
const act = (id, date, extra = {}) => ({
    id,
    name: `Rit ${id}`,
    type: 'Ride',
    distance: 1000 * id,
    start_date: date,
    athlete: { id: 1 },
    map: { summary_polyline: `p${id}` },
    ...extra,
});

beforeAll(() => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'activity-sync-'));
    process.env.DATA_DIR = dataDir;
    db = require('../server/services/db');
    strava = require('../server/services/strava');
    sync = require('../server/services/activitySync');
    strava.fetchAllStravaActivities = async (token, after, onPage) => {
        calls.push({ token, after });
        const list = remote[token] || [];
        const out = after ? list.filter((a) => new Date(a.start_date).getTime() / 1000 > after) : list;
        if (onPage) onPage(out.length);
        return out;
    };
    strava.fetchActivityCountEstimate = async () => estimate;
});

let estimate = null;

beforeEach(() => {
    calls = [];
    remote = {};
    fs.rmSync(path.join(dataDir, 'athletes'), { recursive: true, force: true });
    fs.rmSync(path.join(dataDir, 'strava_activities.json'), { force: true });
    db.getDb().exec('DELETE FROM activities; DELETE FROM athlete_state; DELETE FROM imports;');
});

describe('per-athlete activity cache', () => {
    it('keeps each athlete in their own cache', async () => {
        await strava.writeActivitiesToCache(1, [act(1, '2026-01-01T08:00:00Z')]);
        await strava.writeActivitiesToCache(2, [act(2, '2026-01-02T08:00:00Z', { athlete: { id: 2 } })]);
        expect((await strava.readActivitiesFromCache(1)).map((a) => a.id)).toEqual([1]);
        expect((await strava.readActivitiesFromCache(2)).map((a) => a.id)).toEqual([2]);
        expect(await strava.readActivitiesFromCache(3)).toEqual([]);
    });

    it('migrates only the athlete\'s own activities from the old shared cache', async () => {
        const legacy = [
            act(1, '2026-01-01T08:00:00Z', { athlete: { id: 1 } }),
            act(2, '2026-01-02T08:00:00Z', { athlete: { id: 2 } }),
            act(3, '2026-01-03T08:00:00Z', { athlete: { id: 1 } }),
        ];
        fs.writeFileSync(path.join(dataDir, 'strava_activities.json'), JSON.stringify(legacy));
        expect((await strava.readActivitiesFromCache(1)).map((a) => a.id)).toEqual([1, 3]);
        expect((await strava.readActivitiesFromCache(2)).map((a) => a.id)).toEqual([2]);
        // Migrated into the athlete's own cache; the shared file is left untouched and no longer read.
        expect(fs.existsSync(path.join(dataDir, 'strava_activities.json'))).toBe(true);
        fs.writeFileSync(path.join(dataDir, 'strava_activities.json'), '[]');
        expect((await strava.readActivitiesFromCache(1)).map((a) => a.id)).toEqual([1, 3]);
    });

    it('survives parallel migrations of the same athlete', async () => {
        const legacy = Array.from({ length: 50 }, (_, i) => act(i + 1, `2026-01-01T08:${String(i).padStart(2, '0')}:00Z`));
        fs.writeFileSync(path.join(dataDir, 'strava_activities.json'), JSON.stringify(legacy));
        // Like /activities, tiles z14, tiles z17 and max square on a planner open.
        const results = await Promise.all([1, 2, 3, 4, 5, 6].map(() => strava.readActivitiesFromCache(1)));
        for (const r of results) expect(r).toHaveLength(50);
        expect(await strava.readActivitiesFromCache(1)).toHaveLength(50);
        expect(fs.existsSync(path.join(dataDir, 'athletes'))).toBe(false); // no files written any more
    });

    it('rejects an athlete id that is not a plain number', () => {
        expect(() => strava.athleteDir('../etc')).toThrow();
        expect(() => strava.athleteDir(undefined)).toThrow();
        expect(strava.athleteDir(42)).toBe(path.join(dataDir, 'athletes', '42'));
    });
});

describe('syncActivities', () => {
    const t0 = Date.parse('2026-06-01T12:00:00Z');

    it('does a full sync on an empty cache and records it', async () => {
        remote.tok = [act(1, '2026-05-01T08:00:00Z'), act(2, '2026-05-02T08:00:00Z')];
        const r = await sync.syncActivities('tok', 1, { now: t0 });
        expect(r).toMatchObject({ full: true, changed: true });
        expect(r.activities.map((a) => a.id)).toEqual([2, 1]); // newest first
        expect(calls).toEqual([{ token: 'tok', after: undefined }]);
        expect(await strava.readSyncMeta(1)).toEqual({ lastFullSync: t0 });
    });

    it('writes an own (empty) cache for an athlete without activities', async () => {
        fs.writeFileSync(path.join(dataDir, 'strava_activities.json'), JSON.stringify([act(9, '2026-01-01T08:00:00Z', { athlete: { id: 2 } })]));
        const r = await sync.syncActivities('tok', 1, { now: t0 });
        expect(r).toMatchObject({ full: true, changed: false, activities: [] });
        // The shared cache is no longer consulted for this athlete.
        fs.writeFileSync(path.join(dataDir, 'strava_activities.json'), JSON.stringify([act(9, '2026-01-01T08:00:00Z')]));
        expect(await strava.readActivitiesFromCache(1)).toEqual([]);
    });

    it('fetches incrementally within a day and merges new activities', async () => {
        remote.tok = [act(1, '2026-05-01T08:00:00Z')];
        await sync.syncActivities('tok', 1, { now: t0 });
        remote.tok.push(act(2, '2026-05-02T08:00:00Z'));
        calls = [];
        const r = await sync.syncActivities('tok', 1, { now: t0 + DAY / 2 });
        expect(r).toMatchObject({ full: false, changed: true });
        expect(calls[0].after).toBe(Date.parse('2026-05-01T08:00:00Z') / 1000);
        expect(r.activities.map((a) => a.id)).toEqual([2, 1]);
    });

    it('reports no change when nothing new arrived', async () => {
        remote.tok = [act(1, '2026-05-01T08:00:00Z')];
        await sync.syncActivities('tok', 1, { now: t0 });
        const r = await sync.syncActivities('tok', 1, { now: t0 + 1000 });
        expect(r).toMatchObject({ full: false, changed: false });
    });

    it('picks up edits and deletions with the daily full resync', async () => {
        remote.tok = [act(1, '2026-05-01T08:00:00Z'), act(2, '2026-05-02T08:00:00Z')];
        await sync.syncActivities('tok', 1, { now: t0 });
        // On Strava: activity 1 renamed, activity 2 deleted.
        remote.tok = [act(1, '2026-05-01T08:00:00Z', { name: 'Nieuwe naam' })];

        const early = await sync.syncActivities('tok', 1, { now: t0 + DAY / 2 });
        expect(early.full).toBe(false); // incremental can't see it yet

        const r = await sync.syncActivities('tok', 1, { now: t0 + DAY });
        expect(r).toMatchObject({ full: true, changed: true });
        expect(r.activities).toHaveLength(1);
        expect(r.activities[0].name).toBe('Nieuwe naam');
        expect((await strava.readActivitiesFromCache(1)).map((a) => a.id)).toEqual([1]);
    });

    it('runs a full resync on request', async () => {
        remote.tok = [act(1, '2026-05-01T08:00:00Z')];
        await sync.syncActivities('tok', 1, { now: t0 });
        const r = await sync.syncActivities('tok', 1, { now: t0 + 1000, forceFull: true });
        expect(r.full).toBe(true);
        expect(r.changed).toBe(false);
    });

    it('serves the cache when Strava cannot be reached', async () => {
        remote.tok = [act(1, '2026-05-01T08:00:00Z')];
        await sync.syncActivities('tok', 1, { now: t0 });
        const original = strava.fetchAllStravaActivities;
        strava.fetchAllStravaActivities = async () => {
            throw new Error('429 Too Many Requests');
        };
        try {
            const r = await sync.syncActivities('tok', 1, { now: t0 + DAY });
            expect(r).toMatchObject({ changed: false, stale: true });
            expect(r.activities.map((a) => a.id)).toEqual([1]);
            await expect(sync.syncActivities('tok', 2, { now: t0 })).rejects.toThrow('429');
        } finally {
            strava.fetchAllStravaActivities = original;
        }
    });
});

describe('import of the old per-athlete JSON cache', () => {
    it('imports activities.json and sync.json once, in their order, and keeps the files', async () => {
        const dir = path.join(dataDir, 'athletes', '5');
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, 'activities.json'), JSON.stringify([act(2, '2026-01-02T08:00:00Z'), act(1, '2026-01-01T08:00:00Z')]));
        fs.writeFileSync(path.join(dir, 'sync.json'), JSON.stringify({ lastFullSync: 123 }));
        expect((await strava.readActivitiesFromCache(5)).map((a) => a.id)).toEqual([2, 1]);
        expect(await strava.readSyncMeta(5)).toEqual({ lastFullSync: 123 });
        expect(fs.existsSync(path.join(dir, 'activities.json'))).toBe(true);

        // Later changes win over the file: it is never imported again.
        await strava.writeActivitiesToCache(5, [act(3, '2026-01-03T08:00:00Z')]);
        expect((await strava.readActivitiesFromCache(5)).map((a) => a.id)).toEqual([3]);
    });

    it('keeps extra columns of an activity that stays in the list', async () => {
        await strava.writeActivitiesToCache(6, [act(1, '2026-01-01T08:00:00Z'), act(2, '2026-01-02T08:00:00Z')]);
        db.getDb().exec("ALTER TABLE activities ADD COLUMN extra TEXT");
        try {
            db.getDb().prepare("UPDATE activities SET extra = 'x' WHERE athlete_id = '6' AND id = '1'").run();
            await strava.writeActivitiesToCache(6, [act(1, '2026-01-01T08:00:00Z', { name: 'nieuw' })]);
            const rows = db.getDb().prepare("SELECT id, extra FROM activities WHERE athlete_id = '6'").all();
            expect(rows).toEqual([{ id: '1', extra: 'x' }]);
        } finally {
            db.getDb().exec('ALTER TABLE activities DROP COLUMN extra');
        }
    });
});

describe('sync helpers', () => {
    it('needsFullSync', () => {
        expect(sync.needsFullSync(null, 0)).toBe(true);
        expect(sync.needsFullSync({ lastFullSync: 1000 }, 1000 + DAY - 1)).toBe(false);
        expect(sync.needsFullSync({ lastFullSync: 1000 }, 1000 + DAY)).toBe(true);
    });

    it('activitiesDiffer ignores order but sees field changes', () => {
        const a = [act(1, '2026-01-01T00:00:00Z'), act(2, '2026-01-02T00:00:00Z')];
        expect(sync.activitiesDiffer(a, [...a].reverse())).toBe(false);
        expect(sync.activitiesDiffer(a, [a[0], { ...a[1], type: 'Run' }])).toBe(true);
        expect(sync.activitiesDiffer(a, [a[0]])).toBe(true);
    });
});

describe('first-sync progress (F23.3)', () => {
    it('reports progress during the first sync and clears it after', async () => {
        const progress = require('../server/services/syncProgress');
        remote.t1 = [act(1, '2026-01-01T08:00:00Z'), act(2, '2026-01-02T08:00:00Z')];
        estimate = 5;
        const seen = [];
        const original = strava.fetchAllStravaActivities;
        strava.fetchAllStravaActivities = async (token, after, onPage) => {
            const out = await original(token, after, onPage);
            await new Promise((r) => setTimeout(r, 5)); // let the estimate land
            seen.push(progress.get(1));
            return out;
        };
        try {
            await sync.syncActivities('t1', 1);
        } finally {
            strava.fetchAllStravaActivities = original;
            estimate = null;
        }
        expect(seen[0]).toEqual({ active: true, fetched: 2, expected: 5 });
        expect(progress.get(1)).toEqual({ active: false, fetched: 0, expected: null });
    });

    it('does not report progress for an incremental sync', async () => {
        const progress = require('../server/services/syncProgress');
        await strava.writeActivitiesToCache(1, [act(1, '2026-01-01T08:00:00Z')]);
        await strava.writeSyncMeta(1, { lastFullSync: Date.now() });
        remote.t1 = [act(1, '2026-01-01T08:00:00Z')];
        let during;
        const original = strava.fetchAllStravaActivities;
        strava.fetchAllStravaActivities = async (...args) => {
            during = progress.get(1);
            return original(...args);
        };
        try {
            await sync.syncActivities('t1', 1);
        } finally {
            strava.fetchAllStravaActivities = original;
        }
        expect(during.active).toBe(false);
    });
});
