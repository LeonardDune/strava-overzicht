const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

/**
 * The app's one SQLite database (P6.5), at `DATA_DIR/app.db` on the same
 * persistent volume the JSON stores used. Opened lazily on first use, so a test
 * can point DATA_DIR at a temp dir before anything touches it.
 *
 * WAL mode: readers never block the writer, and every write is one atomic
 * transaction — no more temp-file-and-rename races.
 *
 * Schema changes are numbered steps in MIGRATIONS; `PRAGMA user_version` holds
 * how many have run. Append new steps, never edit an existing one.
 */
const MIGRATIONS = [
    // 1: sessions and saved routes (formerly sessions.json and routes.json).
    `
    CREATE TABLE sessions (
        id         TEXT PRIMARY KEY,
        data       TEXT NOT NULL,
        updated_at INTEGER NOT NULL
    );
    CREATE TABLE routes (
        id         TEXT PRIMARY KEY,
        athlete_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        data       TEXT NOT NULL
    );
    CREATE INDEX routes_by_athlete ON routes (athlete_id, created_at);
    CREATE TABLE imports (
        name        TEXT PRIMARY KEY,
        imported_at INTEGER NOT NULL
    );
    `,
    // 2: activity caches and sync bookkeeping (formerly athletes/<id>/activities.json and sync.json).
    // `pos` keeps the list order as written; `has_cache` marks that the athlete has their own cache
    // (also when it is empty), so the old shared strava_activities.json is never read for them again.
    `
    CREATE TABLE activities (
        athlete_id TEXT NOT NULL,
        id         TEXT NOT NULL,
        pos        INTEGER NOT NULL,
        data       TEXT NOT NULL,
        PRIMARY KEY (athlete_id, id)
    );
    CREATE INDEX activities_by_pos ON activities (athlete_id, pos);
    CREATE TABLE athlete_state (
        athlete_id TEXT PRIMARY KEY,
        has_cache  INTEGER NOT NULL DEFAULT 0,
        sync_meta  TEXT
    );
    `,
    // 3: detailed tracks for accurate tiles (F4.1.7). detail_status: NULL = not fetched yet,
    // 'ok' = detail_polyline holds the full GPS track, 'none' = Strava has no track for it.
    `
    ALTER TABLE activities ADD COLUMN detail_polyline TEXT;
    ALTER TABLE activities ADD COLUMN detail_status TEXT;
    ALTER TABLE activities ADD COLUMN detail_at INTEGER;
    `,
    // 4: per-athlete settings (EPIC 24): home location and planner presets, as JSON.
    `
    CREATE TABLE athlete_settings (
        athlete_id TEXT PRIMARY KEY,
        data       TEXT NOT NULL,
        updated_at INTEGER NOT NULL
    );
    `,
];

let db = null;

function dataDir() {
    return process.env.DATA_DIR || path.join(__dirname, '..', '..');
}

function migrate(conn) {
    const current = conn.pragma('user_version', { simple: true });
    for (let i = current; i < MIGRATIONS.length; i++) {
        conn.transaction(() => {
            conn.exec(MIGRATIONS[i]);
            conn.pragma(`user_version = ${i + 1}`);
        })();
    }
}

/** The shared connection, opened and migrated on first call. */
function getDb() {
    if (db) return db;
    const dir = dataDir();
    fs.mkdirSync(dir, { recursive: true });
    const conn = new Database(path.join(dir, 'app.db'));
    conn.pragma('journal_mode = WAL');
    conn.pragma('synchronous = NORMAL');
    conn.pragma('busy_timeout = 5000');
    migrate(conn);
    db = conn;
    return db;
}

/**
 * Run `fn` once per database: a one-time import of an old JSON store. The JSON
 * file is only read, never changed or removed, so it stays as a backup. The
 * import is recorded, so a later restart never imports it again (which would
 * bring back sessions or routes deleted since).
 * @param {string} name - Unique name of the import, e.g. 'sessions.json'.
 * @param {(db: import('better-sqlite3').Database) => number} fn - Returns how many rows it imported.
 */
function importOnce(name, fn) {
    const conn = getDb();
    if (conn.prepare('SELECT 1 FROM imports WHERE name = ?').get(name)) return;
    conn.transaction(() => {
        const n = fn(conn);
        conn.prepare('INSERT INTO imports (name, imported_at) VALUES (?, ?)').run(name, Date.now());
        if (n > 0) console.log(`Imported ${n} rows from ${name} into SQLite.`);
    })();
}

/** Parsed JSON file in DATA_DIR, or null when missing or unreadable. */
function readLegacyJson(fileName) {
    try {
        return JSON.parse(fs.readFileSync(path.join(dataDir(), fileName), 'utf8'));
    } catch (e) {
        if (e.code !== 'ENOENT') console.warn(`Could not read ${fileName} for import:`, e.message);
        return null;
    }
}

/** Close the connection (tests; graceful shutdown). */
function closeDb() {
    if (db) {
        db.close();
        db = null;
    }
}

module.exports = { getDb, importOnce, readLegacyJson, closeDb, dataDir };
