const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');

/**
 * Saved-route store, keyed by Strava athlete id so each user only sees their
 * own routes. Persisted to a JSON file on DATA_DIR (mount a volume there in
 * production) and held in memory for fast synchronous reads; every mutation is
 * flushed to disk atomically (temp file + rename).
 *
 * Shape on disk: { [athleteId]: { [routeId]: route } }. Good enough for a
 * single-/few-user app; for multi-instance hosting move behind a shared DB.
 */
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', '..');
const STORE_FILE = path.join(DATA_DIR, 'routes.json');
const MAX_PER_USER = 200;

/** @type {Map<string, Map<string, object>>} athleteId -> (routeId -> route) */
const byUser = new Map();

try {
    const obj = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
    for (const [uid, routes] of Object.entries(obj)) {
        byUser.set(String(uid), new Map(Object.entries(routes)));
    }
} catch (e) {
    if (e.code !== 'ENOENT') console.warn('Could not load routes store:', e.message);
}

let flushing = false;
let dirty = false;
async function flush() {
    if (flushing) {
        dirty = true;
        return;
    }
    flushing = true;
    try {
        const obj = {};
        for (const [uid, routes] of byUser) obj[uid] = Object.fromEntries(routes);
        const tmp = `${STORE_FILE}.tmp`;
        await fsp.writeFile(tmp, JSON.stringify(obj), 'utf8');
        await fsp.rename(tmp, STORE_FILE);
    } catch (e) {
        console.error('Could not persist routes store:', e.message);
    } finally {
        flushing = false;
        if (dirty) {
            dirty = false;
            flush();
        }
    }
}

function userMap(userId) {
    const key = String(userId);
    let m = byUser.get(key);
    if (!m) {
        m = new Map();
        byUser.set(key, m);
    }
    return m;
}

/** All of a user's saved routes, newest first (metadata + geometry). */
function listRoutes(userId) {
    const m = byUser.get(String(userId));
    if (!m) return [];
    return [...m.values()].sort((a, b) => b.createdAt - a.createdAt);
}

function getRoute(userId, id) {
    return byUser.get(String(userId))?.get(id) || null;
}

/**
 * Persist a new route. `data` carries name, mode, distanceKm, waypoints,
 * geometry and the planner options; server assigns id/createdAt.
 * @returns {object} the stored route
 */
function saveRoute(userId, data) {
    const m = userMap(userId);
    const id = crypto.randomUUID();
    const route = {
        id,
        name: String(data.name || 'Naamloze route').slice(0, 120),
        mode: data.mode || null,
        distanceKm: Number(data.distanceKm) || 0,
        roundTrip: !!data.roundTrip,
        squadrats: !!data.squadrats,
        targetKm: Number(data.targetKm) || 0,
        // Optional, absent on routes saved before F13.4: the planner keeps its current choice then.
        ...(typeof data.preferNewRoads === 'boolean' ? { preferNewRoads: data.preferNewRoads } : {}),
        ...(typeof data.vibe === 'string' ? { vibe: data.vibe.slice(0, 20) } : {}),
        newTileCount: Number(data.newTileCount) || 0,
        waypoints: Array.isArray(data.waypoints) ? data.waypoints : [],
        geometry: data.geometry || null,
        createdAt: Date.now(),
    };
    m.set(id, route);
    // Cap per user: drop the oldest beyond the limit.
    if (m.size > MAX_PER_USER) {
        const oldest = [...m.values()].sort((a, b) => a.createdAt - b.createdAt)[0];
        if (oldest) m.delete(oldest.id);
    }
    flush();
    return route;
}

/** Rename a route. @returns {object|null} updated route or null if not found. */
function renameRoute(userId, id, name) {
    const route = byUser.get(String(userId))?.get(id);
    if (!route) return null;
    route.name = String(name || route.name).slice(0, 120);
    flush();
    return route;
}

/** @returns {boolean} whether a route was removed. */
function deleteRoute(userId, id) {
    const m = byUser.get(String(userId));
    if (m && m.delete(id)) {
        flush();
        return true;
    }
    return false;
}

module.exports = { listRoutes, getRoute, saveRoute, renameRoute, deleteRoute };
