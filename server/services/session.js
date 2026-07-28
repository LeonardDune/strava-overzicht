const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');

/**
 * Session store for the Strava tokens, keyed by an opaque session id (carried
 * in an httpOnly cookie). Persisted to a JSON file on DATA_DIR so sessions
 * survive server restarts and redeploys (mount a persistent volume at DATA_DIR
 * in production). Held in memory for fast synchronous reads; every mutation is
 * flushed to disk atomically.
 *
 * Good enough for this single-/few-user app. For multi-instance hosting move to
 * a shared store (SQLite/Redis) behind the same interface.
 */
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', '..');
const STORE_FILE = path.join(DATA_DIR, 'sessions.json');

const sessions = new Map();

// Load persisted sessions once at startup (sync: happens before serving).
try {
    const obj = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
    for (const [id, tokens] of Object.entries(obj)) sessions.set(id, tokens);
} catch (e) {
    if (e.code !== 'ENOENT') console.warn('Could not load session store:', e.message);
}

// Coalesced, atomic flush (write to a temp file, then rename).
let flushing = false;
let dirty = false;
async function flush() {
    if (flushing) {
        dirty = true;
        return;
    }
    flushing = true;
    try {
        const tmp = `${STORE_FILE}.tmp`;
        await fsp.writeFile(tmp, JSON.stringify(Object.fromEntries(sessions)), 'utf8');
        await fsp.rename(tmp, STORE_FILE);
    } catch (e) {
        console.error('Could not persist session store:', e.message);
    } finally {
        flushing = false;
        if (dirty) {
            dirty = false;
            flush();
        }
    }
}

/**
 * @param {{access_token: string, refresh_token: string, expires_at: number}} tokens
 * @returns {string} the new session id
 */
function createSession(tokens) {
    const id = crypto.randomUUID();
    sessions.set(id, { ...tokens });
    flush();
    return id;
}

function getSession(id) {
    return id ? sessions.get(id) : undefined;
}

function updateSession(id, tokens) {
    const existing = sessions.get(id);
    if (existing) {
        sessions.set(id, { ...existing, ...tokens });
        flush();
    }
}

function deleteSession(id) {
    if (id && sessions.delete(id)) flush();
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
