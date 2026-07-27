require('dotenv').config();
const express = require('express');
const axios = require('axios');
const fs = require('fs/promises');
const path = require('path');

const statsRoutes = require('./server/routes/stats');
const tilesRoutes = require('./server/routes/tiles');
const { fetchAllStravaActivities, readActivitiesFromCache, writeActivitiesToCache } = require('./server/services/strava');
const { identifyFrequentPoints, markHomeBasedCircularActivities, markCommuteActivities, chainActivities, geoDistance, roundCoords } = require('./server/utils/activityProcessing');

const app = express();
const port = 3000;

const STRAVA_CLIENT_ID = process.env.STRAVA_CLIENT_ID;
const STRAVA_CLIENT_SECRET = process.env.STRAVA_CLIENT_SECRET;
const REDIRECT_URI = `http://localhost:${port}/redirect`;
const FREQUENT_POINTS_CACHE_FILE = path.join(__dirname, 'frequent_points.json');
const CHAINED_JOURNEYS_CACHE_FILE = path.join(__dirname, 'chained_journeys.json'); // New cache file

// Serve the built Vite client from 'dist' (run `pnpm build`).
const CLIENT_DIST = path.join(__dirname, 'dist');
app.use(express.static(CLIENT_DIST));

// Use stats routes
app.use('/api/stats', statsRoutes);
app.use('/api/tiles', tilesRoutes);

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
 * Serves activities from cache or fetches them from Strava.
 */
app.get('/activities', async (req, res) => {
    const { token } = req.query;
    if (!token) {
        return res.status(401).send('Access token is required.');
    }

    try {
        let cachedActivities = await readActivitiesFromCache();
        let lastFetchTimestamp = 0;

        if (cachedActivities.length > 0) {
            cachedActivities.sort((a, b) => new Date(b.start_date) - new Date(a.start_date));
            lastFetchTimestamp = Math.floor(new Date(cachedActivities[0].start_date).getTime() / 1000);
        }

        const newActivities = await fetchAllStravaActivities(token, lastFetchTimestamp);

        if (newActivities.length > 0) {
            const combinedActivities = [...newActivities, ...cachedActivities];
            const uniqueActivities = Array.from(new Map(combinedActivities.map(act => [act.id, act])).values());
            await writeActivitiesToCache(uniqueActivities);
            cachedActivities = uniqueActivities;
            tilesRoutes.invalidateCache(); // visited-tile set changed
        }

        // --- Point Identification and Activity Marking ---
        let frequentPoints = [];
        try {
            const frequentPointsData = await fs.readFile(FREQUENT_POINTS_CACHE_FILE, 'utf8');
            frequentPoints = JSON.parse(frequentPointsData);
        } catch (e) {
            if (e.code !== 'ENOENT') console.warn('Could not load frequent points cache:', e.message);
        }

        if (frequentPoints.length === 0 || newActivities.length > 0) {
            frequentPoints = await identifyFrequentPoints(cachedActivities, 5, 300, fs, FREQUENT_POINTS_CACHE_FILE); 
        }
        
        markHomeBasedCircularActivities(cachedActivities, frequentPoints, 500, 1000, geoDistance);
        markCommuteActivities(cachedActivities, frequentPoints, 500, 2000, geoDistance);
        await chainActivities(cachedActivities, 500, fs, CHAINED_JOURNEYS_CACHE_FILE, geoDistance);
        // --- End Point Identification and Activity Marking ---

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
            max_heartrate: activity.max_heartrate,
            is_home_based_circular: activity.is_home_based_circular || false,
            is_commute: activity.is_commute || false,
            is_multi_day_journey: activity.is_multi_day_journey || false,
            journey_id: activity.journey_id || null,
            end_date: activity.end_date,
            activity_category: activity.is_multi_day_journey ? 'Meerdaagse tocht' : 
                               (activity.is_home_based_circular ? 'Thuisrondje' : 
                               (activity.is_commute ? 'Woon-werkverkeer' : 'Gewone activiteit')),
            start_latlng: activity.start_latlng || null,
            end_latlng: activity.end_latlng || null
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

// SPA fallback: serve the client for any non-API GET route.
app.get('*', (req, res) => {
    res.sendFile(path.join(CLIENT_DIST, 'index.html'));
});

app.listen(port, () => {
    console.log(`App listening at http://localhost:${port}`);
});