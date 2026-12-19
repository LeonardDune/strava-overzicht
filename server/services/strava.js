const axios = require('axios');
const fs = require('fs/promises');
const path = require('path');
const { getDb, importOnce } = require('./db');

// Writable data dir for the per-athlete caches. Defaults to the project root
// (matching the other stores); override with DATA_DIR when hosting (mount a
// persistent volume there so the caches survive redeploys).
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', '..');
// Pre-per-athlete single cache. Only read, to migrate an athlete's own
// activities out of it; never written again.
const LEGACY_CACHE_FILE = path.join(DATA_DIR, 'strava_activities.json');

/**
 * Directory holding one athlete's caches (activities, sync meta, frequent
 * points, chained journeys). Every athlete gets their own, so no user ever
 * sees or mixes in another user's data. The id must be a plain number: it
 * becomes a path segment.
 * @param {number|string} athleteId
 */
function athleteDir(athleteId) {
    const id = String(athleteId);
    if (!/^\d+$/.test(id)) throw new Error(`Invalid athlete id: ${athleteId}`);
    return path.join(DATA_DIR, 'athletes', id);
}

/** Path of a named cache file inside an athlete's directory. */
function athleteFile(athleteId, name) {
    return path.join(athleteDir(athleteId), name);
}

/** Parsed JSON file, or `fallback` when it does not exist. */
async function readJson(file, fallback) {
    try {
        return JSON.parse(await fs.readFile(file, 'utf8'));
    } catch (e) {
        if (e.code === 'ENOENT') return fallback;
        throw e;
    }
}

/**
 * Fetches all activities from Strava, handling pagination.
 * @param {string} token - The user's access token.
 * @param {number} [after] - Unix timestamp to fetch activities after.
 * @returns {Promise<Array>} - A promise that resolves to an array of activities.
 */
async function fetchAllStravaActivities(token, after, onPage) {
    let allActivities = [];
    let page = 1;
    const perPage = 200; // Use max per_page to minimize requests
    
    while (true) {
        console.log(`Fetching page ${page}...`);
        const params = { per_page: perPage, page: page };
        if (after) {
            params.after = after;
        }

        const response = await axios.get('https://www.strava.com/api/v3/athlete/activities', {
            headers: { Authorization: `Bearer ${token}` },
            params: params
        });

        if (response.data.length === 0) {
            break; // No more activities
        }

        allActivities = allActivities.concat(response.data);
        if (onPage) onPage(allActivities.length);
        page++;
    }
    return allActivities;
}

/**
 * Exchanges an OAuth authorization code for Strava tokens.
 * @param {string} code
 * @returns {Promise<{access_token: string, refresh_token: string, expires_at: number}>}
 */
async function exchangeCodeForToken(code) {
    const response = await axios.post('https://www.strava.com/oauth/token', {
        client_id: process.env.STRAVA_CLIENT_ID,
        client_secret: process.env.STRAVA_CLIENT_SECRET,
        code,
        grant_type: 'authorization_code',
    });
    const { access_token, refresh_token, expires_at, athlete } = response.data;
    // Strava returns the athlete on token exchange; keep the id to scope
    // per-user server data (e.g. saved routes) without an extra API call.
    return { access_token, refresh_token, expires_at, athlete_id: athlete?.id };
}

/**
 * Refreshes an access token using a refresh token. Strava may rotate the
 * refresh token, so callers must persist the returned values.
 * @param {string} refreshToken
 * @returns {Promise<{access_token: string, refresh_token: string, expires_at: number}>}
 */
async function refreshAccessToken(refreshToken) {
    const response = await axios.post('https://www.strava.com/oauth/token', {
        client_id: process.env.STRAVA_CLIENT_ID,
        client_secret: process.env.STRAVA_CLIENT_SECRET,
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
    });
    const { access_token, refresh_token, expires_at } = response.data;
    return { access_token, refresh_token, expires_at };
}

/**
 * Fetches the authenticated athlete's profile.
 * @param {string} token
 * @returns {Promise<Object>}
 */
async function fetchAthlete(token) {
    const response = await axios.get('https://www.strava.com/api/v3/athlete', {
        headers: { Authorization: `Bearer ${token}` },
    });
    return response.data;
}

/**
 * Roughly how many activities an athlete has, from Strava's totals (rides,
 * runs, swims; other sports are not counted there, so it is a lower bound).
 * Only used to draw the progress bar of the first sync; null when unknown.
 */
async function fetchActivityCountEstimate(token, athleteId) {
    try {
        const { data } = await axios.get(`https://www.strava.com/api/v3/athletes/${athleteId}/stats`, {
            headers: { Authorization: `Bearer ${token}` },
        });
        const n = ['all_ride_totals', 'all_run_totals', 'all_swim_totals'].reduce(
            (sum, k) => sum + ((data && data[k] && data[k].count) || 0),
            0
        );
        return n > 0 ? n : null;
    } catch {
        return null;
    }
}

/**
 * One-time import of an athlete's old JSON caches (athletes/<id>/activities.json
 * and sync.json) into SQLite. The files are only read and stay as a backup.
 */
async function importAthleteFiles(athleteId) {
    const id = String(athleteId);
    const name = `athletes/${id}`;
    const db = getDb();
    if (db.prepare('SELECT 1 FROM imports WHERE name = ?').get(name)) return;
    // Read the files outside the (synchronous) transaction.
    const activities = await readJson(athleteFile(id, 'activities.json'), null);
    const meta = await readJson(athleteFile(id, 'sync.json'), null);
    importOnce(name, () => {
        if (Array.isArray(activities)) storeActivities(id, activities);
        if (meta) storeSyncMeta(id, meta);
        return Array.isArray(activities) ? activities.length : 0;
    });
}

/**
 * Reads an athlete's cached activities, in the order they were written. On
 * first use the athlete's old JSON cache is imported; an athlete who never had
 * one gets their own activities out of the old shared cache file (matched on
 * `activity.athlete.id`, so nobody inherits someone else's history).
 * @param {number|string} athleteId
 * @returns {Promise<Array>}
 */
async function readActivitiesFromCache(athleteId) {
    athleteDir(athleteId); // validates the id
    const id = String(athleteId);
    await importAthleteFiles(id);
    const db = getDb();
    const state = db.prepare('SELECT has_cache FROM athlete_state WHERE athlete_id = ?').get(id);
    if (state && state.has_cache) {
        return db
            .prepare('SELECT data FROM activities WHERE athlete_id = ? ORDER BY pos')
            .all(id)
            .map((r) => JSON.parse(r.data));
    }
    return migrateLegacyCache(id);
}

async function migrateLegacyCache(athleteId) {
    const legacy = await readJson(LEGACY_CACHE_FILE, []);
    const mine = Array.isArray(legacy)
        ? legacy.filter((a) => a && a.athlete && String(a.athlete.id) === String(athleteId))
        : [];
    if (mine.length > 0) {
        await writeActivitiesToCache(athleteId, mine);
        console.log(`Migrated ${mine.length} activities of athlete ${athleteId} from the shared cache.`);
    }
    return mine;
}

/**
 * Replace an athlete's cached list in one transaction. Rows are upserted by
 * activity id and only the ones no longer in the list are deleted, so columns
 * added later (e.g. a detailed track) survive a resync.
 */
function storeActivities(athleteId, activities) {
    const db = getDb();
    const id = String(athleteId);
    db.transaction(() => {
        const upsert = db.prepare(
            `INSERT INTO activities (athlete_id, id, pos, data) VALUES (?, ?, ?, ?)
             ON CONFLICT (athlete_id, id) DO UPDATE SET pos = excluded.pos, data = excluded.data`
        );
        const keep = new Set();
        activities.forEach((a, i) => {
            const aid = String(a && a.id);
            if (keep.has(aid)) return; // a duplicate id keeps its first position
            keep.add(aid);
            upsert.run(id, aid, i, JSON.stringify(a));
        });
        const del = db.prepare('DELETE FROM activities WHERE athlete_id = ? AND id = ?');
        for (const { id: aid } of db.prepare('SELECT id FROM activities WHERE athlete_id = ?').all(id)) {
            if (!keep.has(aid)) del.run(id, aid);
        }
        db.prepare(
            `INSERT INTO athlete_state (athlete_id, has_cache) VALUES (?, 1)
             ON CONFLICT (athlete_id) DO UPDATE SET has_cache = 1`
        ).run(id);
    })();
}

function storeSyncMeta(athleteId, meta) {
    getDb()
        .prepare(
            `INSERT INTO athlete_state (athlete_id, sync_meta) VALUES (?, ?)
             ON CONFLICT (athlete_id) DO UPDATE SET sync_meta = excluded.sync_meta`
        )
        .run(String(athleteId), JSON.stringify(meta));
}

/**
 * Writes an athlete's activities to their cache.
 * @param {number|string} athleteId
 * @param {Array<Object>} activities
 */
async function writeActivitiesToCache(athleteId, activities) {
    athleteDir(athleteId); // validates the id
    storeActivities(athleteId, activities);
    console.log(`Cached ${activities.length} activities for athlete ${athleteId}.`);
}

/** Sync bookkeeping for an athlete, e.g. `{ lastFullSync }` (ms epoch). */
async function readSyncMeta(athleteId) {
    athleteDir(athleteId);
    await importAthleteFiles(athleteId);
    const row = getDb().prepare('SELECT sync_meta FROM athlete_state WHERE athlete_id = ?').get(String(athleteId));
    return row && row.sync_meta ? JSON.parse(row.sync_meta) : null;
}

async function writeSyncMeta(athleteId, meta) {
    athleteDir(athleteId);
    storeSyncMeta(athleteId, meta);
}

/**
 * The athlete's activities for tile counting: like readActivitiesFromCache,
 * with `map.polyline` set to the full GPS track where it has been fetched
 * (F4.1.7). Copies: the cached list itself is never changed.
 */
async function readActivitiesWithDetail(athleteId) {
    const activities = await readActivitiesFromCache(athleteId);
    const rows = getDb()
        .prepare("SELECT id, detail_polyline FROM activities WHERE athlete_id = ? AND detail_status = 'ok'")
        .all(String(athleteId));
    if (rows.length === 0) return activities;
    const detail = new Map(rows.map((r) => [r.id, r.detail_polyline]));
    return activities.map((a) => {
        const track = a && detail.get(String(a.id));
        return track ? { ...a, map: { ...(a.map || {}), polyline: track } } : a;
    });
}

// Activities with a GPS route (a summary polyline) are the ones worth a detailed track.
const HAS_ROUTE = "COALESCE(json_extract(data, '$.map.summary_polyline'), '') <> ''";

/** Up to `limit` activity ids still without a detailed track, newest first. */
function pendingDetailActivities(athleteId, limit = 100) {
    return getDb()
        .prepare(`SELECT id FROM activities WHERE athlete_id = ? AND detail_status IS NULL AND ${HAS_ROUTE} ORDER BY pos LIMIT ?`)
        .all(String(athleteId), limit)
        .map((r) => r.id);
}

/** Store the outcome for one activity: 'ok' with an encoded track, or 'none'. */
function storeActivityDetail(athleteId, activityId, status, encoded = null) {
    getDb()
        .prepare('UPDATE activities SET detail_status = ?, detail_polyline = ?, detail_at = ? WHERE athlete_id = ? AND id = ?')
        .run(status, encoded, Date.now(), String(athleteId), String(activityId));
}

/** How far the detailed tracks are: `{ total, done }`, counting activities with a route. */
function detailProgress(athleteId) {
    return getDb()
        .prepare(`SELECT COUNT(*) AS total, COUNT(detail_status) AS done FROM activities WHERE athlete_id = ? AND ${HAS_ROUTE}`)
        .get(String(athleteId));
}

/**
 * Full GPS track of one activity from the Strava streams API.
 * @returns {Promise<{ latlngs: Array<[number, number]>, headers: object }>}
 *   Throws the axios error on a failed request (callers look at its status).
 */
async function fetchActivityLatLng(token, activityId) {
    const response = await axios.get(`https://www.strava.com/api/v3/activities/${encodeURIComponent(activityId)}/streams`, {
        headers: { Authorization: `Bearer ${token}` },
        params: { keys: 'latlng', key_by_type: true },
        timeout: 20000,
    });
    const stream = response.data && response.data.latlng;
    const latlngs = stream && Array.isArray(stream.data) ? stream.data : [];
    return { latlngs, headers: response.headers || {} };
}


/**
 * One activity from Strava (a DetailedActivity). The bulky per-lap and
 * per-segment parts are dropped: the app only uses the summary fields.
 * Throws the axios error on a failed request (callers look at its status).
 */
async function fetchActivity(token, activityId) {
    const response = await axios.get(`https://www.strava.com/api/v3/activities/${encodeURIComponent(activityId)}`, {
        headers: { Authorization: `Bearer ${token}` },
        params: { include_all_efforts: false },
        timeout: 20000,
    });
    const { segment_efforts, splits_metric, splits_standard, laps, best_efforts, photos, ...activity } = response.data || {};
    return { activity, headers: response.headers || {} };
}

/** Whether the athlete already has a synced activity cache (a first sync ran). */
function hasActivityCache(athleteId) {
    const row = getDb().prepare('SELECT has_cache FROM athlete_state WHERE athlete_id = ?').get(String(athleteId));
    return Boolean(row && row.has_cache);
}

/** Positions follow the start date, newest first (pos 0), like a synced list. */
function renumberPositions(db, athleteId) {
    const rows = db
        .prepare("SELECT id FROM activities WHERE athlete_id = ? ORDER BY json_extract(data, '$.start_date') DESC, pos")
        .all(athleteId);
    const set = db.prepare('UPDATE activities SET pos = ? WHERE athlete_id = ? AND id = ?');
    rows.forEach((r, i) => set.run(i, athleteId, r.id));
}

/**
 * Add or replace one cached activity (Strava webhook, F24.1). A detailed track
 * already fetched stays, unless the route itself changed (e.g. a cropped ride):
 * then it is fetched again.
 * @returns {'created'|'updated'}
 */
function upsertActivity(athleteId, activity) {
    athleteDir(athleteId);
    const db = getDb();
    const id = String(athleteId);
    const aid = String(activity.id);
    let outcome = 'created';
    db.transaction(() => {
        const old = db.prepare('SELECT data FROM activities WHERE athlete_id = ? AND id = ?').get(id, aid);
        if (old) {
            outcome = 'updated';
            const before = JSON.parse(old.data);
            const routeChanged = ((before.map && before.map.summary_polyline) || '') !== ((activity.map && activity.map.summary_polyline) || '');
            db.prepare('UPDATE activities SET data = ? WHERE athlete_id = ? AND id = ?').run(JSON.stringify(activity), id, aid);
            if (routeChanged) {
                db.prepare('UPDATE activities SET detail_status = NULL, detail_polyline = NULL, detail_at = NULL WHERE athlete_id = ? AND id = ?').run(id, aid);
            }
        } else {
            db.prepare('INSERT INTO activities (athlete_id, id, pos, data) VALUES (?, ?, -1, ?)').run(id, aid, JSON.stringify(activity));
        }
        renumberPositions(db, id);
    })();
    return outcome;
}

/** Remove one cached activity. @returns {boolean} whether it was there. */
function removeActivity(athleteId, activityId) {
    athleteDir(athleteId);
    const db = getDb();
    const id = String(athleteId);
    let removed = false;
    db.transaction(() => {
        removed = db.prepare('DELETE FROM activities WHERE athlete_id = ? AND id = ?').run(id, String(activityId)).changes > 0;
        if (removed) renumberPositions(db, id);
    })();
    return removed;
}

const PUSH_URL = 'https://www.strava.com/api/v3/push_subscriptions';
const appCredentials = () => ({
    client_id: process.env.STRAVA_CLIENT_ID,
    client_secret: process.env.STRAVA_CLIENT_SECRET,
});

/** The app's webhook subscriptions at Strava (at most one): `[{ id, callback_url }]`. */
async function listPushSubscriptions() {
    const { data } = await axios.get(PUSH_URL, { params: appCredentials(), timeout: 20000 });
    return Array.isArray(data) ? data : [];
}

/**
 * Ask Strava to send events to `callbackUrl`. Strava first calls that URL with
 * a challenge (GET), so the server must already be listening.
 * @returns {Promise<{ id: number }>}
 */
async function createPushSubscription(callbackUrl, verifyToken) {
    const { data } = await axios.post(
        PUSH_URL,
        new URLSearchParams({ ...appCredentials(), callback_url: callbackUrl, verify_token: verifyToken }),
        { timeout: 30000 }
    );
    return data;
}

module.exports = {
    fetchActivity,
    hasActivityCache,
    upsertActivity,
    removeActivity,
    listPushSubscriptions,
    createPushSubscription,
    readActivitiesWithDetail,
    pendingDetailActivities,
    storeActivityDetail,
    detailProgress,
    fetchActivityLatLng,
    athleteDir,
    athleteFile,
    fetchAllStravaActivities,
    fetchActivityCountEstimate,
    readActivitiesFromCache,
    writeActivitiesToCache,
    readSyncMeta,
    writeSyncMeta,
    exchangeCodeForToken,
    refreshAccessToken,
    fetchAthlete
};
