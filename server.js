require('dotenv').config();
const express = require('express');
const cookieParser = require('cookie-parser');
const fs = require('fs/promises');
const path = require('path');

const statsRoutes = require('./server/routes/stats');
const tilesRoutes = require('./server/routes/tiles');
const maxSquareRoutes = require('./server/routes/maxsquare');
const plannerRoutes = require('./server/routes/planner');
const savedRoutesRoutes = require('./server/routes/savedRoutes');
const geocodeRoutes = require('./server/routes/geocode');
const settingsRoutes = require('./server/routes/settings');
const {
    athleteFile,
    exchangeCodeForToken,
    refreshAccessToken,
    fetchAthlete,
} = require('./server/services/strava');
const { syncActivities } = require('./server/services/activitySync');
const syncProgress = require('./server/services/syncProgress');
const detailSync = require('./server/services/detailSync');
const { createSession, getSession, updateSession, deleteSession, latestSessionPerAthlete, isExpired } = require('./server/services/session');
const { identifyFrequentPoints, markHomeBasedCircularActivities, markCommuteActivities, chainActivities, geoDistance, roundCoords } = require('./server/utils/activityProcessing');

const app = express();
const port = process.env.PORT || 3000;
const isProd = process.env.NODE_ENV === 'production';

// Behind Coolify/Traefik the app is proxied and TLS-terminated; trust the proxy
// so secure cookies and req.secure work.
if (isProd) app.set('trust proxy', 1);

const STRAVA_CLIENT_ID = process.env.STRAVA_CLIENT_ID;
// Overridable for hosting: set REDIRECT_URI=https://<domain>/redirect in prod.
const REDIRECT_URI = process.env.REDIRECT_URI || `http://localhost:${port}/redirect`;
const SID_COOKIE = 'sid';

app.use(cookieParser());
// Route geometries (saved routes, elevation profiles) can run to thousands of
// coordinates — more than express's 100 kB default.
app.use(express.json({ limit: '2mb' }));

// Health check for Coolify / load balancers.
app.get('/healthz', (req, res) => res.json({ ok: true }));

// Serve the built Vite client from 'dist' (run `pnpm build`).
const CLIENT_DIST = path.join(__dirname, 'dist');
// index.html must never be cached: after a deploy it has to point at the new asset hashes.
// Hashed files under /assets never change, so they may be cached for good.
app.use(
    express.static(CLIENT_DIST, {
        setHeaders(res, filePath) {
            if (filePath.endsWith('.html') || filePath.endsWith('sw.js')) res.setHeader('Cache-Control', 'no-cache');
            else if (filePath.includes(`${path.sep}assets${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        },
    })
);
// A missing asset (an old hash after a deploy) is a 404, not index.html: otherwise the
// browser gets HTML as its stylesheet and the page shows without any styling.
app.use('/assets', (req, res) => res.status(404).end());

/**
 * Auth middleware. Reads the session from the httpOnly cookie, transparently
 * refreshes the Strava access token when it is (nearly) expired, and exposes a
 * valid token as req.accessToken and the Strava athlete id as req.athleteId
 * (all per-user data is scoped on it). Responds 401 when there is no usable
 * session.
 */
async function requireAuth(req, res, next) {
    const sid = req.cookies[SID_COOKIE];
    const session = getSession(sid);
    if (!session) {
        return res.status(401).json({ error: 'Not authenticated' });
    }
    try {
        if (isExpired(session.expires_at)) {
            const refreshed = await refreshAccessToken(session.refresh_token);
            updateSession(sid, refreshed);
            req.accessToken = refreshed.access_token;
        } else {
            req.accessToken = session.access_token;
        }
        req.sessionId = sid;
    } catch (err) {
        console.error('Token refresh failed:', err.response ? err.response.data : err.message);
        return res.status(401).json({ error: 'Session expired, please log in again.' });
    }
    try {
        // New logins carry the athlete id from the token exchange; older
        // sessions are backfilled once via the profile (no re-login needed).
        let athleteId = session.athlete_id;
        if (!athleteId) {
            athleteId = (await fetchAthlete(req.accessToken)).id;
            updateSession(sid, { athlete_id: athleteId });
        }
        req.athleteId = athleteId;
    } catch (err) {
        console.error('Could not resolve athlete id:', err.response ? err.response.data : err.message);
        return res.status(502).json({ error: 'Kon je Strava-profiel niet ophalen.' });
    }
    next();
}

// Protected API routes.
app.use('/api/stats', requireAuth, statsRoutes);
app.use('/api/tiles', requireAuth, tilesRoutes);
app.use('/api/maxsquare', requireAuth, maxSquareRoutes);
app.use('/api/plan', requireAuth, plannerRoutes);
app.use('/api/routes', requireAuth, savedRoutesRoutes);
app.use('/api/geocode', requireAuth, geocodeRoutes);
app.use('/api/settings', requireAuth, settingsRoutes);

/**
 * Redirects the user to the Strava authorization page.
 */
app.get('/login', (req, res) => {
    const authUrl = `https://www.strava.com/oauth/authorize?client_id=${STRAVA_CLIENT_ID}&response_type=code&redirect_uri=${REDIRECT_URI}&approval_prompt=force&scope=read,activity:read_all`;
    res.redirect(authUrl);
});

/**
 * Handles the redirect from Strava after authorization. Exchanges the code for
 * tokens, stores them in a server-side session, and sets an httpOnly cookie.
 * No token is ever placed in the URL.
 */
app.get('/redirect', async (req, res) => {
    const { code, error } = req.query;
    if (error) {
        return res.send('An error occurred during authentication.');
    }
    try {
        const tokens = await exchangeCodeForToken(code);
        const sid = createSession(tokens);
        res.cookie(SID_COOKIE, sid, {
            httpOnly: true,
            sameSite: 'lax',
            secure: isProd, // HTTPS-only cookie in production
            maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
        });
        res.redirect('/');
    } catch (err) {
        console.error('Error exchanging auth code:', err.response ? err.response.data : err.message);
        res.send('Failed to authenticate with Strava.');
    }
});

/** Returns the current auth state and athlete profile, or 401 when logged out. */
app.get('/api/me', requireAuth, async (req, res) => {
    try {
        const athlete = await fetchAthlete(req.accessToken);
        res.json({ authenticated: true, athlete });
    } catch (err) {
        console.error('Error fetching athlete profile:', err.response ? err.response.data : err.message);
        res.status(500).json({ error: 'Failed to fetch athlete profile.' });
    }
});

/** Logs out: clears the server-side session and the cookie. */
app.post('/api/logout', (req, res) => {
    deleteSession(req.cookies[SID_COOKIE]);
    res.clearCookie(SID_COOKIE);
    res.json({ authenticated: false });
});

/**
 * GET /api/sync-progress — progress of a running first sync (F23.3):
 * `{ active, fetched, expected }`.
 */
app.get('/api/sync-progress', requireAuth, (req, res) => {
    res.json(syncProgress.get(req.athleteId));
});

/**
 * Serves activities from cache or fetches them from Strava.
 */
app.get('/activities', requireAuth, async (req, res) => {
    const { athleteId } = req;
    const frequentPointsFile = athleteFile(athleteId, 'frequent_points.json');
    const chainedJourneysFile = athleteFile(athleteId, 'chained_journeys.json');

    try {
        // Incremental by default; a full resync (edits + deletions) runs daily
        // or on request with ?full=1.
        const { activities: cachedActivities, changed } = await syncActivities(req.accessToken, athleteId, {
            forceFull: req.query.full === '1',
        });

        if (changed) {
            // Derived per-athlete caches no longer match the history.
            tilesRoutes.invalidateCache(athleteId);
            maxSquareRoutes.invalidateCache(athleteId);
            statsRoutes.invalidateCache(athleteId);
        }
        // Fetch detailed tracks (accurate tiles, F4.1.7) in the background; new rides first.
        detailSync.kick(athleteId, req.accessToken, { onStored: invalidateTileCaches });

        // --- Point Identification and Activity Marking ---
        let frequentPoints = [];
        try {
            const frequentPointsData = await fs.readFile(frequentPointsFile, 'utf8');
            frequentPoints = JSON.parse(frequentPointsData);
        } catch (e) {
            if (e.code !== 'ENOENT') console.warn('Could not load frequent points cache:', e.message);
        }

        if (frequentPoints.length === 0 || changed) {
            frequentPoints = await identifyFrequentPoints(cachedActivities, 5, 300, fs, frequentPointsFile);
        }

        markHomeBasedCircularActivities(cachedActivities, frequentPoints, 500, 1000, geoDistance);
        markCommuteActivities(cachedActivities, frequentPoints, 500, 2000, geoDistance);
        await chainActivities(cachedActivities, 500, fs, chainedJourneysFile, geoDistance);
        // --- End Point Identification and Activity Marking ---

        const clientSideActivities = cachedActivities.map(activity => ({
            id: activity.id,
            name: activity.name,
            type: activity.type,
            polyline: activity.map ? activity.map.summary_polyline : null,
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
app.get('/athlete', requireAuth, async (req, res) => {
    try {
        const athlete = await fetchAthlete(req.accessToken);
        res.json(athlete);
    } catch (err) {
        console.error('Error fetching athlete profile:', err.response ? err.response.data : err.message);
        res.status(500).send('Failed to fetch athlete profile.');
    }
});

// SPA fallback: serve the client for any non-API GET route.
app.get('*', (req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(CLIENT_DIST, 'index.html'));
});

/** Tile-derived caches no longer match once detailed tracks arrived. */
function invalidateTileCaches(athleteId) {
    tilesRoutes.invalidateCache(athleteId);
    maxSquareRoutes.invalidateCache(athleteId);
    statsRoutes.invalidateCache(athleteId); // the exploration scoreboard counts tiles too
}

/** A valid token per athlete with a session, refreshing expired ones. */
async function athleteTokens() {
    const out = [];
    for (const { id, session } of latestSessionPerAthlete()) {
        try {
            let token = session.access_token;
            if (isExpired(session.expires_at)) {
                const refreshed = await refreshAccessToken(session.refresh_token);
                updateSession(id, refreshed);
                token = refreshed.access_token;
            }
            out.push({ athleteId: session.athlete_id, token });
        } catch (err) {
            console.warn(`No token for athlete ${session.athlete_id}:`, err.response ? err.response.status : err.message);
        }
    }
    return out;
}

app.listen(port, () => {
    console.log(`App listening at http://localhost:${port}`);
    if (process.env.DETAIL_SYNC !== 'off') {
        detailSync.startScheduler({ athleteTokens, onStored: invalidateTileCaches });
    }
});