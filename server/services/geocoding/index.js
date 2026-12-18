const photon = require('./photon');
const ors = require('./ors');

/**
 * Pluggable geocoding facade (EPIC 17 F17.1), same pattern as ../routing:
 *
 *   - GEOCODER=photon | ors | auto   (default: auto)
 *   - auto prefers self-hosted Photon when PHOTON_URL is set, else ORS.
 *
 * The other configured engine is a fallback when the primary fails (network,
 * 5xx, timeout). An empty result list is an answer, not a failure.
 */
function preferenceOrder() {
    const choice = (process.env.GEOCODER || 'auto').toLowerCase();
    if (choice === 'ors') return [ors, photon];
    return [photon, ors];
}

function activeEngines() {
    return preferenceOrder().filter((e) => e.isConfigured());
}

function isConfigured() {
    return activeEngines().length > 0;
}

/**
 * @returns {Promise<{results: Array<object>, engine: string}>}
 */
async function search(query, near, limit) {
    const engines = activeEngines();
    if (engines.length === 0) throw new Error('No geocoder is configured.');
    let lastErr;
    for (let i = 0; i < engines.length; i++) {
        try {
            const results = await engines[i].search(query, near, limit);
            return { results, engine: engines[i].id };
        } catch (err) {
            lastErr = err;
            if (i < engines.length - 1) {
                console.warn(`[geocoding] '${engines[i].id}' failed (${err.message}); trying '${engines[i + 1].id}'.`);
            }
        }
    }
    throw lastErr;
}

function engineInfo() {
    const a = activeEngines();
    return { primary: a[0]?.id || null, fallbacks: a.slice(1).map((e) => e.id) };
}

module.exports = { isConfigured, search, engineInfo };
