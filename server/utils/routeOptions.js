/**
 * Route options (EPIC 27 F27.6): from all routed candidates, pick the best few
 * that are clearly DIFFERENT routes, so the user can choose (Komoot-style).
 *
 * Pure functions, unit-tested without a routing engine.
 */
const path = require('path');
const { bearingBetween } = require('./planner');
const { polylineToTiles } = require(path.join(__dirname, '..', '..', 'shared', 'tiles'));

// Overlap is measured on z17 tiles (~190 m): two lines on the same road share
// tiles, two lines a street apart mostly do not.
const OVERLAP_Z = 17;
// A second option may share at most this much of its length with an option
// already chosen; more and it reads as "the same route with a wiggle".
const MAX_OVERLAP = 0.6;
const MAX_OPTIONS = 3;

/** Set of z17 tile keys a [lng, lat] line passes through. */
function routeCells(coords, z = OVERLAP_Z) {
    return polylineToTiles(
        coords.map(([lng, lat]) => [lat, lng]),
        z
    );
}

/** Share (0..1) of the SHORTER line's tiles that the other line also crosses. */
function overlapShare(a, b) {
    if (!a.size || !b.size) return 0;
    const [small, big] = a.size <= b.size ? [a, b] : [b, a];
    let shared = 0;
    small.forEach((k) => {
        if (big.has(k)) shared++;
    });
    return shared / small.size;
}

/**
 * The best candidate plus up to `max - 1` more that each overlap every option
 * already chosen by at most `maxOverlap`.
 * @template T
 * @param {T[]} ranked - candidates, best first
 * @param {(c: T) => Set<string>} cellsOf - tiles of a candidate (cached by caller)
 * @param {{max?: number, maxOverlap?: number, accept?: (c: T) => boolean}} [opts]
 *   accept = extra gate for options after the first (e.g. distance near target)
 * @returns {T[]}
 */
function pickDistinctOptions(ranked, cellsOf, opts = {}) {
    const max = opts.max ?? MAX_OPTIONS;
    const maxOverlap = opts.maxOverlap ?? MAX_OVERLAP;
    const accept = opts.accept || (() => true);
    const out = [];
    for (const c of ranked) {
        if (out.length >= max) break;
        if (out.length > 0 && !accept(c)) continue;
        const cells = cellsOf(c);
        if (out.every((o) => overlapShare(cellsOf(o), cells) <= maxOverlap)) out.push(c);
    }
    return out;
}

const COMPASS = ['noord', 'noordoost', 'oost', 'zuidoost', 'zuid', 'zuidwest', 'west', 'noordwest'];

/** Dutch compass word for a bearing in degrees. */
function compassWord(deg) {
    const i = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
    return COMPASS[i];
}

/**
 * Which way a route goes from its start: the compass direction from the first
 * vertex to the line's mean position. Null for a line that stays on the spot.
 * @param {Array<[number, number]>} coords - [lng, lat]
 */
function routeDirection(coords) {
    if (!coords || coords.length < 2) return null;
    let sx = 0;
    let sy = 0;
    for (const [lng, lat] of coords) {
        sx += lng;
        sy += lat;
    }
    const mean = [sx / coords.length, sy / coords.length];
    const [lng0, lat0] = coords[0];
    if (Math.abs(mean[0] - lng0) < 1e-6 && Math.abs(mean[1] - lat0) < 1e-6) return null;
    return compassWord(bearingBetween(coords[0], mean));
}

module.exports = {
    routeCells,
    overlapShare,
    pickDistinctOptions,
    compassWord,
    routeDirection,
    MAX_OVERLAP,
    MAX_OPTIONS,
};
