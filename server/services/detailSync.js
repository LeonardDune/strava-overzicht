const polyline = require('@mapbox/polyline');
const strava = require('./strava');
const { createBudget } = require('./stravaBudget');

/**
 * Background fetching of detailed GPS tracks for accurate tiles (F4.1.7).
 * Summary polylines are simplified, so tiles a ride crossed go missing; the
 * full track from the streams API fixes that. Fetched gradually, newest
 * activities first, within a shared request budget (stravaBudget.js).
 */
const budget = createBudget();
const running = new Set();

/**
 * Fetch tracks for one athlete until the budget or the work runs out.
 * @param {number|string} athleteId
 * @param {string} token - valid Strava access token of that athlete
 * @param {{ budget?: object, onStored?: (athleteId) => void, batch?: number }} [opts]
 * @returns {Promise<{ stored: number, stopped?: string }>}
 */
async function runDetailBatch(athleteId, token, { budget: b = budget, onStored, batch = 100 } = {}) {
    const key = String(athleteId);
    if (running.has(key)) return { stored: 0, stopped: 'busy' };
    running.add(key);
    let stored = 0;
    let stopped;
    try {
        const ids = strava.pendingDetailActivities(athleteId, batch);
        for (const id of ids) {
            if (!b.canSpend()) {
                stopped = 'budget';
                break;
            }
            b.spend();
            try {
                const { latlngs, headers } = await strava.fetchActivityLatLng(token, id);
                b.noteHeaders(headers);
                if (latlngs.length >= 2) strava.storeActivityDetail(athleteId, id, 'ok', polyline.encode(latlngs));
                else strava.storeActivityDetail(athleteId, id, 'none');
                stored++;
            } catch (err) {
                const status = err.response && err.response.status;
                if (err.response) b.noteHeaders(err.response.headers);
                if (status === 429) {
                    b.block();
                    stopped = 'rate-limited';
                    break;
                }
                if (status === 404 || status === 403) {
                    // No track (manual entry) or not visible to us: don't ask again.
                    strava.storeActivityDetail(athleteId, id, 'none');
                    stored++;
                    continue;
                }
                // Token trouble, Strava down or network: stop and retry on a later run.
                console.warn(`Detail fetch stopped for athlete ${athleteId}:`, status || err.message);
                stopped = 'error';
                break;
            }
        }
    } finally {
        running.delete(key);
    }
    if (stored > 0 && onStored) onStored(athleteId);
    return stopped ? { stored, stopped } : { stored };
}

/**
 * Start a run in the background; never throws, never blocks the caller.
 * Used right after a sync, so new rides get their track straight away.
 */
function kick(athleteId, token, opts) {
    runDetailBatch(athleteId, token, opts).catch((e) => console.warn('Detail fetch failed:', e.message));
}

/**
 * Every `intervalMs`, fetch tracks for each athlete with a session.
 * @param {{ intervalMs?: number, athleteTokens: () => Promise<Array<{athleteId, token}>>, onStored?: Function }} opts
 * @returns {() => void} stop function
 */
function startScheduler({ intervalMs = 5 * 60 * 1000, athleteTokens, onStored }) {
    let busy = false;
    const tick = async () => {
        if (busy) return;
        busy = true;
        try {
            for (const { athleteId, token } of await athleteTokens()) {
                if (!budget.canSpend()) break;
                await runDetailBatch(athleteId, token, { onStored });
            }
        } catch (e) {
            console.warn('Detail scheduler run failed:', e.message);
        } finally {
            busy = false;
        }
    };
    const timer = setInterval(tick, intervalMs);
    timer.unref();
    setTimeout(tick, 30 * 1000).unref();
    return () => clearInterval(timer);
}

module.exports = { runDetailBatch, kick, startScheduler, budget };
