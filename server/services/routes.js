const crypto = require('crypto');
const { getDb, importOnce, readLegacyJson } = require('./db');

/**
 * Saved-route store, keyed by Strava athlete id so each user only sees their
 * own routes. Stored in SQLite (`routes` table, see db.js) on DATA_DIR; the
 * route itself is kept as JSON in `data`.
 *
 * Routes from the old `routes.json` ({ [athleteId]: { [routeId]: route } })
 * are imported once; the file itself is left as it is.
 */
const MAX_PER_USER = 200;

function conn() {
    importOnce('routes.json', (db) => {
        const obj = readLegacyJson('routes.json');
        if (!obj || typeof obj !== 'object') return 0;
        const insert = db.prepare('INSERT OR IGNORE INTO routes (id, athlete_id, created_at, data) VALUES (?, ?, ?, ?)');
        let n = 0;
        for (const [uid, routes] of Object.entries(obj)) {
            for (const route of Object.values(routes || {})) {
                if (!route || !route.id) continue;
                n += insert.run(route.id, String(uid), Number(route.createdAt) || 0, JSON.stringify(route)).changes;
            }
        }
        return n;
    });
    return getDb();
}

/** All of a user's saved routes, newest first (metadata + geometry). */
function listRoutes(userId) {
    return conn()
        .prepare('SELECT data FROM routes WHERE athlete_id = ? ORDER BY created_at DESC, rowid DESC')
        .all(String(userId))
        .map((r) => JSON.parse(r.data));
}

function getRoute(userId, id) {
    const row = conn().prepare('SELECT data FROM routes WHERE athlete_id = ? AND id = ?').get(String(userId), String(id));
    return row ? JSON.parse(row.data) : null;
}

/**
 * Persist a new route. `data` carries name, mode, distanceKm, waypoints,
 * geometry and the planner options; server assigns id/createdAt.
 * @returns {object} the stored route
 */
function saveRoute(userId, data) {
    const db = conn();
    const route = {
        id: crypto.randomUUID(),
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
    const uid = String(userId);
    db.transaction(() => {
        db.prepare('INSERT INTO routes (id, athlete_id, created_at, data) VALUES (?, ?, ?, ?)').run(
            route.id,
            uid,
            route.createdAt,
            JSON.stringify(route)
        );
        // Cap per user: drop the oldest beyond the limit.
        db.prepare(
            `DELETE FROM routes WHERE athlete_id = ? AND id NOT IN (
                SELECT id FROM routes WHERE athlete_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?
            )`
        ).run(uid, uid, MAX_PER_USER);
    })();
    return route;
}

/** Rename a route. @returns {object|null} updated route or null if not found. */
function renameRoute(userId, id, name) {
    const route = getRoute(userId, id);
    if (!route) return null;
    route.name = String(name || route.name).slice(0, 120);
    conn().prepare('UPDATE routes SET data = ? WHERE athlete_id = ? AND id = ?').run(JSON.stringify(route), String(userId), String(id));
    return route;
}

/** @returns {boolean} whether a route was removed. */
function deleteRoute(userId, id) {
    return conn().prepare('DELETE FROM routes WHERE athlete_id = ? AND id = ?').run(String(userId), String(id)).changes > 0;
}

module.exports = { listRoutes, getRoute, saveRoute, renameRoute, deleteRoute };
