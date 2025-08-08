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
const FREQUENT_POINTS_CACHE_FILE = path.join(__dirname, 'frequent_points.json');
const CHAINED_JOURNEYS_CACHE_FILE = path.join(__dirname, 'chained_journeys.json'); // New cache file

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
 * Rounds coordinates to a certain precision to group nearby points.
 * @param {Array<number>} latlng - [latitude, longitude]
 * @param {number} precision - Number of decimal places to round to.
 * @returns {string} - Rounded coordinate string.
 */
function roundCoords(latlng, precision = 3) {
    return `${latlng[0].toFixed(precision)},${latlng[1].toFixed(precision)}`;
}

/**
 * Calculates the distance between two lat/lng points using the Haversine formula.
 * @param {Array<number>} latlng1 - [latitude, longitude] of point 1.
 * @param {Array<number>} latlng2 - [latitude, longitude] of point 2.
 * @returns {number} - Distance in meters.
 */
function geoDistance(latlng1, latlng2) {
    const R = 6371e3; // metres
    const φ1 = latlng1[0] * Math.PI / 180; // φ, λ in radians
    const φ2 = latlng2[0] * Math.PI / 180;
    const Δφ = (latlng2[0] - latlng1[0]) * Math.PI / 180;
    const Δλ = (latlng2[1] - latlng1[1]) * Math.PI / 180;

    const a = Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
              Math.cos(φ1) * Math.cos(φ2) *
              Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    const d = R * c; // in metres
    return d;
}

/**
 * Identifies frequently used start/end points.
 * @param {Array<Object>} activities - List of all activities.
 * @param {number} [threshold=5] - Minimum occurrences for a point to be considered frequent.
 * @param {number} [radius=300] - Radius in meters to group nearby points.
 * @returns {Array<Array<number>>} - List of identified frequent points [lat, lng].
 */
async function identifyFrequentPoints(activities, threshold = 5, radius = 300) {
    const pointMap = new Map();
    activities.forEach(act => {
        if (act.start_latlng && act.start_latlng.length === 2) {
            const roundedKey = roundCoords(act.start_latlng, 3);
            pointMap.set(roundedKey, (pointMap.get(roundedKey) || 0) + 1);
        }
        if (act.end_latlng && act.end_latlng.length === 2) {
            const roundedKey = roundCoords(act.end_latlng, 3);
            pointMap.set(roundedKey, (pointMap.get(roundedKey) || 0) + 1);
        }
    });

    let identifiedPoints = [];
    for (const [key, count] of pointMap.entries()) {
        if (count >= threshold) {
            const [lat, lng] = key.split(',').map(Number);
            identifiedPoints.push([lat, lng]);
        }
    }

    // Cache frequent points
    try {
        await fs.writeFile(FREQUENT_POINTS_CACHE_FILE, JSON.stringify(identifiedPoints, null, 2));
        console.log(`Identified and cached ${identifiedPoints.length} frequent points.`);
    } catch (e) {
        console.error('Error caching frequent points:', e);
    }

    return identifiedPoints;
}

/**
 * Marks activities that are likely home-based and circular.
 * @param {Array<Object>} activities - List of activities.
 * @param {Array<Array<number>>} frequentPoints - List of identified frequent points.
 * @param {number} homeRadius - Radius in meters to check against home points.
 * @param {number} circularThreshold - Max distance between start/end for circular route.
 */
function markHomeBasedCircularActivities(activities, frequentPoints, homeRadius = 500, circularThreshold = 1000) {
    activities.forEach(act => {
        act.is_home_based_circular = false; // Default to false
        if (act.start_latlng && act.end_latlng && act.start_latlng.length === 2 && act.end_latlng.length === 2) {
            const isHomeBased = frequentPoints.some(point => 
                geoDistance(act.start_latlng, point) < homeRadius
            ); // Check against all frequent points for home-based
            const isCircular = geoDistance(act.start_latlng, act.end_latlng) < circularThreshold;

            if (isHomeBased && isCircular) {
                act.is_home_based_circular = true;
            }
        }
    });
}

/**
 * Marks activities that are likely commute activities.
 * @param {Array<Object>} activities - List of activities.
 * @param {Array<Array<number>>} frequentPoints - List of identified frequent points.
 * @param {number} pointRadius - Radius in meters to check against frequent points.
 * @param {number} minDistance - Minimum distance for a non-circular commute.
 */
function markCommuteActivities(activities, frequentPoints, pointRadius = 500, minDistance = 2000) {
    activities.forEach(act => {
        act.is_commute = false; // Default to false
        if (act.is_home_based_circular) return; // Skip if already marked as home-based circular

        if (act.start_latlng && act.end_latlng && act.start_latlng.length === 2 && act.end_latlng.length === 2) {
            const isStartFrequent = frequentPoints.some(point => geoDistance(act.start_latlng, point) < pointRadius);
            const isEndFrequent = frequentPoints.some(point => geoDistance(act.end_latlng, point) < pointRadius);
            const isLinear = geoDistance(act.start_latlng, act.end_latlng) >= minDistance; // Not circular

            if (isStartFrequent && isEndFrequent && isLinear) {
                const startDate = new Date(act.start_date);
                const hour = startDate.getHours();
                const day = startDate.getDay(); // 0 = Sunday, 1 = Monday, ..., 6 = Saturday

                const isWeekday = day >= 1 && day <= 5; // Monday to Friday
                const isMorningCommute = hour >= 5 && hour <= 10; // 5 AM to 10 AM
                const isEveningCommute = hour >= 16 && hour <= 20; // 4 PM to 8 PM

                if (isWeekday && (isMorningCommute || isEveningCommute)) {
                    act.is_commute = true;
                }
            }
        }
    });
}

/**
 * Identifies multi-day journeys by chaining activities.
 * @param {Array<Object>} activities - List of activities.
 * @param {number} [chainThreshold=500] - Max distance in meters between end of one activity and start of next to be chained.
 * @returns {Array<Array<Object>>} - Array of arrays, where each inner array is a chained journey.
 */
async function chainActivities(activities, chainThreshold = 500) {
    // Filter out home-based circular and commute activities first
    const potentialJourneyActivities = activities.filter(act => 
        !act.is_home_based_circular && !act.is_commute
    ).sort((a, b) => new Date(a.start_date).getTime() - new Date(b.start_date).getTime()); // Sort chronologically

    const journeys = [];
    let currentJourney = [];
    let journeyCounter = 0; // Initialize a counter for unique journey IDs

    for (let i = 0; i < potentialJourneyActivities.length; i++) {
        const currentAct = potentialJourneyActivities[i];

        if (currentJourney.length === 0) {
            currentJourney.push(currentAct);
            continue;
        }

        const lastActInJourney = currentJourney[currentJourney.length - 1];

        // Check if current activity's start is close to last activity's end
        // Also, add a time check to prevent chaining of commute activities that are too close in time
        const timeDiff = new Date(currentAct.start_date).getTime() - new Date(lastActInJourney.end_date).getTime();
        const oneHour = 60 * 60 * 1000; // 1 hour in milliseconds

        if (lastActInJourney.end_latlng && currentAct.start_latlng && 
            geoDistance(lastActInJourney.end_latlng, currentAct.start_latlng) < chainThreshold &&
            !(lastActInJourney.is_commute && currentAct.is_commute && timeDiff < oneHour)) {
            currentJourney.push(currentAct);
        } else {
            // If not chained, and current journey has more than one activity, save it
            if (currentJourney.length > 1) {
                journeys.push(currentJourney);
            }
            currentJourney = [currentAct]; // Start a new journey
        }
    }

    // Add the last journey if it has more than one activity
    if (currentJourney.length > 1) {
        journeys.push(currentJourney);
    }

    // Mark activities within the main activities array and assign unique journey IDs
    journeys.forEach(journey => {
        journeyCounter++; // Increment for each new journey
        const journeyId = `journey_${journeyCounter}`; // Create a unique ID
        journey.forEach(actInJourney => {
            const originalAct = activities.find(a => a.id === actInJourney.id);
            if (originalAct) {
                originalAct.is_multi_day_journey = true;
                originalAct.journey_id = journeyId; // Assign the unique journey ID
            }
        });
    });

    // Cache chained journeys (optional, for debugging or future use)
    try {
        await fs.writeFile(CHAINED_JOURNEYS_CACHE_FILE, JSON.stringify(journeys.map(j => j.map(a => a.id)), null, 2));
        console.log(`Identified and cached ${journeys.length} chained journeys.`);
    } catch (e) {
        console.error('Error caching chained journeys:', e);
    }

    return journeys;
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

        // --- Point Identification and Activity Marking ---
        let frequentPoints = [];
        try {
            const frequentPointsData = await fs.readFile(FREQUENT_POINTS_CACHE_FILE, 'utf8');
            frequentPoints = JSON.parse(frequentPointsData);
        } catch (e) {
            if (e.code !== 'ENOENT') console.warn('Could not load frequent points cache:', e.message);
        }

        // Only re-identify frequent points if cache is empty or activities were newly fetched
        if (frequentPoints.length === 0 || newActivities.length > 0) {
            frequentPoints = await identifyFrequentPoints(cachedActivities); // Use cachedActivities as it contains all data
        }
        
        markHomeBasedCircularActivities(cachedActivities, frequentPoints); // Use frequentPoints for home-based
        markCommuteActivities(cachedActivities, frequentPoints); // Mark commute activities
        await chainActivities(cachedActivities); // Identify multi-day journeys
        // --- End Point Identification and Activity Marking ---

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
            max_heartrate: activity.max_heartrate,
            is_home_based_circular: activity.is_home_based_circular || false, // Pass the new flag
            is_commute: activity.is_commute || false, // Pass the new flag
            is_multi_day_journey: activity.is_multi_day_journey || false, // Pass the new flag
            journey_id: activity.journey_id || null, // Pass the new journey ID
            end_date: activity.end_date, // Add end_date to clientSideActivities
            // Determine category based on priority: Multi-day > Home-based > Commute > Normal
            activity_category: activity.is_multi_day_journey ? 'Meerdaagse tocht' : 
                               (activity.is_home_based_circular ? 'Thuisrondje' : 
                               (activity.is_commute ? 'Woon-werkverkeer' : 'Gewone activiteit')),
            start_latlng: activity.start_latlng || null, // Ensure start_latlng is always passed
            end_latlng: activity.end_latlng || null // Ensure end_latlng is always passed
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