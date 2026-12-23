const crypto = require('crypto');
const { getDb } = require('./db');

/**
 * Per-athlete settings (EPIC 24), so they follow you to every device instead
 * of living in one browser's localStorage:
 *  - home: { lat, lng } or null (F24.3)
 *  - presets: saved planner choices, e.g. "Zaterdagrondje" (F24.2)
 */
const MAX_PRESETS = 20;
const MODES = ['walk', 'run', 'hike', 'cycling', 'race', 'mtb'];
const VIBES = ['standaard', 'natuur', 'vlak', 'klimmen', 'vlot'];

function empty() {
    return { home: null, presets: [] };
}

function getSettings(athleteId) {
    const row = getDb().prepare('SELECT data FROM athlete_settings WHERE athlete_id = ?').get(String(athleteId));
    if (!row) return empty();
    try {
        const d = JSON.parse(row.data);
        return { home: d.home ?? null, presets: Array.isArray(d.presets) ? d.presets : [] };
    } catch {
        return empty();
    }
}

function write(athleteId, settings) {
    getDb()
        .prepare(
            `INSERT INTO athlete_settings (athlete_id, data, updated_at) VALUES (?, ?, ?)
             ON CONFLICT(athlete_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`
        )
        .run(String(athleteId), JSON.stringify(settings), Date.now());
    return settings;
}

/** A valid { lat, lng }, or null for anything else. */
function parseLatLng(v) {
    if (!v || typeof v !== 'object') return null;
    const lat = Number(v.lat);
    const lng = Number(v.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    return { lat, lng };
}

function setHome(athleteId, home) {
    const s = getSettings(athleteId);
    s.home = home === null ? null : parseLatLng(home);
    return write(athleteId, s);
}

/** The planner choices a preset may hold; anything else is dropped. */
function cleanOptions(o) {
    const out = {};
    if (!o || typeof o !== 'object') return out;
    if (MODES.includes(o.mode)) out.mode = o.mode;
    if (VIBES.includes(o.vibe)) out.vibe = o.vibe;
    for (const k of ['roundTrip', 'squadrats', 'preferNewRoads', 'wind']) if (typeof o[k] === 'boolean') out[k] = o[k];
    const km = Number(o.targetKm);
    if (Number.isFinite(km) && km > 0) out.targetKm = Math.min(Math.max(Math.round(km), 5), 200);
    return out;
}

/** Adds a preset; returns it, or null when the name is missing or the list is full. */
function addPreset(athleteId, { name, options, fromHome } = {}) {
    const clean = String(name ?? '').trim().slice(0, 60);
    if (!clean) return null;
    const s = getSettings(athleteId);
    if (s.presets.length >= MAX_PRESETS) return null;
    const preset = { id: crypto.randomUUID(), name: clean, options: cleanOptions(options), fromHome: fromHome === true };
    s.presets.push(preset);
    write(athleteId, s);
    return preset;
}

/**
 * Changes a preset in place (F24.5): a new name, the current planner choices,
 * or "start vanaf thuis". Only the fields given change; the order stays.
 * Returns the updated preset, or null when it does not exist or the name is empty.
 */
function updatePreset(athleteId, id, { name, options, fromHome } = {}) {
    const s = getSettings(athleteId);
    const preset = s.presets.find((p) => p.id === id);
    if (!preset) return null;
    if (name !== undefined) {
        const clean = String(name ?? '').trim().slice(0, 60);
        if (!clean) return null;
        preset.name = clean;
    }
    if (options !== undefined) preset.options = cleanOptions(options);
    if (fromHome !== undefined) preset.fromHome = fromHome === true;
    write(athleteId, s);
    return preset;
}

function deletePreset(athleteId, id) {
    const s = getSettings(athleteId);
    const before = s.presets.length;
    s.presets = s.presets.filter((p) => p.id !== id);
    if (s.presets.length === before) return false;
    write(athleteId, s);
    return true;
}

module.exports = { getSettings, setHome, addPreset, updatePreset, deletePreset, parseLatLng, cleanOptions, MAX_PRESETS };
