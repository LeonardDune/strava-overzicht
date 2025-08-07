require('dotenv').config();
const express = require('express');
const axios = require('axios');
const fs = require('fs/promises');
const path = require('path');

const app = express();
const port = 3000;

const STRAVA_CLIENT_ID = process.env.STRAVA_CLIENT_ID;
const STRAVA_CLIENT_SECRET = process.env.STRAVA_CLIENT_SECRET;
const REDIRECT_URI = `http://localhost:${port}/redirect`;
const CACHE_FILE_PATH = path.join(__dirname, 'strava_activities.json');

// Serve static files from the 'public' directory
app.use(express.static('public'));

/**
 * Redirects the user to the Strava authorization page.
 */
app.get('/login', (req, res) => {
    const authUrl = `https://www.strava.com/oauth/authorize?client_id=${STRAVA_CLIENT_ID}&response_type=code&redirect_uri=${REDIRECT_URI}&approval_prompt=force&scope=read,activity:read_all`;
    res.redirect(authUrl);
});

/**
 * Handles the redirect from Strava after authorization.
 */
app.get('/redirect', async (req, res) => {
    const { code, error } = req.query;
    if (error) {
        return res.send('An error occurred during authentication.');
    }
    try {
        const response = await axios.post('https://www.strava.com/oauth/token', {
            client_id: STRAVA_CLIENT_ID,
            client_secret: STRAVA_CLIENT_SECRET,
            code: code,
            grant_type: 'authorization_code',
        });
        res.redirect(`/?token=${response.data.access_token}`);
    } catch (err) {
        console.error('Error exchanging auth code:', err.response ? err.response.data : err.message);
        res.send('Failed to authenticate with Strava.');
    }
});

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
 * Serves activities from cache or fetches them from Strava.
 */
app.get('/activities', async (req, res) => {
    const { token } = req.query;
    if (!token) {
        return res.status(401).send('Access token is required.');
    }

    try {
        let cachedActivities = [];
        let lastFetchTimestamp = 0;

        try {
            const data = await fs.readFile(CACHE_FILE_PATH, 'utf8');
            cachedActivities = JSON.parse(data);
            if (cachedActivities.length > 0) {
                // Sort by date to find the latest
                cachedActivities.sort((a, b) => new Date(b.start_date) - new Date(a.start_date));
                lastFetchTimestamp = Math.floor(new Date(cachedActivities[0].start_date).getTime() / 1000);
            }
        } catch (e) {
            if (e.code !== 'ENOENT') throw e; // Ignore if file just doesn't exist
            console.log('Cache file not found. Fetching all activities.');
        }

        const newActivities = await fetchAllStravaActivities(token, lastFetchTimestamp);

        if (newActivities.length > 0) {
            const combinedActivities = [...newActivities, ...cachedActivities];
            // Remove duplicates based on activity ID
            const uniqueActivities = Array.from(new Map(combinedActivities.map(act => [act.id, act])).values());
            await fs.writeFile(CACHE_FILE_PATH, JSON.stringify(uniqueActivities, null, 2));
            cachedActivities = uniqueActivities;
        }

        // We only need to send specific fields to the frontend
        const clientSideActivities = cachedActivities.map(activity => ({
            id: activity.id,
            name: activity.name,
            type: activity.type,
            polyline: activity.map.summary_polyline,
            start_date: activity.start_date,
            distance: activity.distance, // in meters
            moving_time: activity.moving_time, // in seconds
            elapsed_time: activity.elapsed_time, // in seconds
            average_speed: activity.average_speed, // in m/s
            average_watts: activity.average_watts, // for rides
            average_heartrate: activity.average_heartrate,
            max_heartrate: activity.max_heartrate
        }));

        res.json(clientSideActivities);

    } catch (err) {
        console.error('Error in /activities endpoint:', err.response ? err.response.data : err.message);
        res.status(500).send('Failed to process activities.');
    }
});

/**
 * Fetches the authenticated athlete's profile from the Strava API.
 */
app.get('/athlete', async (req, res) => {
    const { token } = req.query;
    if (!token) {
        return res.status(401).send('Access token is required.');
    }

    try {
        const response = await axios.get('https://www.strava.com/api/v3/athlete', {
            headers: { Authorization: `Bearer ${token}` },
        });
        res.json(response.data);
    } catch (err) {
        console.error('Error fetching athlete profile:', err.response ? err.response.data : err.message);
        res.status(500).send('Failed to fetch athlete profile.');
    }
});

app.listen(port, () => {
    console.log(`App listening at http://localhost:${port}`);
});