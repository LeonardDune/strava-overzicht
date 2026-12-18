const fs = require('fs/promises');

/**
 * Rounds coordinates to a certain precision to group nearby points.
 * @param {Array<number>} latlng - [latitude, longitude]
 * @param {number} precision - Number of decimal places to round to.
 * @returns {string} - Rounded coordinate string.
 */
function roundCoords(latlng, precision = 3) {
    return `${latlng[0].toFixed(precision)},${latlng[1].toFixed(precision)}`;
}

/**
 * Calculates the distance between two lat/lng points using the Haversine formula.
 * @param {Array<number>} latlng1 - [latitude, longitude] of point 1.
 * @param {Array<number>} latlng2 - [latitude, longitude] of point 2.
 * @returns {number} - Distance in meters.
 */
function geoDistance(latlng1, latlng2) {
    const R = 6371e3; // metres
    const φ1 = latlng1[0] * Math.PI / 180; // φ, λ in radians
    const φ2 = latlng2[0] * Math.PI / 180;
    const Δφ = (latlng2[0] - latlng1[0]) * Math.PI / 180;
    const Δλ = (latlng2[1] - latlng1[1]) * Math.PI / 180;

    const a = Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
              Math.cos(φ1) * Math.cos(φ2) *
              Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    const d = R * c; // in metres
    return d;
}

/**
 * Identifies frequently used start/end points.
 * @param {Array<Object>} activities - List of all activities.
 * @param {number} [threshold=5] - Minimum occurrences for a point to be considered frequent.
 * @param {number} [radius=300] - Radius in meters to group nearby points.
 * @param {Object} fs - Node.js fs/promises module.
 * @param {string} cacheFilePath - Path to the frequent points cache file.
 * @returns {Array<Array<number>>} - List of identified frequent points [lat, lng].
 */
async function identifyFrequentPoints(activities, threshold = 5, radius = 300, fs, cacheFilePath) {
    // Count start/end points per ~110 m grid cell.
    const cellCounts = new Map();
    const addPoint = (latlng) => {
        if (!latlng || latlng.length !== 2) return;
        const key = roundCoords(latlng, 3);
        cellCounts.set(key, (cellCounts.get(key) || 0) + 1);
    };
    activities.forEach(act => {
        addPoint(act.start_latlng);
        addPoint(act.end_latlng);
    });

    // Merge cells within `radius` of each other into one place. Without this a
    // single place (home, work) whose GPS starts fall on both sides of a grid
    // line is split over several cells, each under the threshold, and is never
    // recognised. Busiest cells seed the clusters.
    const cells = Array.from(cellCounts.entries())
        .map(([key, count]) => ({ latlng: key.split(',').map(Number), count }))
        .sort((a, b) => b.count - a.count);
    const clusters = [];
    for (const cell of cells) {
        const cluster = clusters.find(c => geoDistance(c.seed, cell.latlng) <= radius);
        if (cluster) {
            cluster.latSum += cell.latlng[0] * cell.count;
            cluster.lngSum += cell.latlng[1] * cell.count;
            cluster.count += cell.count;
        } else {
            clusters.push({
                seed: cell.latlng,
                latSum: cell.latlng[0] * cell.count,
                lngSum: cell.latlng[1] * cell.count,
                count: cell.count,
            });
        }
    }

    const identifiedPoints = clusters
        .filter(c => c.count >= threshold)
        .map(c => [
            Number((c.latSum / c.count).toFixed(5)),
            Number((c.lngSum / c.count).toFixed(5)),
        ]);

    if (fs && cacheFilePath) {
        try {
            await fs.writeFile(cacheFilePath, JSON.stringify(identifiedPoints, null, 2));
            console.log(`Identified and cached ${identifiedPoints.length} frequent points.`);
        } catch (e) {
            console.error('Error caching frequent points:', e);
        }
    }

    return identifiedPoints;
}

/**
 * Marks activities that are likely home-based and circular.
 * @param {Array<Object>} activities - List of activities.
 * @param {Array<Array<number>>} frequentPoints - List of identified frequent points.
 * @param {number} homeRadius - Radius in meters to check against home points.
 * @param {number} circularThreshold - Max distance between start/end for circular route.
 * @param {Function} geoDistanceFunc - Function to calculate geographical distance.
 */
function markHomeBasedCircularActivities(activities, frequentPoints, homeRadius = 500, circularThreshold = 1000, geoDistanceFunc) {
    activities.forEach(act => {
        act.is_home_based_circular = false; // Default to false
        if (act.start_latlng && act.end_latlng && act.start_latlng.length === 2 && act.end_latlng.length === 2) {
            const isHomeBased = frequentPoints.some(point => 
                geoDistanceFunc(act.start_latlng, point) < homeRadius
            ); // Check against all frequent points for home-based
            const isCircular = geoDistanceFunc(act.start_latlng, act.end_latlng) < circularThreshold;

            if (isHomeBased && isCircular) {
                act.is_home_based_circular = true;
            }
        }
    });
}

/**
 * Local wall-clock time of an activity's start, as a Date whose UTC fields
 * hold the local values (read them with getUTCHours/getUTCDay).
 *
 * Strava's `start_date` is UTC; `start_date_local` is the local time written
 * with a misleading `Z` suffix. Reading `start_date` with getHours() gives the
 * server's time zone (UTC in the container), so in the Netherlands every
 * morning ride shifted one or two hours and rides around the window edges
 * were misclassified.
 * @param {Object} act - Strava activity.
 * @returns {Date|null}
 */
function localStartTime(act) {
    if (act.start_date_local) {
        const d = new Date(act.start_date_local);
        if (!Number.isNaN(d.getTime())) return d;
    }
    if (act.start_date) {
        const d = new Date(act.start_date);
        if (Number.isNaN(d.getTime())) return null;
        const offsetSec = Number.isFinite(act.utc_offset) ? act.utc_offset : 0;
        return new Date(d.getTime() + offsetSec * 1000);
    }
    return null;
}

/**
 * Whether a local start time falls in a commute window: Monday to Friday,
 * starting between 05:00 and 10:59 or between 16:00 and 20:59 local time.
 * @param {Date} local - From localStartTime().
 * @returns {boolean}
 */
function isCommuteTime(local) {
    const day = local.getUTCDay(); // 0 = Sunday … 6 = Saturday
    const hour = local.getUTCHours();
    const isWeekday = day >= 1 && day <= 5;
    const isMorning = hour >= 5 && hour <= 10;
    const isEvening = hour >= 16 && hour <= 20;
    return isWeekday && (isMorning || isEvening);
}

/**
 * Marks activities that are likely commute activities.
 *
 * An activity the athlete marked as commute on Strava (`commute: true`) always
 * counts. Otherwise it counts when it is not a home-based circular ride, starts
 * and ends at two different frequent points at least `minDistance` apart, and
 * starts in a commute window in the activity's own local time.
 * @param {Array<Object>} activities - List of activities.
 * @param {Array<Array<number>>} frequentPoints - List of identified frequent points.
 * @param {number} pointRadius - Radius in meters to check against frequent points.
 * @param {number} minDistance - Minimum distance for a non-circular commute.
 * @param {Function} geoDistanceFunc - Function to calculate geographical distance.
 */
function markCommuteActivities(activities, frequentPoints, pointRadius = 500, minDistance = 2000, geoDistanceFunc = geoDistance) {
    const nearestPointIndex = (latlng) => {
        let best = -1;
        let bestDist = Infinity;
        frequentPoints.forEach((point, i) => {
            const d = geoDistanceFunc(latlng, point);
            if (d < pointRadius && d < bestDist) {
                best = i;
                bestDist = d;
            }
        });
        return best;
    };

    activities.forEach(act => {
        act.is_commute = false;

        if (act.commute === true) {
            act.is_commute = true;
            return;
        }
        if (act.is_home_based_circular) return;

        if (!act.start_latlng || !act.end_latlng || act.start_latlng.length !== 2 || act.end_latlng.length !== 2) return;

        const startPoint = nearestPointIndex(act.start_latlng);
        const endPoint = nearestPointIndex(act.end_latlng);
        if (startPoint === -1 || endPoint === -1 || startPoint === endPoint) return;
        if (geoDistanceFunc(act.start_latlng, act.end_latlng) < minDistance) return;

        const local = localStartTime(act);
        if (local && isCommuteTime(local)) {
            act.is_commute = true;
        }
    });
}

/**
 * Identifies multi-day journeys by chaining activities.
 * @param {Array<Object>} activities - List of activities.
 * @param {number} [chainThreshold=500] - Max distance in meters between end of one activity and start of next to be chained.
 * @param {Object} fs - Node.js fs/promises module.
 * @param {string} cacheFilePath - Path to the chained journeys cache file.
 * @param {Function} geoDistanceFunc - Function to calculate geographical distance.
 * @returns {Array<Array<Object>>} - Array of arrays, where each inner array is a chained journey.
 */
async function chainActivities(activities, chainThreshold = 500, fs, cacheFilePath, geoDistanceFunc) {
    // Filter out home-based circular and commute activities first
    const potentialJourneyActivities = activities.filter(act => 
        !act.is_home_based_circular && !act.is_commute
    ).sort((a, b) => new Date(a.start_date).getTime() - new Date(b.start_date).getTime()); // Sort chronologically

    const journeys = [];
    let currentJourney = [];
    let journeyCounter = 0; // Initialize a counter for unique journey IDs

    for (let i = 0; i < potentialJourneyActivities.length; i++) {
        const currentAct = potentialJourneyActivities[i];

        if (currentJourney.length === 0) {
            currentJourney.push(currentAct);
            continue;
        }

        const lastActInJourney = currentJourney[currentJourney.length - 1];

        // Check if current activity's start is close to last activity's end
        // Also, add a time check to prevent chaining of commute activities that are too close in time
        const timeDiff = new Date(currentAct.start_date).getTime() - new Date(lastActInJourney.end_date).getTime();
        const oneHour = 60 * 60 * 1000; // 1 hour in milliseconds

        if (lastActInJourney.end_latlng && currentAct.start_latlng && 
            geoDistanceFunc(lastActInJourney.end_latlng, currentAct.start_latlng) < chainThreshold &&
            !(lastActInJourney.is_commute && currentAct.is_commute && timeDiff < oneHour)) {
            currentJourney.push(currentAct);
        } else {
            // If not chained, and current journey has more than one activity, save it
            if (currentJourney.length > 1) {
                journeys.push(currentJourney);
            }
            currentJourney = [currentAct]; // Start a new journey
        }
    }

    // Add the last journey if it has more than one activity
    if (currentJourney.length > 1) {
        journeys.push(currentJourney);
    }

    // Mark activities within the main activities array and assign unique journey IDs
    journeys.forEach(journey => {
        journeyCounter++; // Increment for each new journey
        const journeyId = `journey_${journeyCounter}`; // Create a unique ID
        journey.forEach(actInJourney => {
            const originalAct = activities.find(a => a.id === actInJourney.id);
            if (originalAct) {
                originalAct.is_multi_day_journey = true;
                originalAct.journey_id = journeyId; // Assign the unique journey ID
            }
        });
    });

    // Cache chained journeys (optional, for debugging or future use)
    try {
        await fs.writeFile(cacheFilePath, JSON.stringify(journeys.map(j => j.map(a => a.id)), null, 2));
        console.log(`Identified and cached ${journeys.length} chained journeys.`);
    } catch (e) {
        console.error('Error caching chained journeys:', e);
    }

    return journeys;
}

module.exports = {
    roundCoords,
    geoDistance,
    identifyFrequentPoints,
    markHomeBasedCircularActivities,
    markCommuteActivities,
    localStartTime,
    isCommuteTime,
    chainActivities
};
