const axios = require('axios');
const fs = require('fs/promises');
const path = require('path');

// Project root (two levels up from server/services), matching the other caches
// (frequent_points.json, chained_journeys.json) which server.js keeps at root.
const CACHE_FILE_PATH = path.join(__dirname, '..', '..', 'strava_activities.json');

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
    writeActivitiesToCache
};
