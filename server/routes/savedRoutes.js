const express = require('express');
const store = require('../services/routes');
const { getSession, updateSession } = require('../services/session');
const { fetchAthlete } = require('../services/strava');

const router = express.Router();

/**
 * Resolve the Strava athlete id for the request, to scope saved routes per user.
 * New logins carry it in the session (from token exchange); older sessions are
 * backfilled once via the Strava profile so nobody has to re-log-in.
 */
async function athleteIdFor(req) {
    if (req.athleteId) return req.athleteId; // resolved by requireAuth
    const session = getSession(req.sessionId);
    if (session?.athlete_id) return session.athlete_id;
    const athlete = await fetchAthlete(req.accessToken);
    if (req.sessionId) updateSession(req.sessionId, { athlete_id: athlete.id });
    return athlete.id;
}

function withUser(handler) {
    return async (req, res) => {
        try {
            const userId = await athleteIdFor(req);
            await handler(req, res, userId);
        } catch (err) {
            console.error('Saved-routes error:', err.response ? err.response.data : err.message);
            res.status(500).json({ error: 'Opgeslagen routes zijn tijdelijk niet beschikbaar.' });
        }
    };
}

// List the user's saved routes (newest first).
router.get('/', withUser(async (req, res, userId) => {
    res.json({ routes: store.listRoutes(userId) });
}));

// Save the current route.
router.post('/', withUser(async (req, res, userId) => {
    const { name, waypoints, geometry } = req.body || {};
    if (!Array.isArray(waypoints) || waypoints.length < 2 || !geometry) {
        return res.status(400).json({ error: 'Route onvolledig: punten en geometrie zijn vereist.' });
    }
    res.status(201).json({ route: store.saveRoute(userId, req.body) });
}));

// Fetch one route (geometry + waypoints) to reopen it.
router.get('/:id', withUser(async (req, res, userId) => {
    const route = store.getRoute(userId, req.params.id);
    if (!route) return res.status(404).json({ error: 'Route niet gevonden.' });
    res.json({ route });
}));

// Rename a route.
router.patch('/:id', withUser(async (req, res, userId) => {
    const name = (req.body || {}).name;
    if (!name || !String(name).trim()) return res.status(400).json({ error: 'Naam ontbreekt.' });
    const route = store.renameRoute(userId, req.params.id, String(name).trim());
    if (!route) return res.status(404).json({ error: 'Route niet gevonden.' });
    res.json({ route });
}));

// Delete a route.
router.delete('/:id', withUser(async (req, res, userId) => {
    if (!store.deleteRoute(userId, req.params.id)) {
        return res.status(404).json({ error: 'Route niet gevonden.' });
    }
    res.json({ ok: true });
}));

module.exports = router;
