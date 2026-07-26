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
    const pointMap = new Map();
    activities.forEach(act => {
        if (act.start_latlng && act.start_latlng.length === 2) {
            const roundedKey = roundCoords(act.start_latlng, 3);
            pointMap.set(roundedKey, (pointMap.get(roundedKey) || 0) + 1);
        }
        if (act.end_latlng && act.end_latlng.length === 2) {
            const roundedKey = roundCoords(act.end_latlng, 3);
            pointMap.set(roundedKey, (pointMap.get(roundedKey) || 0) + 1);
        }
    });

    let identifiedPoints = [];
    for (const [key, count] of pointMap.entries()) {
        if (count >= threshold) {
            const [lat, lng] = key.split(',').map(Number);
            identifiedPoints.push([lat, lng]);
        }
    }

    try {
        await fs.writeFile(cacheFilePath, JSON.stringify(identifiedPoints, null, 2));
        console.log(`Identified and cached ${identifiedPoints.length} frequent points.`);
    } catch (e) {
        console.error('Error caching frequent points:', e);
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
 * Marks activities that are likely commute activities.
 * @param {Array<Object>} activities - List of activities.
 * @param {Array<Array<number>>} frequentPoints - List of identified frequent points.
 * @param {number} pointRadius - Radius in meters to check against frequent points.
 * @param {number} minDistance - Minimum distance for a non-circular commute.
 * @param {Function} geoDistanceFunc - Function to calculate geographical distance.
 */
function markCommuteActivities(activities, frequentPoints, pointRadius = 500, minDistance = 2000, geoDistanceFunc) {
    activities.forEach(act => {
        act.is_commute = false; // Default to false
        if (act.is_home_based_circular) return; // Skip if already marked as home-based circular

        if (act.start_latlng && act.end_latlng && act.start_latlng.length === 2 && act.end_latlng.length === 2) {
            const isStartFrequent = frequentPoints.some(point => geoDistanceFunc(act.start_latlng, point) < pointRadius);
            const isEndFrequent = frequentPoints.some(point => geoDistanceFunc(act.end_latlng, point) < pointRadius);
            const isLinear = geoDistanceFunc(act.start_latlng, act.end_latlng) >= minDistance; // Not circular

            if (isStartFrequent && isEndFrequent && isLinear) {
                const startDate = new Date(act.start_date);
                const hour = startDate.getHours();
                const day = startDate.getDay(); // 0 = Sunday, 1 = Monday, ..., 6 = Saturday

                const isWeekday = day >= 1 && day <= 5; // Monday to Friday
                const isMorningCommute = hour >= 5 && hour <= 10; // 5 AM to 10 AM
                const isEveningCommute = hour >= 16 && hour <= 20; // 4 PM to 8 PM

                if (isWeekday && (isMorningCommute || isEveningCommute)) {
                    act.is_commute = true;
                }
            }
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
    chainActivities
};
