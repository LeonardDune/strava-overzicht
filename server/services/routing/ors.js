const axios = require('axios');

/**
 * OpenRouteService (ORS) routing engine.
 *
 * Cloud-hosted, requires an API key (ORS_API_KEY). Used as the default engine
 * when no self-hosted Valhalla is configured, and as the fallback engine when
 * Valhalla is primary but unreachable.
 *
 * ORS uses [lng, lat] coordinate order and expects the API key in the
 * Authorization header.
 */
const BASE = process.env.ORS_URL || 'https://api.openrouteservice.org';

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

const id = 'ors';

function isConfigured() {
    return !!process.env.ORS_API_KEY;
}

function supportsMode(mode) {
    return !!MODE_PROFILES[mode];
}

function profileFor(mode) {
    return MODE_PROFILES[mode] || null;
}

function headers() {
    return { Authorization: process.env.ORS_API_KEY, 'Content-Type': 'application/json' };
}

/**
 * Reachability polygon from a point within a distance budget.
 * @returns {Promise<Array<[number, number]>>} polygon ring as [lng, lat] pairs
 */
async function getIsochrone(center, rangeMeters, mode) {
    const profile = profileFor(mode);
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
 * @returns {Promise<Array<Array<number|null>>>} distance matrix (null = unreachable)
 */
async function getMatrix(locations, mode) {
    const profile = profileFor(mode);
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
 * @param {string} mode - app mode (walk/run/hike/cycling/race/mtb)
 * @param {{radiuses?: number[], radiusMeters?: number}} opts
 * @returns {Promise<{geometry: object, distanceMeters: number, engine: string}>}
 */
async function getRoute(coordinates, mode, opts = {}) {
    const profile = profileFor(mode);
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
    // Areas to avoid (rings of [lng, lat]), as one GeoJSON MultiPolygon.
    if (Array.isArray(opts.excludePolygons) && opts.excludePolygons.length) {
        body.options = { avoid_polygons: { type: 'MultiPolygon', coordinates: opts.excludePolygons.map((r) => [r]) } };
    }
    const res = await axios.post(`${BASE}/v2/directions/${profile}/geojson`, body, { headers: headers() });
    const feature = res.data.features[0];
    return { geometry: feature.geometry, distanceMeters: feature.properties.summary.distance, engine: id };
}

/**
 * Terrain height (m) at each coordinate via ORS's elevation service
 * (`POST /elevation/line`, max 2000 points per request).
 * @param {Array<[number, number]>} coordinates - [lng, lat]
 * @returns {Promise<Array<number|null>>}
 */
async function getElevation(coordinates) {
    const res = await axios.post(
        `${BASE}/elevation/line`,
        { format_in: 'polyline', format_out: 'polyline', geometry: coordinates },
        { headers: headers() }
    );
    const pts = Array.isArray(res.data?.geometry) ? res.data.geometry : [];
    // ORS returns one [lng, lat, h] per input point, in order.
    return coordinates.map((_, i) => (pts[i] && typeof pts[i][2] === 'number' ? pts[i][2] : null));
}

/** ORS error code 2010: no routable point within the snap radius of a waypoint. */
function isPointNotFound(err) {
    return err?.response?.data?.error?.code === 2010;
}

/** True when the error is an ORS-shaped API error we recognise. */
function isKnownError(err) {
    return typeof err?.response?.data?.error?.code === 'number';
}

/** A user-friendly (Dutch) message for an ORS routing error, or null if unknown. */
function routingErrorMessage(err) {
    const code = err?.response?.data?.error?.code;
    if (code === 2010) {
        return 'Een van je punten ligt niet in de buurt van een begaanbare weg voor deze modus. '
            + 'Versleep het punt naar een weg of pad, of kies een ander vervoermiddel.';
    }
    if (code === 2009) return 'Er is geen route te vinden tussen je punten met deze modus.';
    if (code === 2004) return 'De route is te lang voor de routing-service; kies punten dichter bij elkaar.';
    return null;
}

module.exports = {
    id,
    isConfigured,
    supportsMode,
    profileFor,
    getIsochrone,
    getMatrix,
    getRoute,
    getElevation,
    isPointNotFound,
    isKnownError,
    routingErrorMessage,
    MODE_PROFILES,
};
