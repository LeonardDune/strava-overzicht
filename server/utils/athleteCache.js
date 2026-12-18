/**
 * Helpers for NodeCache instances whose entries are scoped per athlete via a
 * `${athleteId}:` key prefix, so one user's derived data (tiles, max square,
 * stats) is never served to another.
 */

/** Cache key for an athlete-scoped entry. */
function athleteKey(athleteId, name = '') {
    return `${athleteId}:${name}`;
}

/** Drop one athlete's entries, or everything when no athlete is given. */
function invalidateAthlete(cache, athleteId) {
    if (athleteId == null) {
        cache.flushAll();
        return;
    }
    const prefix = `${athleteId}:`;
    cache.del(cache.keys().filter((k) => k.startsWith(prefix)));
}

module.exports = { athleteKey, invalidateAthlete };
