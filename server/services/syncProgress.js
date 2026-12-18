/**
 * Progress of a running activity sync per athlete (F23.3), in memory. The
 * first sync of a long history takes a while (one Strava request per 200
 * activities); the app polls this to show a progress bar instead of a spinner.
 */
const running = new Map();

function start(athleteId, expected = null) {
    running.set(String(athleteId), { fetched: 0, expected, startedAt: Date.now() });
}

function update(athleteId, fetched) {
    const p = running.get(String(athleteId));
    if (p) p.fetched = fetched;
}

function setExpected(athleteId, expected) {
    const p = running.get(String(athleteId));
    if (p) p.expected = expected;
}

function finish(athleteId) {
    running.delete(String(athleteId));
}

/** `{ active, fetched, expected }`; expected is null when unknown. */
function get(athleteId) {
    const p = running.get(String(athleteId));
    if (!p) return { active: false, fetched: 0, expected: null };
    return { active: true, fetched: p.fetched, expected: p.expected };
}

module.exports = { start, update, setExpected, finish, get };
