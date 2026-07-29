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
async function getRoute(coordinates, profile, opts = {}) {
    const body = { coordinates };
    // Limit how far each waypoint may snap to the road network. Keep this modest:
    // a large radius forces the route onto whatever road is nearest — possibly a
    // car-only road — even when a bike may not use it. `radiuses` is per-point;
    // pass an array to give waypoints and detour tiles different limits.
    if (opts.radiuses) {
        body.radiuses = opts.radiuses;
    } else if (opts.radiusMeters) {
        body.radiuses = coordinates.map(() => opts.radiusMeters);
    }
    const res = await axios.post(`${BASE}/v2/directions/${profile}/geojson`, body, { headers: headers() });
    const feature = res.data.features[0];
    return { geometry: feature.geometry, distanceMeters: feature.properties.summary.distance };
}

/** ORS error code 2010: no routable point within the snap radius of a waypoint. */
function isPointNotFound(err) {
    return err?.response?.data?.error?.code === 2010;
}

/** A user-friendly (Dutch) message for a routing error. */
function routingErrorMessage(err) {
    if (isPointNotFound(err)) {
        return 'Een van je punten ligt niet in de buurt van een begaanbare weg voor deze modus. '
            + 'Versleep het punt naar een weg of pad, of kies een ander vervoermiddel.';
    }
    const code = err?.response?.data?.error?.code;
    if (code === 2009) return 'Er is geen route te vinden tussen je punten met deze modus.';
    if (code === 2004) return 'De route is te lang voor de routing-service; kies punten dichter bij elkaar.';
    return 'Routeplanning mislukt (routing-service).';
}

module.exports = {
    isConfigured,
    profileFor,
    getIsochrone,
    getMatrix,
    getRoute,
    isPointNotFound,
    routingErrorMessage,
    MODE_PROFILES,
};
