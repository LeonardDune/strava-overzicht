const crypto = require('crypto');
const strava = require('./strava');
const session = require('./session');
const athleteTokens = require('./athleteTokens');

/**
 * Strava webhooks (F24.1): new, edited and deleted activities come in on their
 * own, without waiting for the next app open or the daily full sync.
 *
 * Strava POSTs a small event (`object_type`, `aspect_type`, `object_id`,
 * `owner_id`, `subscription_id`) and wants a 200 within two seconds, so events
 * are answered at once and handled afterwards, one at a time per athlete.
 *
 * Anyone can POST to the callback URL, so an event is only a hint: the
 * activity itself is always fetched from Strava with the owner's own token, a
 * create/update is stored only when Strava returns an activity of that owner,
 * and a delete only when Strava confirms the activity is gone (404).
 */

/** Verify token: STRAVA_WEBHOOK_VERIFY_TOKEN, or derived from the client secret. */
function verifyToken() {
    if (process.env.STRAVA_WEBHOOK_VERIFY_TOKEN) return process.env.STRAVA_WEBHOOK_VERIFY_TOKEN;
    const secret = process.env.STRAVA_CLIENT_SECRET || '';
    return crypto.createHash('sha256').update(`webhook:${secret}`).digest('hex').slice(0, 32);
}

/**
 * Public URL Strava should call: STRAVA_WEBHOOK_CALLBACK_URL, else the origin
 * of REDIRECT_URI + `/webhooks/strava`. Null when it is not a public https URL
 * (local development), since Strava cannot reach that.
 */
function callbackUrl(env = process.env) {
    if (env.STRAVA_WEBHOOK_CALLBACK_URL) return env.STRAVA_WEBHOOK_CALLBACK_URL;
    try {
        const u = new URL(env.REDIRECT_URI || '');
        if (u.protocol !== 'https:') return null;
        return `${u.origin}/webhooks/strava`;
    } catch {
        return null;
    }
}

/** The challenge to echo for Strava's GET check, or null when the request is not valid. */
function challengeFor(query, token = verifyToken()) {
    if (!query || query['hub.mode'] !== 'subscribe') return null;
    const given = String(query['hub.verify_token'] || '');
    const a = Buffer.from(given);
    const b = Buffer.from(token);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const challenge = query['hub.challenge'];
    return typeof challenge === 'string' && challenge ? challenge : null;
}

// Subscription id at Strava, once known; events for another id are ignored.
let subscriptionId = null;
function setSubscriptionId(id) {
    subscriptionId = id == null ? null : String(id);
}

// Last change per athlete, for the app to notice new rides while it is open.
const changes = new Map();
/**
 * `{ version, activityId, aspect, summary }` of the athlete's last webhook
 * change; version 0 = none yet. `summary` is what the last new ride added
 * (rideSummary.js), set a little later than the change itself.
 */
function lastChange(athleteId) {
    return changes.get(String(athleteId)) || { version: 0, activityId: null, aspect: null, summary: null };
}

/** Attach the summary of a new ride; bumps the version so an open app picks it up. */
function recordSummary(athleteId, summary) {
    const key = String(athleteId);
    const prev = lastChange(key);
    changes.set(key, { ...prev, version: Math.max(Date.now(), prev.version + 1), summary });
}

// One chain of work per athlete, so events of one athlete never interleave.
const queues = new Map();
function enqueue(athleteId, fn) {
    const key = String(athleteId);
    const run = (queues.get(key) || Promise.resolve()).then(fn, fn);
    const tail = run.catch(() => {});
    queues.set(key, tail);
    tail.then(() => {
        if (queues.get(key) === tail) queues.delete(key);
    });
    return run;
}

const isId = (v) => /^\d+$/.test(String(v));

/**
 * Handle one event. Resolves with what happened (for logs and tests); never
 * rejects for bad input.
 * @param {object} event - Strava's event body
 * @param {{ onChange?: (athleteId, info) => void, budget?: object }} [opts]
 */
async function handleEvent(event, { onChange, budget } = {}) {
    if (!event || typeof event !== 'object') return { ignored: 'no event' };
    const { object_type: type, aspect_type: aspect, object_id: objectId, owner_id: ownerId, updates } = event;
    if (subscriptionId && String(event.subscription_id) !== subscriptionId) return { ignored: 'subscription' };
    if (!isId(ownerId) || !isId(objectId)) return { ignored: 'ids' };

    if (type === 'athlete') {
        // The athlete revoked the app's access: their tokens are dead, drop the sessions.
        if (aspect === 'update' && updates && String(updates.authorized) === 'false') {
            const removed = session.deleteSessionsOfAthlete(ownerId);
            return { deauthorized: true, sessions: removed };
        }
        return { ignored: 'athlete update' };
    }
    if (type !== 'activity' || !['create', 'update', 'delete'].includes(aspect)) return { ignored: 'type' };

    return enqueue(ownerId, async () => {
        // Before the first sync there is nothing to keep up to date: that sync fetches everything.
        if (!strava.hasActivityCache(ownerId)) return { ignored: 'no cache' };
        const token = await athleteTokens.tokenForAthlete(ownerId);
        if (!token) return { ignored: 'no token' };

        let activity = null;
        let gone = false;
        if (budget) budget.spend();
        try {
            const res = await strava.fetchActivity(token, objectId);
            if (budget) budget.noteHeaders(res.headers);
            activity = res.activity;
        } catch (err) {
            const status = err.response && err.response.status;
            if (budget && err.response) budget.noteHeaders(err.response.headers);
            if (status === 404) gone = true;
            else {
                if (status === 429 && budget) budget.block();
                console.warn(`Webhook: could not fetch activity ${objectId}:`, status || err.message);
                return { failed: status || 'error' };
            }
        }

        let outcome;
        if (gone || !activity || !activity.id) {
            outcome = strava.removeActivity(ownerId, objectId) ? 'deleted' : null;
        } else if (String(activity.athlete && activity.athlete.id) !== String(ownerId)) {
            return { ignored: 'owner' };
        } else {
            outcome = strava.upsertActivity(ownerId, activity);
        }
        if (!outcome) return { ignored: 'unchanged' };

        const prev = lastChange(ownerId);
        const info = {
            version: Math.max(Date.now(), prev.version + 1),
            activityId: String(objectId),
            aspect: outcome,
            summary: prev.summary, // the last new ride's card stays until the next one
        };
        changes.set(String(ownerId), info);
        if (onChange) {
            Promise.resolve()
                .then(() => onChange(ownerId, { ...info, token }))
                .catch((e) => console.warn('Webhook follow-up failed:', e.message));
        }
        return { [outcome]: String(objectId) };
    });
}

/**
 * Make sure Strava sends events to this server: list the app's subscription
 * and create one when there is none. Strava allows one per app; one for
 * another URL is left alone (logged), so a second deployment never takes over.
 * @returns {Promise<{ id?: string, status: string }>}
 */
async function ensureSubscription(url = callbackUrl()) {
    if (!url) return { status: 'no public url' };
    if (!process.env.STRAVA_CLIENT_ID || !process.env.STRAVA_CLIENT_SECRET) return { status: 'no credentials' };
    const existing = await strava.listPushSubscriptions();
    const mine = existing.find((s) => s.callback_url === url);
    if (mine) {
        setSubscriptionId(mine.id);
        return { id: String(mine.id), status: 'exists' };
    }
    if (existing.length > 0) {
        console.warn(`Strava webhook: the app already has a subscription for ${existing[0].callback_url}; not replacing it.`);
        return { status: 'other url' };
    }
    const created = await strava.createPushSubscription(url, verifyToken());
    setSubscriptionId(created && created.id);
    return { id: created && String(created.id), status: 'created' };
}

module.exports = {
    verifyToken,
    callbackUrl,
    challengeFor,
    handleEvent,
    ensureSubscription,
    lastChange,
    recordSummary,
    setSubscriptionId,
};
