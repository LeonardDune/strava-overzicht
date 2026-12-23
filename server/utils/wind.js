/**
 * Wind along a route (EPIC 28 F28.2). Pure functions, no network: the
 * forecast comes from services/weather/openmeteo.js.
 *
 * The route is walked in steps of ~200 m. Each step gets a time (departure +
 * distance ridden / mode speed), the wind at that time, and the wind's
 * component along the direction of travel. From that:
 *
 *   - km head-, tail- and crosswind (angle to the wind ≤ 60°, ≥ 120°, between);
 *   - extra effort compared to a calm day. Riding power goes with
 *     k + (v + h)², with v the riding speed, h the headwind component (negative
 *     for tailwind) and k the share of effort that has nothing to do with air
 *     (rolling resistance, or for runners and walkers most of it). Later steps
 *     weigh a bit heavier than early ones (tired legs), so on a loop
 *     "headwind first, tailwind home" scores better than the reverse.
 */
const { haversineMeters, bearingBetween } = require('./planner');

const STEP_M = 200;

/** Typical speed (km/h) and non-air effort k ((m/s)²) per planner mode. */
const MODE_PROFILE = {
    race: { kmh: 28, k: 15 },
    cycling: { kmh: 22, k: 20 },
    mtb: { kmh: 16, k: 40 },
    run: { kmh: 10, k: 150 },
    hike: { kmh: 4.5, k: 300 },
    walk: { kmh: 5, k: 300 },
};

/** Effort weight at fraction f (0..1) of the ride: 0.8 at the start, 1.2 at the end. */
const fatigue = (f) => 0.8 + 0.4 * f;

const BEAUFORT_MS = [0.3, 1.6, 3.4, 5.5, 8.0, 10.8, 13.9, 17.2, 20.8, 24.5, 28.5, 32.7];

/** Beaufort number (0–12) for a wind speed in m/s. */
function beaufort(ms) {
    let b = 0;
    while (b < BEAUFORT_MS.length && ms >= BEAUFORT_MS[b]) b++;
    return b;
}

/**
 * How much the wind counts in the route choice, by its strength: Bft 2 or
 * less hardly matters (0), Bft 5 and more fully (1), linear in between.
 */
function windFactor(bft) {
    return Math.min(Math.max((bft - 2) / 3, 0), 1);
}

/** Smallest angle between two bearings, 0..180. */
function angleDiff(a, b) {
    return Math.abs(((((a - b) % 360) + 540) % 360) - 180);
}

const DIRS = ['N', 'NO', 'O', 'ZO', 'Z', 'ZW', 'W', 'NW'];

/** Dutch compass abbreviation (N, NO, …) for the direction the wind comes from. */
function windDirLabel(deg) {
    return DIRS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

/**
 * Wind at time t, linearly interpolated between the forecast hours (the
 * direction as a vector, so 350° and 10° average to 0°, not 180°). Outside
 * the forecast the nearest hour is used and `outOfRange` is set.
 * @param {import('../services/weather/openmeteo').WindForecast} f
 * @param {number} t - ms since epoch
 * @returns {{ speed: number, direction: number, gusts: number, outOfRange: boolean }}
 */
function windAt(f, t) {
    const n = f.times.length;
    const at = (i) => ({ speed: f.speed[i], direction: f.direction[i], gusts: f.gusts[i] });
    if (t <= f.times[0]) return { ...at(0), outOfRange: t < f.times[0] - 3600e3 };
    if (t >= f.times[n - 1]) return { ...at(n - 1), outOfRange: t > f.times[n - 1] + 3600e3 };
    let i = 0;
    while (i < n - 2 && f.times[i + 1] <= t) i++;
    const w = (t - f.times[i]) / (f.times[i + 1] - f.times[i]);
    const vec = (j) => {
        const r = (f.direction[j] * Math.PI) / 180;
        return [Math.sin(r) * f.speed[j], Math.cos(r) * f.speed[j]];
    };
    const [x0, y0] = vec(i);
    const [x1, y1] = vec(i + 1);
    const x = x0 + (x1 - x0) * w;
    const y = y0 + (y1 - y0) * w;
    const speed = f.speed[i] + (f.speed[i + 1] - f.speed[i]) * w;
    const direction = x === 0 && y === 0 ? f.direction[i] : ((Math.atan2(x, y) * 180) / Math.PI + 360) % 360;
    const gusts = f.gusts[i] + (f.gusts[i + 1] - f.gusts[i]) * w;
    return { speed, direction, gusts, outOfRange: false };
}

/**
 * Split a line into steps of about `stepM` metres.
 * @param {Array<[number, number]>} coords - [lng, lat]
 * @returns {Array<{ lenM: number, startM: number, heading: number }>}
 */
function stepsAlong(coords, stepM = STEP_M) {
    const steps = [];
    if (!coords || coords.length < 2) return steps;
    let from = coords[0];
    let acc = 0;
    let total = 0;
    for (let i = 1; i < coords.length; i++) {
        const p = coords[i];
        acc += haversineMeters([coords[i - 1][1], coords[i - 1][0]], [p[1], p[0]]);
        if (acc >= stepM || i === coords.length - 1) {
            if (acc > 0) {
                steps.push({ lenM: acc, startM: total, heading: bearingBetween(from, p) });
                total += acc;
            }
            from = p;
            acc = 0;
        }
    }
    return steps;
}

/**
 * Wind on a route.
 * @param {Array<[number, number]>} coords - [lng, lat]
 * @param {import('../services/weather/openmeteo').WindForecast} forecast
 * @param {{ departMs: number, mode?: string }} opts
 * @returns {null | {
 *   effort: number,      // extra effort vs. no wind, as a fraction (0.12 = 12% harder)
 *   headKm: number, tailKm: number, crossKm: number,
 *   outOfRange: boolean, // part of the ride lies outside the forecast
 * }}
 */
function windOnRoute(coords, forecast, { departMs, mode = 'cycling' }) {
    const steps = stepsAlong(coords);
    if (!steps.length || !forecast?.times?.length) return null;
    const prof = MODE_PROFILE[mode] || MODE_PROFILE.cycling;
    const v = prof.kmh / 3.6;
    const totalM = steps.reduce((s, x) => s + x.lenM, 0);
    let cost = 0;
    let calm = 0;
    let head = 0;
    let tail = 0;
    let cross = 0;
    let outOfRange = false;
    for (const s of steps) {
        const midM = s.startM + s.lenM / 2;
        const w = windAt(forecast, departMs + (midM / v) * 1000);
        if (w.outOfRange) outOfRange = true;
        const diff = angleDiff(s.heading, w.direction); // 0 = riding straight into it
        const h = w.speed * Math.cos((diff * Math.PI) / 180);
        const ve = Math.max(v + h, 0);
        const wt = s.lenM * fatigue(midM / totalM);
        cost += wt * (prof.k + ve * ve);
        calm += wt * (prof.k + v * v);
        if (diff <= 60) head += s.lenM;
        else if (diff >= 120) tail += s.lenM;
        else cross += s.lenM;
    }
    const km = (m) => Math.round(m / 100) / 10;
    return { effort: calm > 0 ? cost / calm - 1 : 0, headKm: km(head), tailKm: km(tail), crossKm: km(cross), outOfRange };
}

/**
 * Wind summary at the start for the result screen: speed, gusts, direction
 * and Beaufort at departure.
 */
function windSummary(forecast, departMs) {
    const w = windAt(forecast, departMs);
    return {
        speedMs: Math.round(w.speed * 10) / 10,
        gustMs: Math.round(w.gusts * 10) / 10,
        directionDeg: Math.round(w.direction),
        directionLabel: windDirLabel(w.direction),
        bft: beaufort(w.speed),
        outOfRange: w.outOfRange,
    };
}

module.exports = {
    MODE_PROFILE,
    beaufort,
    windFactor,
    windAt,
    windDirLabel,
    stepsAlong,
    windOnRoute,
    windSummary,
};
