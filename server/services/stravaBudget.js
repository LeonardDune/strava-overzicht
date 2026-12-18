/**
 * Budget for background Strava reads (F4.1.7). Strava allows 100 read requests
 * per 15 minutes and 1000 per day; the background fetching of detailed tracks
 * stays below that so the normal sync always has room left.
 *
 * Strava's windows: the 15-minute one resets at :00, :15, :30 and :45, the
 * daily one at midnight UTC. Each Strava response carries the real usage in
 * `X-ReadRateLimit-Usage` ("15min,daily"); that usage, which also counts the
 * normal sync, wins over our own count when it is higher.
 */
const QUARTER_MS = 15 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function createBudget({ per15 = 80, perDay = 900, now = () => Date.now() } = {}) {
    let quarter = -1;
    let day = -1;
    let used15 = 0;
    let usedDay = 0;
    let blockedUntil = 0;

    function roll() {
        const t = now();
        const q = Math.floor(t / QUARTER_MS);
        const d = Math.floor(t / DAY_MS);
        if (q !== quarter) {
            quarter = q;
            used15 = 0;
        }
        if (d !== day) {
            day = d;
            usedDay = 0;
        }
        return t;
    }

    return {
        /** Whether one more request fits now. */
        canSpend() {
            const t = roll();
            return t >= blockedUntil && used15 < per15 && usedDay < perDay;
        },
        /** Count one request. */
        spend() {
            roll();
            used15++;
            usedDay++;
        },
        /** Adopt Strava's own usage count from a response's headers. */
        noteHeaders(headers) {
            const raw = headers && (headers['x-readratelimit-usage'] || headers['x-ratelimit-usage']);
            if (!raw) return;
            const [q, d] = String(raw).split(',').map((n) => parseInt(n, 10));
            roll();
            if (Number.isFinite(q)) used15 = Math.max(used15, q);
            if (Number.isFinite(d)) usedDay = Math.max(usedDay, d);
        },
        /** After a 429: wait for the next window (the next day when the daily limit is spent). */
        block() {
            const t = roll();
            blockedUntil = usedDay >= perDay ? (day + 1) * DAY_MS : (quarter + 1) * QUARTER_MS;
            if (blockedUntil <= t) blockedUntil = (quarter + 1) * QUARTER_MS;
        },
        state() {
            roll();
            return { used15, usedDay, blockedUntil };
        },
    };
}

module.exports = { createBudget, QUARTER_MS, DAY_MS };
