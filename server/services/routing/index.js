const ors = require('./ors');
const valhalla = require('./valhalla');

/**
 * Pluggable routing facade.
 *
 * Exposes one engine-agnostic interface (getRoute / getMatrix / getIsochrone)
 * to the planner and selects the concrete engine at call time:
 *
 *   - ROUTING_ENGINE=valhalla | ors | auto   (default: auto)
 *   - auto prefers self-hosted Valhalla when VALHALLA_URL is set, else ORS.
 *
 * Whichever engine is not primary but is still configured acts as a fallback:
 * if the primary engine fails with a transport/server error (network down,
 * 5xx, unreachable), the request is retried on the fallback. Genuine routing
 * answers from the primary (point-not-found, no-route, too-long) are surfaced
 * as-is — the fallback would only repeat them.
 *
 * Adding a new engine later means dropping in another adapter module with the
 * same shape (id, isConfigured, supportsMode, getRoute, getMatrix,
 * getIsochrone, isPointNotFound, isKnownError, routingErrorMessage) and adding
 * it to ENGINES below.
 */
const ENGINES = { valhalla, ors };

// Coordinate order for engine preference. Both share the same mode set.
function preferenceOrder() {
    const choice = (process.env.ROUTING_ENGINE || 'auto').toLowerCase();
    if (choice === 'ors') return [ors, valhalla];
    if (choice === 'valhalla') return [valhalla, ors];
    return [valhalla, ors]; // auto: prefer self-hosted when configured
}

/** Configured engines in preference order (primary first). */
function activeEngines() {
    return preferenceOrder().filter((e) => e.isConfigured());
}

function primaryEngine() {
    return activeEngines()[0] || null;
}

function isConfigured() {
    return activeEngines().length > 0;
}

/** Modes are identical across engines; use ORS's table as the canonical list. */
function supportsMode(mode) {
    return ors.supportsMode(mode);
}

/**
 * Run `op(engine)` on the primary engine, falling back to the next configured
 * engine only when the failure is a transport/server error (not a genuine
 * routing answer the fallback would just reproduce).
 */
async function withFallback(op) {
    const engines = activeEngines();
    if (engines.length === 0) {
        throw new Error('No routing engine is configured.');
    }
    let lastErr;
    for (let i = 0; i < engines.length; i++) {
        const engine = engines[i];
        try {
            return await op(engine);
        } catch (err) {
            lastErr = err;
            const isLast = i === engines.length - 1;
            // A recognised routing answer (e.g. point-not-found) is authoritative —
            // don't mask it by retrying elsewhere.
            if (engine.isKnownError(err) || isLast) throw err;
            console.warn(
                `[routing] engine '${engine.id}' failed (${err.message}); falling back to '${engines[i + 1].id}'.`
            );
        }
    }
    throw lastErr;
}

function getRoute(coordinates, mode, opts) {
    return withFallback((engine) => engine.getRoute(coordinates, mode, opts));
}

function getMatrix(locations, mode) {
    return withFallback((engine) => engine.getMatrix(locations, mode));
}

/** True when the primary engine can snap points onto the road network. */
function supportsLocate() {
    const p = primaryEngine();
    return !!(p && typeof p.locate === 'function');
}

/**
 * Snap points onto the nearest usable road via the primary engine. Returns an
 * all-null array when no engine supports it (the planner then falls back to a
 * ridden-tiles heuristic).
 */
function locate(coordinates, mode, opts) {
    const p = primaryEngine();
    if (!p || typeof p.locate !== 'function') {
        return Promise.resolve(coordinates.map(() => null));
    }
    return p.locate(coordinates, mode, opts);
}

function getIsochrone(center, rangeMeters, mode) {
    return withFallback((engine) => engine.getIsochrone(center, rangeMeters, mode));
}

/**
 * Terrain height per coordinate. Same engine preference + transport-error
 * fallback as routing; an elevation answer has no "known routing error", so
 * any failure on the primary moves on to the next configured engine.
 * @param {Array<[number, number]>} coordinates - [lng, lat]
 * @returns {Promise<{heights: Array<number|null>, engine: string}>}
 */
async function getElevation(coordinates) {
    const engines = activeEngines().filter((e) => typeof e.getElevation === 'function');
    if (engines.length === 0) throw new Error('No elevation-capable engine is configured.');
    let lastErr;
    for (let i = 0; i < engines.length; i++) {
        try {
            const heights = await engines[i].getElevation(coordinates);
            return { heights, engine: engines[i].id };
        } catch (err) {
            lastErr = err;
            if (i < engines.length - 1) {
                console.warn(`[routing] elevation via '${engines[i].id}' failed (${err.message}); trying '${engines[i + 1].id}'.`);
            }
        }
    }
    throw lastErr;
}

/** True if any engine recognises the error as a "point not routable" case. */
function isPointNotFound(err) {
    return Object.values(ENGINES).some((e) => e.isPointNotFound(err));
}

/** A user-friendly (Dutch) message, trying each engine's error vocabulary. */
function routingErrorMessage(err) {
    for (const e of Object.values(ENGINES)) {
        const msg = e.routingErrorMessage(err);
        if (msg) return msg;
    }
    return 'Routeplanning mislukt (routing-service).';
}

/** Diagnostic: which engine is primary and which are fallbacks. */
function engineInfo() {
    const active = activeEngines();
    return {
        primary: active[0]?.id || null,
        fallbacks: active.slice(1).map((e) => e.id),
    };
}

module.exports = {
    isConfigured,
    supportsMode,
    getRoute,
    supportsLocate,
    locate,
    getMatrix,
    getIsochrone,
    getElevation,
    isPointNotFound,
    routingErrorMessage,
    engineInfo,
    primaryEngine,
};
