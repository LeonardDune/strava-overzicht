const polyline = require('@mapbox/polyline');
const strava = require('./strava');
const { explorationStats } = require('../utils/exploration');

/**
 * What one new ride added (F24.1b, "kaart na de rit"): squadrats,
 * squadratinhos and max square with and without that ride. Uses the detailed
 * track where it has been fetched, like the scoreboard.
 * @returns {Promise<object|null>} null when the activity is not in the cache.
 */
async function rideSummary(athleteId, activityId) {
    const activities = await strava.readActivitiesWithDetail(athleteId);
    const ride = activities.find((a) => String(a.id) === String(activityId));
    if (!ride) return null;
    const base = {
        activityId: String(ride.id),
        name: ride.name || '',
        type: ride.type || '',
        distance: ride.distance || 0,
        startDate: ride.start_date || null,
    };
    if (!ride.map || !(ride.map.polyline || ride.map.summary_polyline)) return { ...base, before: null, after: null };
    const totals = (list) => explorationStats(list, polyline.decode).totals;
    return {
        ...base,
        before: totals(activities.filter((a) => a !== ride)),
        after: totals(activities),
    };
}

module.exports = { rideSummary };
