const axios = require('axios');
const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');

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

/**
 * Atomic JSON write (temp file + rename), creating the directory if needed.
 * Each write gets its own temp file: parallel requests (e.g. tiles and max
 * square migrating at the same moment) must not rename each other's file away.
 */
async function writeJsonAtomic(file, data) {
    await fs.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    try {
        await fs.writeFile(tmp, JSON.stringify(data));
        await fs.rename(tmp, file);
    } catch (e) {
        await fs.rm(tmp, { force: true });
        throw e;
    }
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
async function fetchAllStravaActivities(token, after) {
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
 * Reads an athlete's cached activities. On first use after the switch to
 * per-athlete caches, the athlete's own activities are migrated out of the old
 * shared cache file (matched on `activity.athlete.id`, so nobody inherits
 * someone else's history).
 * @param {number|string} athleteId
 * @returns {Promise<Array>}
 */
async function readActivitiesFromCache(athleteId) {
    const own = await readJson(athleteFile(athleteId, 'activities.json'), null);
    if (own) return own;
    return migrateLegacyCache(athleteId);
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
 * Writes an athlete's activities to their cache (atomically).
 * @param {number|string} athleteId
 * @param {Array<Object>} activities
 */
async function writeActivitiesToCache(athleteId, activities) {
    await writeJsonAtomic(athleteFile(athleteId, 'activities.json'), activities);
    console.log(`Cached ${activities.length} activities for athlete ${athleteId}.`);
}

/** Sync bookkeeping for an athlete, e.g. `{ lastFullSync }` (ms epoch). */
async function readSyncMeta(athleteId) {
    return readJson(athleteFile(athleteId, 'sync.json'), null);
}

async function writeSyncMeta(athleteId, meta) {
    await writeJsonAtomic(athleteFile(athleteId, 'sync.json'), meta);
}

module.exports = {
    athleteDir,
    athleteFile,
    fetchAllStravaActivities,
    readActivitiesFromCache,
    writeActivitiesToCache,
    readSyncMeta,
    writeSyncMeta,
    exchangeCodeForToken,
    refreshAccessToken,
    fetchAthlete
};
