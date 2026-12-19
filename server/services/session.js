const crypto = require('crypto');
const { getDb, importOnce, readLegacyJson } = require('./db');

/**
 * Session store for the Strava tokens, keyed by an opaque session id (carried
 * in an httpOnly cookie). Stored in SQLite (`sessions` table, see db.js) on
 * DATA_DIR, so sessions survive restarts and redeploys.
 *
 * Sessions from the old `sessions.json` are imported once; the file itself is
 * left as it is.
 */
function conn() {
    importOnce('sessions.json', (db) => {
        const obj = readLegacyJson('sessions.json');
        if (!obj || typeof obj !== 'object') return 0;
        const insert = db.prepare('INSERT OR IGNORE INTO sessions (id, data, updated_at) VALUES (?, ?, ?)');
        let n = 0;
        for (const [id, tokens] of Object.entries(obj)) {
            if (tokens && typeof tokens === 'object') n += insert.run(id, JSON.stringify(tokens), Date.now()).changes;
        }
        return n;
    });
    return getDb();
}

/**
 * @param {{access_token: string, refresh_token: string, expires_at: number}} tokens
 * @returns {string} the new session id
 */
function createSession(tokens) {
    const id = crypto.randomUUID();
    conn()
        .prepare('INSERT INTO sessions (id, data, updated_at) VALUES (?, ?, ?)')
        .run(id, JSON.stringify({ ...tokens }), Date.now());
    return id;
}

function getSession(id) {
    if (!id) return undefined;
    const row = conn().prepare('SELECT data FROM sessions WHERE id = ?').get(String(id));
    return row ? JSON.parse(row.data) : undefined;
}

function updateSession(id, tokens) {
    const db = conn();
    db.transaction(() => {
        const existing = getSession(id);
        if (!existing) return;
        db.prepare('UPDATE sessions SET data = ?, updated_at = ? WHERE id = ?').run(
            JSON.stringify({ ...existing, ...tokens }),
            Date.now(),
            String(id)
        );
    })();
}

function deleteSession(id) {
    if (id) conn().prepare('DELETE FROM sessions WHERE id = ?').run(String(id));
}

/**
 * The most recently used session of every athlete, for background work that
 * needs a token (F4.1.7). Sessions without an athlete id are skipped.
 * @returns {Array<{ id: string, session: object }>}
 */
function latestSessionPerAthlete() {
    const seen = new Set();
    const out = [];
    for (const row of conn().prepare('SELECT id, data FROM sessions ORDER BY updated_at DESC').all()) {
        const session = JSON.parse(row.data);
        const aid = session && session.athlete_id;
        if (!aid || seen.has(String(aid))) continue;
        seen.add(String(aid));
        out.push({ id: row.id, session });
    }
    return out;
}

/** Remove every session of an athlete (they revoked the app's access at Strava). */
function deleteSessionsOfAthlete(athleteId) {
    const db = conn();
    let n = 0;
    db.transaction(() => {
        const del = db.prepare('DELETE FROM sessions WHERE id = ?');
        for (const row of db.prepare('SELECT id, data FROM sessions').all()) {
            const s = JSON.parse(row.data);
            if (s && String(s.athlete_id) === String(athleteId)) n += del.run(row.id).changes;
        }
    })();
    return n;
}

/**
 * Whether an access token is expired (or within the safety buffer).
 * @param {number} expiresAt - Unix seconds when the token expires.
 * @param {number} [now] - Unix seconds (defaults to current time).
 * @param {number} [bufferSec] - Refresh this many seconds early.
 */
function isExpired(expiresAt, now = Math.floor(Date.now() / 1000), bufferSec = 60) {
    return !expiresAt || expiresAt - bufferSec <= now;
}

module.exports = { createSession, getSession, updateSession, deleteSession, latestSessionPerAthlete, deleteSessionsOfAthlete, isExpired };
