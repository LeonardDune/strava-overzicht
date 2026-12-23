import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import { createRequire } from 'module';
import polyline from '@mapbox/polyline';

// Integration test for POST /api/plan. It mounts the real router and stubs only
// the two external dependencies (the routing engine and the activity cache) by
// mutating their module exports before the router is required. The routing stub
// models a coastal reality: anything west of the coast is the North Sea and
// cannot be routed, so a naive perpendicular detour would fail — this proves the
// planner snaps its detour anchors onto rideable (ridden) tiles and still hits
// the target distance.

const require = createRequire(import.meta.url);

const SEA_LNG = 4.3; // west of this is the sea: unroutable
function haversine(a, b) {
    // a, b are [lng, lat]
    const R = 6371e3;
    const φ1 = (a[1] * Math.PI) / 180;
    const φ2 = (b[1] * Math.PI) / 180;
    const Δφ = ((b[1] - a[1]) * Math.PI) / 180;
    const Δλ = ((b[0] - a[0]) * Math.PI) / 180;
    const h = Math.sin(Δφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) ** 2;
    return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/** Smallest distance (m) from a {lat,lng} point to any vertex of a [lng,lat] route. */
function minDistToRoute(p, coords) {
    let best = Infinity;
    for (const c of coords) best = Math.min(best, haversine([p.lng, p.lat], c));
    return best;
}

/** Gap (m) between a route's first and last vertex — small ⇒ it closes as a loop. */
function loopGapMeters(coords) {
    return haversine(coords[0], coords[coords.length - 1]);
}

// The athlete's ridden terrain: only a heavily-ridden corridor along the direct
// S→E line (high visit frequency). Everything else on land has roads too (the
// routing engine knows the whole network) but is UNRIDDEN, so "ongereden wegen"
// must route the detours away from this corridor.
function buildActivities() {
    const acts = [];
    for (let k = 0; k < 8; k++) {
        const pts = [];
        for (let t = 0; t <= 1.001; t += 0.05) {
            const lat = 52.05 + (52.11 - 52.05) * t;
            const lng = 4.55 + (4.34 - 4.55) * t;
            pts.push([lat, lng]);
        }
        acts.push({ polyline: polyline.encode(pts) });
    }
    return acts;
}

let server;
let baseUrl;
const activities = buildActivities();

beforeAll(async () => {
    const strava = require('../server/services/strava');
    strava.readActivitiesFromCache = async () => activities;
    strava.readActivitiesWithDetail = async () => activities;

    const routing = require('../server/services/routing');
    routing.isConfigured = () => true;
    routing.supportsMode = () => true;
    routing.isPointNotFound = (e) => !!(e && e.pointNotFound);
    routing.routingErrorMessage = (e) => (e && e.message) || 'routing error';
    // The engine knows the whole road network: every point on land (east of the
    // coast) snaps to a road; the sea snaps to nothing.
    routing.supportsLocate = () => true;
    routing.locate = async (coords) =>
        coords.map((c) => (c[0] < SEA_LNG ? null : { lat: c[1], lng: c[0] }));
    // The engine routes straight-ish roads through the given control points and
    // returns a densified polyline. Any control point in the sea (west of the
    // coast) is unroutable, so the planner must keep its generated loop points on
    // land. (Headings/through are honoured shape-wise by a real engine; the mock
    // just routes the points it is given — it can't model road-smoothing, so the
    // spur-freeness of the real geometry is checked by the unit tests + the live
    // heading probe, not here.)
    routing.getRoute = async (coords) => {
        for (const c of coords) {
            if (c[0] < SEA_LNG) {
                const e = new Error('point not found (sea)');
                e.pointNotFound = true;
                throw e;
            }
        }
        let m = 0;
        for (let i = 1; i < coords.length; i++) m += haversine(coords[i - 1], coords[i]);
        // Densify like a real engine returns (a road-following polyline), so
        // tile-crossing stats reflect route *length*, not the number of waypoints.
        const dense = [coords[0]];
        for (let i = 1; i < coords.length; i++) {
            const [x0, y0] = coords[i - 1];
            const [x1, y1] = coords[i];
            const steps = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / 0.004));
            for (let s = 1; s <= steps; s++) dense.push([x0 + ((x1 - x0) * s) / steps, y0 + ((y1 - y0) * s) / steps]);
        }
        return {
            distanceMeters: m * 1.25, // road detour factor
            geometry: { type: 'LineString', coordinates: dense },
            engine: 'valhalla',
        };
    };

    // Flat polder with one hill east of 4.5°: lets option scores carry climbing.
    routing.getElevation = async (coords) => ({
        heights: coords.map((c) => (c[0] > 4.5 ? 20 + 40 * Math.sin((c[1] - 52) * 200) ** 2 : 0)),
        engine: 'valhalla',
    });

    // Require the router only AFTER the stubs are in place (it destructures
    // readActivitiesFromCache at import time).
    const router = require('../server/routes/planner');
    const app = express();
    app.use(express.json());
    app.use('/api/plan', router);
    await new Promise((resolve) => {
        server = app.listen(0, resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
});

afterAll(() => {
    if (server) server.close();
});

async function plan(body) {
    const res = await fetch(`${baseUrl}/api/plan`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
    });
    return { status: res.status, json: await res.json() };
}

const S = { lat: 52.05, lng: 4.55 }; // Benthuizen-ish (inland)
const E = { lat: 52.11, lng: 4.34 }; // near the coast (Wassenaar edge), still rideable

describe('POST /api/plan — distance-first loop', () => {
    it('hits a 100 km round trip within ±5% even when the coast blocks naive detours', async () => {
        const { status, json } = await plan({
            points: [S, E],
            mode: 'cycling',
            roundTrip: true,
            squadrats: true,
            preferNewRoads: true,
            targetKm: 100,
            debug: true,
        });
        expect(status).toBe(200);
        expect(json.route).toBeTruthy();
        // The bare base route (S→E→S) is ~40 km; the loop must grow it to ~100.
        expect(json.stats.distanceKm).toBeGreaterThan(94.9);
        expect(json.stats.distanceKm).toBeLessThan(105.1);
        expect(json.warnings).toEqual([]);
        expect(json.stats.insertedCount).toBeGreaterThan(0);
        // Two distinct placed points → the loop is built by inflating through them.
        expect(json.debug.branch).toBe('roundtrip-inflate');
        expect(json.debug.routingCalls).toBeLessThanOrEqual(32);
        expect(json.debug.chosenNewTiles).toBe(json.stats.newTileCount);
        // It honours the user's points: the route passes through both S and E …
        expect(minDistToRoute(S, json.route.geometry.coordinates)).toBeLessThan(300);
        expect(minDistToRoute(E, json.route.geometry.coordinates)).toBeLessThan(300);
        // … and closes as a real loop (ends back at the start).
        expect(loopGapMeters(json.route.geometry.coordinates)).toBeLessThan(300);
        // The corridor was ridden ~8×; the loop is aimed at unridden terrain, so its
        // average visit frequency stays far below.
        expect(json.stats.avgVisitFreq).toBeLessThan(2);
        expect(json.stats.newTileCount).toBeGreaterThan(10);
    });

    it('hits a 60 km round trip within ±5%', async () => {
        const { json } = await plan({
            points: [S, E],
            mode: 'cycling',
            roundTrip: true,
            squadrats: false,
            preferNewRoads: true,
            targetKm: 60,
        });
        expect(json.stats.distanceKm).toBeGreaterThan(56.9);
        expect(json.stats.distanceKm).toBeLessThan(63.1);
        expect(json.warnings).toEqual([]);
        expect(loopGapMeters(json.route.geometry.coordinates)).toBeLessThan(300);
    });

    it('round trip from a single spot (begin ≈ eind) builds a CIRCLE loop', async () => {
        const S2 = { lat: S.lat + 0.0003, lng: S.lng }; // ~33 m from S → dedupes to one anchor
        const { status, json } = await plan({
            points: [S, S2],
            mode: 'cycling',
            roundTrip: true,
            squadrats: false,
            preferNewRoads: true,
            targetKm: 80,
            debug: true,
        });
        expect(status).toBe(200);
        expect(json.debug.branch).toBe('roundtrip-circle');
        // Two distinct directions are swept within the routing budget.
        expect(json.debug.routingCalls).toBeLessThanOrEqual(32);
        expect(json.debug.candidates).toBeGreaterThan(8);
        expect(json.debug.candidatesInBand).toBeGreaterThan(0);
        expect(json.stats.distanceKm).toBeGreaterThan(75.9);
        expect(json.stats.distanceKm).toBeLessThan(84.1);
        expect(loopGapMeters(json.route.geometry.coordinates)).toBeLessThan(300);
    });

    it('round trip with begin and eind a few hundred metres apart is a circle, not a figure eight', async () => {
        const near = { lat: S.lat + 0.0018, lng: S.lng }; // ~200 m north of S
        const { status, json } = await plan({
            points: [S, near],
            mode: 'cycling',
            roundTrip: true,
            squadrats: true,
            preferNewRoads: true,
            targetKm: 50,
            debug: true,
        });
        expect(status).toBe(200);
        expect(json.debug.branch).toBe('roundtrip-circle');
        expect(json.debug.mergedNearStart).toBe(true);
        expect(loopGapMeters(json.route.geometry.coordinates)).toBeLessThan(300);
    });

    it('a round trip needs only a start point', async () => {
        const { status, json } = await plan({
            points: [S],
            mode: 'cycling',
            roundTrip: true,
            squadrats: false,
            preferNewRoads: true,
            targetKm: 50,
            debug: true,
        });
        expect(status).toBe(200);
        expect(json.debug.branch).toBe('roundtrip-circle');
        expect(json.stats.distanceKm).toBeGreaterThan(47.4);
        expect(json.stats.distanceKm).toBeLessThan(52.6);
        expect(loopGapMeters(json.route.geometry.coordinates)).toBeLessThan(300);
    });

    it('one start point is not enough for a one-way ride or a round trip without distance', async () => {
        expect((await plan({ points: [S], mode: 'cycling', roundTrip: false, targetKm: 50 })).status).toBe(400);
        expect((await plan({ points: [S], mode: 'cycling', roundTrip: true, targetKm: 0 })).status).toBe(400);
    });

    it('keeps a real second point (far from the start) in a round trip', async () => {
        const { json } = await plan({
            points: [S, { lat: S.lat + 0.03, lng: S.lng }], // ~3.3 km: more than 3% of 50 km
            mode: 'cycling',
            roundTrip: true,
            squadrats: false,
            preferNewRoads: true,
            targetKm: 50,
            debug: true,
        });
        expect(json.debug.branch).toBe('roundtrip-inflate');
    });

    it('one-way (no round trip): hits the target and passes through both points', async () => {
        const { status, json } = await plan({
            points: [S, E],
            mode: 'cycling',
            roundTrip: false,
            squadrats: true,
            preferNewRoads: true,
            targetKm: 45,
        });
        expect(status).toBe(200);
        expect(json.route).toBeTruthy();
        expect(json.stats.distanceKm).toBeGreaterThan(42.7);
        expect(json.stats.distanceKm).toBeLessThan(47.3);
        expect(minDistToRoute(S, json.route.geometry.coordinates)).toBeLessThan(300);
        expect(minDistToRoute(E, json.route.geometry.coordinates)).toBeLessThan(300);
        // Open route: it does NOT return to the start.
        expect(loopGapMeters(json.route.geometry.coordinates)).toBeGreaterThan(1000);
        expect(json.stats.avgVisitFreq).toBeLessThan(2);
    });

    it('does not grow the route when no distance goal is set', async () => {
        const { json } = await plan({
            points: [S, E],
            mode: 'cycling',
            roundTrip: true,
            squadrats: false,
            preferNewRoads: false,
            targetKm: 0,
        });
        // Just the base loop through the points, no detours.
        expect(json.stats.insertedCount).toBe(0);
        expect(json.stats.distanceKm).toBeLessThan(60);
    });

    it('degrades to the base route with a warning (not a 502) when loop shapes fail', async () => {
        // The base route (S→E→S, 3 points) succeeds, but every generated loop shape
        // (more points) makes the engine throw a non-"point-not-found" error. The
        // request must still return 200 with the base route + a warning.
        const routing = require('../server/services/routing');
        const real = routing.getRoute;
        routing.getRoute = async (coords, mode, opts) => {
            if (coords.length > 3) throw new Error('engine boom (unconnected region)');
            return real(coords, mode, opts);
        };
        try {
            const { status, json } = await plan({
                points: [S, E],
                mode: 'cycling',
                roundTrip: true,
                squadrats: true,
                preferNewRoads: true,
                targetKm: 100,
            });
            expect(status).toBe(200);
            expect(json.route).toBeTruthy();
            expect(json.stats.insertedCount).toBe(0); // no loop could be built
            expect(json.warnings.length).toBeGreaterThan(0);
        } finally {
            routing.getRoute = real;
        }
    });

    it('adds a candidate that avoids your most-ridden roads (ongereden wegen)', async () => {
        const routing = require('../server/services/routing');
        const real = routing.getRoute;
        const seen = [];
        routing.getRoute = async (coords, mode, opts) => {
            if (opts && opts.excludePolygons) seen.push(opts.excludePolygons);
            return real(coords, mode, opts);
        };
        try {
            const { status, json } = await plan({
                points: [S, E],
                mode: 'cycling',
                roundTrip: true,
                squadrats: false,
                preferNewRoads: true,
                targetKm: 100,
                debug: true,
            });
            expect(status).toBe(200);
            // The S→E corridor was ridden 8×: its z17 tiles are hot and get excluded …
            expect(json.debug.hotTilesExcluded).toBeGreaterThan(0);
            expect(json.debug.hotPerimeterM).toBeLessThanOrEqual(10000);
            expect(seen.length).toBeGreaterThan(0);
            // … but never around the user's own points.
            for (const ring of seen[0]) {
                for (const p of [S, E]) {
                    const lngs = ring.map((c) => c[0]);
                    const lats = ring.map((c) => c[1]);
                    const inside = p.lng >= Math.min(...lngs) && p.lng <= Math.max(...lngs) && p.lat >= Math.min(...lats) && p.lat <= Math.max(...lats);
                    expect(inside).toBe(false);
                }
            }
            expect(json.debug.routingCalls).toBeLessThanOrEqual(32);
        } finally {
            routing.getRoute = real;
        }
    });

    it('does not exclude anything without the ongereden-wegen goal', async () => {
        const { json } = await plan({
            points: [S, E],
            mode: 'cycling',
            roundTrip: true,
            squadrats: true,
            preferNewRoads: false,
            targetKm: 100,
            debug: true,
        });
        expect(json.debug.hotTilesExcluded).toBe(0);
    });

    it('tile targets touch the tile at the cheapest road point and skip unreachable tiles', async () => {
        const { lngLatToTile, tileCenter } = require('../shared/tiles');
        const land = lngLatToTile(52.08, 4.45, 14);
        const sea = lngLatToTile(52.08, 4.2, 14); // west of the coast: no road
        const lc = tileCenter(land.x, land.y, 14);
        const sc = tileCenter(sea.x, sea.y, 14);
        const { status, json } = await plan({
            points: [S, { ...lc, tile: `${land.x},${land.y}` }, { ...sc, tile: `${sea.x},${sea.y}` }, E],
            mode: 'cycling',
            roundTrip: false,
            squadrats: true,
            targetKm: 0,
        });
        expect(status).toBe(200);
        expect(json.resolvedPoints).toHaveLength(4);
        expect(json.resolvedPoints[2]).toBeNull(); // sea tile skipped …
        expect(json.warnings.join(' ')).toMatch(/geen berijdbare weg/);
        const r = json.resolvedPoints[1];
        // … land tile entered inside the tile, but not at its centre.
        expect(lngLatToTile(r.lat, r.lng, 14)).toEqual(land);
        expect(r.lat !== lc.lat || r.lng !== lc.lng).toBe(true);
    });

    it('tries tile pickups along the loop when squadrats is on', async () => {
        const { json } = await plan({
            points: [S, E],
            mode: 'cycling',
            roundTrip: true,
            squadrats: true,
            preferNewRoads: false,
            targetKm: 100,
            debug: true,
        });
        expect(json.debug.pickupCandidates).toBeGreaterThan(0);
        expect(json.stats.distanceKm).toBeGreaterThan(94.9);
        expect(json.stats.distanceKm).toBeLessThan(105.1);
    });

    it('round trip through intermediate waypoints visits them all and hits the target', async () => {
        // Start + two intermediate points + end, all inland (east of the coast), for a
        // round trip. The loop must pass through every placed point AND grow to the
        // target — the failure mode this guards against is returning a raw over-long
        // route through the points (with per-waypoint spurs) instead of a controlled,
        // headed loop.
        const W1 = { lat: 52.12, lng: 4.55 };
        const W2 = { lat: 52.09, lng: 4.70 };
        const Eend = { lat: 52.05, lng: 4.66 };
        const { status, json } = await plan({
            points: [S, W1, W2, Eend],
            mode: 'cycling',
            roundTrip: true,
            squadrats: true,
            preferNewRoads: true,
            targetKm: 70,
            debug: true,
        });
        expect(status).toBe(200);
        expect(json.debug.branch).toBe('roundtrip-inflate');
        expect(json.stats.distanceKm).toBeGreaterThan(66.4);
        expect(json.stats.distanceKm).toBeLessThan(73.6);
        for (const p of [S, W1, W2, Eend]) {
            expect(minDistToRoute(p, json.route.geometry.coordinates)).toBeLessThan(400);
        }
        expect(loopGapMeters(json.route.geometry.coordinates)).toBeLessThan(400);
    });
});

describe('POST /api/plan — route options (F27.6)', () => {
    it('returns the chosen route first plus clearly different alternatives with scores', async () => {
        const { status, json } = await plan({
            points: [S],
            mode: 'cycling',
            roundTrip: true,
            squadrats: true,
            preferNewRoads: true,
            targetKm: 60,
        });
        expect(status).toBe(200);
        expect(Array.isArray(json.options)).toBe(true);
        expect(json.options.length).toBeGreaterThanOrEqual(2);
        expect(json.options.length).toBeLessThanOrEqual(3);
        // Option 1 is exactly the route the planner chose.
        expect(json.options[0].geometry).toEqual(json.route.geometry);
        expect(json.options[0].stats.newTileCount).toBe(json.stats.newTileCount);
        for (const o of json.options) {
            expect(o.stats.distanceKm).toBeGreaterThan(60 * 0.9 - 0.1);
            expect(o.stats.distanceKm).toBeLessThan(60 * 1.1 + 0.1);
            expect(typeof o.stats.deviationPct).toBe('number');
            expect(o.stats.unriddenPct).toBeGreaterThanOrEqual(0);
            expect(o.stats.unriddenPct).toBeLessThanOrEqual(100);
            expect(typeof o.stats.detours).toBe('number');
            expect(typeof o.stats.ascentM).toBe('number');
            expect(typeof o.direction).toBe('string');
            expect(o.newTiles.length).toBe(o.stats.newTileCount);
        }
        // Different routes: no two options are the same geometry.
        const keys = new Set(json.options.map((o) => JSON.stringify(o.geometry.coordinates)));
        expect(keys.size).toBe(json.options.length);
    });

    it('a plain A→B without a distance goal has one option', async () => {
        const { json } = await plan({ points: [S, E], mode: 'cycling', roundTrip: false, squadrats: false, targetKm: 0 });
        expect(json.options).toHaveLength(1);
        expect(json.options[0].geometry).toEqual(json.route.geometry);
        expect(json.options[0].stats.deviationPct).toBeUndefined();
    });
});

describe('POST /api/plan — meewind (EPIC 28)', () => {
    const weather = require('../server/services/weather/openmeteo');
    const origForecast = weather.getWindForecast;
    const H = 3600e3;
    /** A steady wind for the next day. */
    const steadyWind = (speed, direction) => async () => {
        const t0 = Math.floor(Date.now() / H) * H - H;
        const f = { times: [], speed: [], direction: [], gusts: [], lat: S.lat, lng: S.lng };
        for (let i = 0; i < 30; i++) {
            f.times.push(t0 + i * H);
            f.speed.push(speed);
            f.direction.push(direction);
            f.gusts.push(speed * 1.6);
        }
        return f;
    };
    afterAll(() => {
        weather.getWindForecast = origForecast;
    });

    it('weighs the wind, tries loops reversed and reports wind per option', async () => {
        weather.getWindForecast = steadyWind(8, 225);
        const { status, json } = await plan({
            points: [S],
            mode: 'cycling',
            roundTrip: true,
            squadrats: true,
            preferNewRoads: true,
            targetKm: 60,
            wind: true,
            debug: true,
        });
        expect(status).toBe(200);
        expect(json.warnings).toEqual([]);
        expect(json.wind).toMatchObject({ directionLabel: 'ZW', bft: 5, source: 'Open-Meteo' });
        expect(typeof json.wind.departAt).toBe('string');
        expect(json.debug.reversedCandidates).toBeGreaterThan(0);
        expect(json.debug.routingCalls).toBeLessThanOrEqual(32 + 2);
        expect(typeof json.debug.chosenWindEffortPct).toBe('number');
        for (const o of json.options) {
            const w = o.stats.wind;
            expect(w).toBeTruthy();
            expect(w.headKm + w.tailKm + w.crossKm).toBeGreaterThan(o.stats.distanceKm / 1.25 - 1);
            expect(typeof w.effortPct).toBe('number');
        }
    });

    it('plans without wind, with a warning, when the forecast fails', async () => {
        weather.getWindForecast = async () => {
            throw new Error('offline');
        };
        const { status, json } = await plan({ points: [S, E], mode: 'cycling', targetKm: 0, wind: true });
        expect(status).toBe(200);
        expect(json.wind).toBeUndefined();
        expect(json.warnings.join(' ')).toMatch(/windverwachting/);
        expect(json.options[0].stats.wind).toBeUndefined();
    });

    it('does not fetch wind without the goal', async () => {
        let asked = false;
        weather.getWindForecast = async () => {
            asked = true;
            return steadyWind(8, 225)();
        };
        const { json } = await plan({ points: [S, E], mode: 'cycling', targetKm: 0 });
        expect(asked).toBe(false);
        expect(json.wind).toBeUndefined();
    });

    it('gives a plain A→B its wind too', async () => {
        weather.getWindForecast = steadyWind(6, 270);
        const { json } = await plan({ points: [S, E], mode: 'cycling', targetKm: 0, wind: true });
        expect(json.wind.directionLabel).toBe('W');
        expect(json.options[0].stats.wind.headKm).toBeGreaterThan(0);
    });
});
