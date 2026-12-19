const strava = require('./strava');
const session = require('./session');

/**
 * Valid Strava tokens for background work (detail sync, webhooks), taken from
 * an athlete's most recently used session and refreshed when expired.
 */

async function validToken(id, s) {
    if (!session.isExpired(s.expires_at)) return s.access_token;
    const refreshed = await strava.refreshAccessToken(s.refresh_token);
    session.updateSession(id, refreshed);
    return refreshed.access_token;
}

/** A token per athlete with a session. */
async function allAthleteTokens() {
    const out = [];
    for (const { id, session: s } of session.latestSessionPerAthlete()) {
        try {
            out.push({ athleteId: s.athlete_id, token: await validToken(id, s) });
        } catch (err) {
            console.warn(`No token for athlete ${s.athlete_id}:`, err.response ? err.response.status : err.message);
        }
    }
    return out;
}

/** A token for one athlete, or null when they have no (usable) session. */
async function tokenForAthlete(athleteId) {
    const hit = session.latestSessionPerAthlete().find(({ session: s }) => String(s.athlete_id) === String(athleteId));
    if (!hit) return null;
    try {
        return await validToken(hit.id, hit.session);
    } catch (err) {
        console.warn(`No token for athlete ${athleteId}:`, err.response ? err.response.status : err.message);
        return null;
    }
}

module.exports = { allAthleteTokens, tokenForAthlete };
