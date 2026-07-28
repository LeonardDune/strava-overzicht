const axios = require('axios');

/**
 * Routing adapter. Currently backed by OpenRouteService (ORS). Kept behind a
 * small interface (isConfigured / getIsochrone / getMatrix / getRoute) so a
 * self-hosted engine (BRouter/OSRM/Valhalla) can be swapped in later without
 * touching the planner.
 *
 * ORS uses [lng, lat] coordinate order and expects the API key in the
 * Authorization header. Reads process.env.ORS_API_KEY (loaded via dotenv).
 */
const BASE = 'https://api.openrouteservice.org';

// App mode -> ORS routing profile. Swimming is intentionally absent: there is
// no routable water network, so it cannot be planned.
const MODE_PROFILES = {
    walk: 'foot-walking',
    run: 'foot-walking',
    hike: 'foot-hiking',
    cycling: 'cycling-regular',
    race: 'cycling-road',
    mtb: 'cycling-mountain',
};

function isConfigured() {
    return !!process.env.ORS_API_KEY;
}

function profileFor(mode) {
    return MODE_PROFILES[mode] || null;
}

function headers() {
    return { Authorization: process.env.ORS_API_KEY, 'Content-Type': 'application/json' };
}

/**
 * Reachability polygon from a point within a distance budget.
 * @returns {Array<[number, number]>} polygon ring as [lng, lat] pairs
 */
async function getIsochrone(center, rangeMeters, profile) {
    const res = await axios.post(
        `${BASE}/v2/isochrones/${profile}`,
        { locations: [[center.lng, center.lat]], range: [rangeMeters], range_type: 'distance' },
        { headers: headers() }
    );
    return res.data.features[0].geometry.coordinates[0];
}

/**
 * Pairwise road distances (metres) between locations.
 * @param {Array<[number, number]>} locations - [lng, lat] pairs
 * @returns {Array<Array<number|null>>} distance matrix (null = unreachable)
 */
async function getMatrix(locations, profile) {
    const res = await axios.post(
        `${BASE}/v2/matrix/${profile}`,
        { locations, metrics: ['distance'], units: 'm' },
        { headers: headers() }
    );
    return res.data.distances;
}

/**
 * Snapped on-road route through the ordered coordinates.
 * @param {Array<[number, number]>} coordinates - [lng, lat] pairs
 * @returns {Promise<{geometry: object, distanceMeters: number}>}
 */
async function getRoute(coordinates, profile) {
    const res = await axios.post(
        `${BASE}/v2/directions/${profile}/geojson`,
        { coordinates },
        { headers: headers() }
    );
    const feature = res.data.features[0];
    return { geometry: feature.geometry, distanceMeters: feature.properties.summary.distance };
}

module.exports = { isConfigured, profileFor, getIsochrone, getMatrix, getRoute, MODE_PROFILES };
