const axios = require('axios');
const polyline = require('@mapbox/polyline');

/**
 * Valhalla routing engine (self-hosted).
 *
 * Chosen as the primary engine for its per-request costing model, which lets us
 * bias each transport mode toward *safe* infrastructure:
 *   - bicycle: `use_roads` low → prefers segregated cycleways over car roads,
 *     and never routes a bike onto edges where cycling is forbidden. This is the
 *     core fix for the real-world problem where the route sent a bike over
 *     car-only roads while ignoring a parallel cycle path.
 *   - pedestrian: `max_hiking_difficulty` (SAC scale) so mountain hikes may use
 *     genuine mountain trails, while everyday walking stays on easy paths.
 *
 * Valhalla is reached over HTTP at VALHALLA_URL (e.g. http://valhalla:8002).
 * It uses {lat, lon} coordinate order and encodes geometry as polyline6.
 */
const BASE = () => (process.env.VALHALLA_URL || '').replace(/\/+$/, '');

const id = 'valhalla';

// App mode -> Valhalla costing + costing_options. Tuned for safety first, with
// the (race) bike as the primary use case. Swimming is intentionally absent.
const MODE_COSTING = {
    walk: {
        costing: 'pedestrian',
        options: { walking_speed: 5.1, max_hiking_difficulty: 1, use_tracks: 0.3, step_penalty: 5 },
    },
    run: {
        costing: 'pedestrian',
        options: { walking_speed: 9.5, max_hiking_difficulty: 1, use_tracks: 0.2, step_penalty: 10 },
    },
    hike: {
        // Mountain hiking: allow demanding mountain trails (SAC up to 3) and
        // favour tracks/paths. Safety in the mountains means staying on real
        // trails rather than being dumped onto a road.
        costing: 'pedestrian',
        options: { walking_speed: 4.2, max_hiking_difficulty: 3, use_tracks: 0.9, use_hills: 0.5, step_penalty: 0 },
    },
    cycling: {
        // General/hybrid bike: strongly prefer low-stress cycleways.
        costing: 'bicycle',
        options: { bicycle_type: 'Hybrid', use_roads: 0.3, use_hills: 0.5, avoid_bad_surfaces: 0.4 },
    },
    race: {
        // Road bike: needs paved surface, but still prefers cycle infrastructure
        // where a smooth parallel path exists. Avoid rough surfaces strongly.
        costing: 'bicycle',
        options: { bicycle_type: 'Road', use_roads: 0.5, use_hills: 0.5, avoid_bad_surfaces: 0.7 },
    },
    mtb: {
        // Mountain bike: tolerant of rough surfaces, seeks quiet roads/tracks.
        costing: 'bicycle',
        options: { bicycle_type: 'Mountain', use_roads: 0.2, use_hills: 0.7, avoid_bad_surfaces: 0.05 },
    },
};

// "Sfeer"/vibe presets (EPIC 18 stap B). A vibe is orthogonal to the sport mode:
// it nudges the *character* of the roads the router prefers, on top of the mode's
// safety-first base. Overrides are gated per costing type, because an option only
// exists for one costing (e.g. `use_roads` is bicycle-only, `use_tracks`
// pedestrian/bicycle). Unknown/absent keys are simply not merged.
//
// Note on "vlot" (weinig oponthoud): Valhalla has no traffic-signal model, so this
// is an *approximation* — it biases toward through-roads and away from living
// streets/tracks, which tend to have fewer stops, rather than counting junctions.
const VIBE_COSTING = {
    natuur: {
        // Rustig & groen: mijd drukke wegen, gun rustige straten en paden.
        bicycle: { use_roads: 0.1, use_living_streets: 0.8, avoid_bad_surfaces: 0.2 },
        pedestrian: { use_tracks: 0.9, use_living_streets: 0.8 },
    },
    vlak: {
        // Zo min mogelijk klim.
        bicycle: { use_hills: 0.1 },
        pedestrian: { use_hills: 0.1 },
    },
    klimmen: {
        // Zoek de heuvels op.
        bicycle: { use_hills: 0.9 },
        pedestrian: { use_hills: 0.9 },
    },
    vlot: {
        // Doorstroom-benadering: voorkeur voor doorgaande wegen, weg van
        // woonerven/paden. Geen echte stoplicht-telling (zie noot hierboven).
        bicycle: { use_roads: 0.75, use_living_streets: 0.1, use_hills: 0.4 },
        pedestrian: { use_living_streets: 0.1, use_tracks: 0.1 },
    },
};

// Valhalla clamps a location's search radius to its server-side max_radius
// (default 200 m). Keep our per-point snap limits within that.
const MAX_RADIUS_M = 200;

function isConfigured() {
    return !!process.env.VALHALLA_URL;
}

function supportsMode(mode) {
    return !!MODE_COSTING[mode];
}

/**
 * Costing + options for a mode, optionally with a "sfeer"/vibe override merged in.
 * The vibe overrides are gated on the mode's costing type, so only options that
 * exist for that costing are applied.
 * @param {string} mode
 * @param {string} [vibe] - one of VIBE_COSTING's keys; falsy/unknown = no override
 */
function costingFor(mode, vibe) {
    const base = MODE_COSTING[mode];
    if (!base) return null;
    const override = vibe && VIBE_COSTING[vibe] && VIBE_COSTING[vibe][base.costing];
    if (!override) return base;
    return { costing: base.costing, options: { ...base.options, ...override } };
}

function clampRadius(m) {
    return Math.max(0, Math.min(Math.round(m), MAX_RADIUS_M));
}

/**
 * Build Valhalla location objects ({lat, lon, radius?}) from [lng, lat] pairs,
 * honouring the same per-point / uniform snap options the ORS adapter accepts.
 */
function toLocations(coordinates, opts = {}) {
    const last = coordinates.length - 1;
    return coordinates.map(([lng, lat], i) => {
        const loc = { lat, lon: lng };
        const r = opts.radiuses ? opts.radiuses[i] : opts.radiusMeters;
        if (r) loc.radius = clampRadius(r);
        // Per-location preferred direction of travel (degrees, 0=N). At a via point
        // this is the anti-spur lever: it filters the candidate edges to those
        // matching the loop's tangent, so the router can't arrive-and-reverse.
        const h = opts.headings ? opts.headings[i] : null;
        if (h != null) {
            loc.heading = ((Math.round(h) % 360) + 360) % 360;
            if (opts.headingTolerance != null) loc.heading_tolerance = opts.headingTolerance;
        }
        // Mark intermediate points as "through" so the route passes through without
        // stopping (Valhalla keeps the heading through them instead of allowing a
        // U-turn back the way it came).
        if (opts.throughVias && i > 0 && i < last) loc.type = 'through';
        return loc;
    });
}

/** Decode concatenated polyline6 leg shapes into a GeoJSON LineString ([lng,lat]). */
function legsToGeometry(legs) {
    const coords = [];
    for (const leg of legs) {
        const pts = polyline.decode(leg.shape, 6); // [[lat, lng], ...]
        for (const [lat, lng] of pts) {
            const last = coords[coords.length - 1];
            if (last && last[0] === lng && last[1] === lat) continue; // dedupe leg joins
            coords.push([lng, lat]);
        }
    }
    return { type: 'LineString', coordinates: coords };
}

/**
 * Snapped on-road route through the ordered coordinates.
 * @param {Array<[number, number]>} coordinates - [lng, lat] pairs
 * @param {string} mode - app mode (walk/run/hike/cycling/race/mtb)
 * @param {{radiuses?: number[], radiusMeters?: number, excludePolygons?: Array<Array<[number, number]>>}} opts
 * @returns {Promise<{geometry: object, distanceMeters: number, engine: string}>}
 */
async function getRoute(coordinates, mode, opts = {}) {
    const c = costingFor(mode, opts.vibe);
    const body = {
        locations: toLocations(coordinates, opts),
        costing: c.costing,
        costing_options: { [c.costing]: c.options },
        units: 'kilometers',
        directions_type: 'none',
    };
    // Areas the route must not enter: rings of [lon, lat] (the planner's
    // "drukste wegen"). Subject to Valhalla's service_limits on total perimeter
    // and vertex count.
    if (Array.isArray(opts.excludePolygons) && opts.excludePolygons.length) {
        body.exclude_polygons = opts.excludePolygons;
    }
    const res = await axios.post(`${BASE()}/route`, body);
    const trip = res.data.trip;
    return {
        geometry: legsToGeometry(trip.legs),
        distanceMeters: trip.summary.length * 1000,
        engine: id,
    };
}

/**
 * Snap points onto the nearest road usable by the given mode. Valhalla knows the
 * whole road network, so this answers "is there a rideable road near here, and
 * where exactly?" — used to place loop detour points on real roads (including
 * ones the athlete has never ridden) instead of guessing from past activity.
 *
 * @param {Array<[number, number]>} coordinates - [lng, lat] pairs to snap
 * @param {string} mode - app mode
 * @param {{radiuses?: number[], radiusMeters?: number}} opts
 * @returns {Promise<Array<{lat:number,lng:number}|null>>} snapped point per input
 *   ([lat,lng] on the road), or null when no usable road is within range.
 */
async function locate(coordinates, mode, opts = {}) {
    const c = costingFor(mode, opts.vibe);
    const res = await axios.post(`${BASE()}/locate`, {
        locations: toLocations(coordinates, opts),
        costing: c.costing,
        costing_options: { [c.costing]: c.options },
        verbose: true,
    });
    const arr = Array.isArray(res.data) ? res.data : [];
    return coordinates.map((_, i) => {
        const item = arr[i];
        const edges = item && Array.isArray(item.edges) ? item.edges : [];
        const edge = edges.find((e) => e && e.correlated_lat != null && e.correlated_lon != null);
        return edge ? { lat: edge.correlated_lat, lng: edge.correlated_lon } : null;
    });
}

/**
 * Pairwise road distances (metres) between locations.
 * @param {Array<[number, number]>} locations - [lng, lat] pairs
 * @returns {Promise<Array<Array<number|null>>>} distance matrix (null = unreachable)
 */
async function getMatrix(locations, mode) {
    const c = costingFor(mode);
    const locs = toLocations(locations);
    const res = await axios.post(`${BASE()}/sources_to_targets`, {
        sources: locs,
        targets: locs,
        costing: c.costing,
        costing_options: { [c.costing]: c.options },
        units: 'kilometers',
    });
    // sources_to_targets: rows of {distance (km) | null, ...}
    return res.data.sources_to_targets.map((row) =>
        row.map((cell) => (cell && cell.distance != null ? cell.distance * 1000 : null))
    );
}

/**
 * Reachability polygon from a point within a distance budget.
 * @returns {Promise<Array<[number, number]>>} polygon ring as [lng, lat] pairs
 */
async function getIsochrone(center, rangeMeters, mode) {
    const c = costingFor(mode);
    const res = await axios.post(`${BASE()}/isochrone`, {
        locations: [{ lat: center.lat, lon: center.lng }],
        costing: c.costing,
        costing_options: { [c.costing]: c.options },
        contours: [{ distance: rangeMeters / 1000 }],
        polygons: true,
    });
    return res.data.features[0].geometry.coordinates[0];
}

/**
 * Terrain height (m) at each coordinate, from Valhalla's DEM (`/height`).
 * Needs `build_elevation` on the Valhalla container (see
 * docker-compose.valhalla.yml). Points without DEM data come back as null.
 * @param {Array<[number, number]>} coordinates - [lng, lat]
 * @returns {Promise<Array<number|null>>}
 */
async function getElevation(coordinates) {
    const res = await axios.post(`${BASE()}/height`, {
        shape: coordinates.map(([lng, lat]) => ({ lat, lon: lng })),
        range: false,
    });
    const h = Array.isArray(res.data?.height) ? res.data.height : [];
    return coordinates.map((_, i) => (typeof h[i] === 'number' && h[i] > -1000 ? h[i] : null));
}

/** Valhalla error_code 171: no routable edge near a location. */
function isPointNotFound(err) {
    return err?.response?.data?.error_code === 171;
}

/** True when the error is a Valhalla-shaped API error we recognise. */
function isKnownError(err) {
    return typeof err?.response?.data?.error_code === 'number';
}

/** A user-friendly (Dutch) message for a Valhalla routing error, or null if unknown. */
function routingErrorMessage(err) {
    const code = err?.response?.data?.error_code;
    if (code === 171) {
        return 'Een van je punten ligt niet in de buurt van een begaanbare weg voor deze modus. '
            + 'Versleep het punt naar een weg of pad, of kies een ander vervoermiddel.';
    }
    // 170: locations in unconnected regions; 172: one or more locations not found.
    if (code === 170 || code === 172) return 'Er is geen route te vinden tussen je punten met deze modus.';
    // 154/well over the distance limit.
    if (code === 154) return 'De route is te lang voor de routing-service; kies punten dichter bij elkaar.';
    return null;
}

module.exports = {
    id,
    isConfigured,
    supportsMode,
    costingFor,
    toLocations,
    getRoute,
    locate,
    getMatrix,
    getIsochrone,
    getElevation,
    isPointNotFound,
    isKnownError,
    routingErrorMessage,
    MODE_COSTING,
    VIBE_COSTING,
};
