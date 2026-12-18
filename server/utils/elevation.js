/**
 * Elevation-profile helpers (EPIC 17 F17.2).
 *
 * Pure functions, shared by the routing adapters and the /api/plan/elevation
 * endpoint, so they can be unit-tested without a routing engine.
 */
const { haversineMeters } = require('./planner');

// Most engines cap the points per elevation request (ORS: 2000). Downsampling
// to this many points keeps one request per route and is plenty for a chart.
const MAX_PROFILE_POINTS = 500;

// Ignore height wiggles below this (metres) when summing climb/descent. DEM
// data is noisy; without hysteresis a flat polder ride "climbs" hundreds of
// metres. 3 m matches what Komoot/Strava-style summaries report on flat terrain.
const CLIMB_THRESHOLD_M = 3;

/** Cumulative distance (m) along [lng, lat] coordinates. */
function cumulativeDistances(coords) {
    const out = [0];
    for (let i = 1; i < coords.length; i++) {
        const [lng1, lat1] = coords[i - 1];
        const [lng2, lat2] = coords[i];
        out.push(out[i - 1] + haversineMeters([lat1, lng1], [lat2, lng2]));
    }
    return out;
}

/**
 * Evenly-spaced (by distance) subset of a line's vertices, keeping the first
 * and last point. Vertices are reused rather than interpolated, so every
 * returned point lies exactly on the routed line.
 * @param {Array<[number, number]>} coords - [lng, lat]
 * @param {number} [maxPoints]
 */
function downsampleLine(coords, maxPoints = MAX_PROFILE_POINTS) {
    if (!Array.isArray(coords) || coords.length <= maxPoints) return coords || [];
    const dist = cumulativeDistances(coords);
    const total = dist[dist.length - 1];
    if (total === 0) return [coords[0], coords[coords.length - 1]];
    const step = total / (maxPoints - 1);
    const out = [coords[0]];
    let next = step;
    for (let i = 1; i < coords.length - 1; i++) {
        if (dist[i] >= next) {
            out.push(coords[i]);
            next = dist[i] + step;
        }
    }
    out.push(coords[coords.length - 1]);
    return out;
}

/**
 * Fill null heights (DEM gaps, e.g. over water) from the nearest known
 * neighbour. Returns null when no height is known at all.
 */
function fillGaps(heights) {
    const firstKnown = heights.findIndex((h) => typeof h === 'number' && Number.isFinite(h));
    if (firstKnown === -1) return null;
    const out = heights.slice();
    let last = out[firstKnown];
    for (let i = 0; i < out.length; i++) {
        if (typeof out[i] === 'number' && Number.isFinite(out[i])) last = out[i];
        else out[i] = last;
    }
    return out;
}

/**
 * Climb/descent/min/max of a height series, with hysteresis so DEM noise
 * below `threshold` metres doesn't add up.
 * @param {number[]} heights
 */
function profileStats(heights, threshold = CLIMB_THRESHOLD_M) {
    if (!heights || heights.length === 0) return { ascentM: 0, descentM: 0, minM: null, maxM: null };
    let ascent = 0;
    let descent = 0;
    let ref = heights[0];
    let min = heights[0];
    let max = heights[0];
    for (const h of heights) {
        if (h < min) min = h;
        if (h > max) max = h;
        const diff = h - ref;
        if (diff >= threshold) {
            ascent += diff;
            ref = h;
        } else if (diff <= -threshold) {
            descent -= diff;
            ref = h;
        }
    }
    return {
        ascentM: Math.round(ascent),
        descentM: Math.round(descent),
        minM: Math.round(min),
        maxM: Math.round(max),
    };
}

/**
 * Build the API's profile from sampled coordinates and their heights.
 * @param {Array<[number, number]>} coords - [lng, lat]
 * @param {Array<number|null>} heights - one per coordinate
 * @returns {{points: Array<{d:number,h:number,lat:number,lng:number}>, stats: object} | null}
 */
function buildProfile(coords, heights) {
    const filled = fillGaps(heights);
    if (!filled) return null;
    const dist = cumulativeDistances(coords);
    const points = coords.map(([lng, lat], i) => ({
        d: Math.round(dist[i]),
        h: Math.round(filled[i] * 10) / 10,
        lat,
        lng,
    }));
    return { points, stats: profileStats(filled) };
}

module.exports = {
    MAX_PROFILE_POINTS,
    CLIMB_THRESHOLD_M,
    cumulativeDistances,
    downsampleLine,
    fillGaps,
    profileStats,
    buildProfile,
};
