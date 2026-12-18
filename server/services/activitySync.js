const strava = require('./strava');
const syncProgress = require('./syncProgress');

/**
 * Keeps an athlete's activity cache in step with Strava.
 *
 * Strava's list endpoint only answers "what started after T", so an
 * incremental fetch never sees activities that were edited (name, type, map),
 * deleted, or uploaded late with an older start time. Hence two modes:
 *
 *  - incremental (default): fetch only activities newer than the newest cached
 *    one and merge them in — cheap, done on every app open;
 *  - full: refetch the whole summary list and replace the cache — catches
 *    edits and deletions. Runs when the cache is empty, when the last full sync
 *    is older than FULL_SYNC_INTERVAL_MS, or on request (`forceFull`). A full
 *    list is ~1 request per 200 activities, well within Strava's rate limits.
 */
const FULL_SYNC_INTERVAL_MS = 24 * 60 * 60 * 1000;

/** Whether a full resync is due, given the stored sync meta. */
function needsFullSync(meta, now, intervalMs = FULL_SYNC_INTERVAL_MS) {
    return !meta || !meta.lastFullSync || now - meta.lastFullSync >= intervalMs;
}

/** Newest first; stable for equal dates. */
function sortNewestFirst(activities) {
    return [...activities].sort((a, b) => new Date(b.start_date) - new Date(a.start_date));
}

/** Cached activities with `fresh` merged in (fresh wins on equal id), newest first. */
function mergeActivities(cached, fresh) {
    const byId = new Map(cached.map((a) => [a.id, a]));
    for (const a of fresh) byId.set(a.id, a);
    return sortNewestFirst([...byId.values()]);
}

/** The fields that matter to the app; a change in any of them counts as a change. */
function fingerprint(a) {
    return [a.id, a.name, a.type, a.distance, a.start_date, a.map ? a.map.summary_polyline : ''].join('|');
}

/** Whether two activity lists differ in membership or in any relevant field. */
function activitiesDiffer(a, b) {
    if (a.length !== b.length) return true;
    const fa = a.map(fingerprint).sort();
    const fb = b.map(fingerprint).sort();
    return fa.some((f, i) => f !== fb[i]);
}

/** Unix seconds of the newest cached start date (0 when the cache is empty). */
function newestStartEpoch(activities) {
    let max = 0;
    for (const a of activities) {
        const t = new Date(a.start_date).getTime();
        if (t > max) max = t;
    }
    return Math.floor(max / 1000);
}

/**
 * Bring the athlete's cache up to date.
 * @param {string} token - valid Strava access token
 * @param {number|string} athleteId
 * @param {{ now?: number, forceFull?: boolean }} [opts]
 * @returns {Promise<{ activities: Array, changed: boolean, full: boolean, stale?: boolean }>}
 *   `changed` says whether the cache content changed (callers invalidate
 *   derived caches then); `stale` is set when Strava could not be reached and
 *   the last cached data is served instead.
 */
async function syncActivities(token, athleteId, { now = Date.now(), forceFull = false } = {}) {
    const cached = await strava.readActivitiesFromCache(athleteId);
    const meta = await strava.readSyncMeta(athleteId);
    const full = forceFull || cached.length === 0 || needsFullSync(meta, now);

    // The first sync of a history can take a while: report progress (F23.3).
    const firstSync = cached.length === 0;
    const onPage = firstSync ? (n) => syncProgress.update(athleteId, n) : undefined;
    if (firstSync) {
        syncProgress.start(athleteId);
        // Estimate in the background; the fetch does not wait for it.
        Promise.resolve(strava.fetchActivityCountEstimate ? strava.fetchActivityCountEstimate(token, athleteId) : null)
            .then((n) => n && syncProgress.setExpected(athleteId, n))
            .catch(() => {});
    }

    let fetched;
    try {
        fetched = full
            ? await strava.fetchAllStravaActivities(token, undefined, onPage)
            : await strava.fetchAllStravaActivities(token, newestStartEpoch(cached));
    } catch (err) {
        if (firstSync) syncProgress.finish(athleteId);
        // Strava down or rate-limited: keep serving what we have.
        if (cached.length > 0) {
            console.warn('Activity sync failed, serving cache:', err.response ? err.response.status : err.message);
            return { activities: sortNewestFirst(cached), changed: false, full, stale: true };
        }
        throw err;
    }

    if (firstSync) syncProgress.finish(athleteId);
    const next = full ? sortNewestFirst(fetched) : mergeActivities(cached, fetched);
    const changed = activitiesDiffer(cached, next);
    // A full sync always writes, also when nothing changed: an athlete without
    // activities then still gets their own (empty) file, so the old shared
    // cache is not read again on every request.
    if (changed || full) await strava.writeActivitiesToCache(athleteId, next);
    if (full) await strava.writeSyncMeta(athleteId, { ...(meta || {}), lastFullSync: now });
    return { activities: next, changed, full };
}

module.exports = {
    FULL_SYNC_INTERVAL_MS,
    needsFullSync,
    mergeActivities,
    activitiesDiffer,
    newestStartEpoch,
    syncActivities,
};
