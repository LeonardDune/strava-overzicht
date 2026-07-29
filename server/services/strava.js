const axios = require('axios');
const fs = require('fs/promises');
const path = require('path');

// Writable data dir for the activity cache. Defaults to the project root
// (matching the other caches); override with DATA_DIR when hosting (mount a
// persistent volume there so the cache survives redeploys).
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', '..');
const CACHE_FILE_PATH = path.join(DATA_DIR, 'strava_activities.json');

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
 * Reads activities from cache file.
 * @returns {Promise<Array>} - A promise that resolves to an array of cached activities.
 */
async function readActivitiesFromCache() {
    try {
        const data = await fs.readFile(CACHE_FILE_PATH, 'utf8');
        return JSON.parse(data);
    } catch (e) {
        if (e.code === 'ENOENT') {
            console.log('Cache file not found.');
            return [];
        }
        throw e;
    }
}

/**
 * Writes activities to cache file.
 * @param {Array<Object>} activities - Activities to write.
 */
async function writeActivitiesToCache(activities) {
    try {
        await fs.writeFile(CACHE_FILE_PATH, JSON.stringify(activities, null, 2));
        console.log(`Cached ${activities.length} activities.`);
    } catch (e) {
        console.error('Error caching activities:', e);
    }
}

module.exports = {
    fetchAllStravaActivities,
    readActivitiesFromCache,
    writeActivitiesToCache,
    exchangeCodeForToken,
    refreshAccessToken,
    fetchAthlete
};
