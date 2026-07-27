const crypto = require('crypto');

/**
 * In-memory session store keyed by an opaque session id (carried in an httpOnly
 * cookie). Each session holds the Strava access/refresh tokens and the access
 * token's expiry. Good enough for this single-user app; sessions reset on
 * server restart, which simply prompts a re-login. Swap for a persistent store
 * (SQLite/Redis) if multi-instance or durable sessions are ever needed.
 */
const sessions = new Map();

/**
 * @param {{access_token: string, refresh_token: string, expires_at: number}} tokens
 * @returns {string} the new session id
 */
function createSession(tokens) {
    const id = crypto.randomUUID();
    sessions.set(id, { ...tokens });
    return id;
}

function getSession(id) {
    return id ? sessions.get(id) : undefined;
}

function updateSession(id, tokens) {
    const existing = sessions.get(id);
    if (existing) sessions.set(id, { ...existing, ...tokens });
}

function deleteSession(id) {
    if (id) sessions.delete(id);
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

module.exports = { createSession, getSession, updateSession, deleteSession, isExpired };
