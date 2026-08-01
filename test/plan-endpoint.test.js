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
const { countSharpReversals } = require('../server/utils/planner.js');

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
    routing.getRoute = async (coords, mode, opts = {}) => {
        // A return leg that must avoid the outbound (exclude_locations) diverts to a
        // different path — simulate that with one perpendicular bulge (kept out of
        // the sea), so the round trip is a real loop, not a retrace.
        let path = coords;
        if (opts.excludeLocations && opts.excludeLocations.length) {
            const A = coords[0];
            const B = coords[coords.length - 1];
            const dx = B[0] - A[0];
            const dy = B[1] - A[1];
            const L = Math.hypot(dx, dy) || 1;
            const amp = 0.05;
            let ox = (A[0] + B[0]) / 2 + (-dy / L) * amp;
            let oy = (A[1] + B[1]) / 2 + (dx / L) * amp;
            if (ox < SEA_LNG + 0.05) {
                ox = (A[0] + B[0]) / 2 - (-dy / L) * amp;
                oy = (A[1] + B[1]) / 2 - (dx / L) * amp;
            }
            path = [A, [ox, oy], B];
        }
        for (const c of path) {
            if (c[0] < SEA_LNG) {
                const e = new Error('point not found (sea)');
                e.pointNotFound = true;
                throw e;
            }
        }
        let m = 0;
        for (let i = 1; i < path.length; i++) m += haversine(path[i - 1], path[i]);
        // Densify like a real engine returns (a road-following polyline), so
        // tile-crossing stats reflect route *length*, not the number of waypoints.
        const dense = [path[0]];
        for (let i = 1; i < path.length; i++) {
            const [x0, y0] = path[i - 1];
            const [x1, y1] = path[i];
            const steps = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / 0.004));
            for (let s = 1; s <= steps; s++) dense.push([x0 + ((x1 - x0) * s) / steps, y0 + ((y1 - y0) * s) / steps]);
        }
        return {
            distanceMeters: m * 1.25, // road detour factor
            geometry: { type: 'LineString', coordinates: dense },
            engine: 'valhalla',
        };
    };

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
        });
        expect(status).toBe(200);
        expect(json.route).toBeTruthy();
        // The bare base route (S→E→S) is ~40 km; the loop must grow it to ~100.
        expect(json.stats.distanceKm).toBeGreaterThan(94.9);
        expect(json.stats.distanceKm).toBeLessThan(105.1);
        expect(json.warnings).toEqual([]);
        expect(json.stats.insertedCount).toBeGreaterThan(0);
        // The corridor was ridden ~8×; the smooth ring loop is aimed at unridden
        // terrain (bestArcBearing), so its average visit frequency stays far below.
        expect(json.stats.avgVisitFreq).toBeLessThan(2);
        // Most of the loop crosses tiles never visited before.
        expect(json.stats.newTileCount).toBeGreaterThan(10);
        // The whole point of the ring loop: it is SMOOTH — no comb of out-and-back
        // "uitstulpingen". Far fewer sharp reversals than the old offset approach.
        expect(countSharpReversals(json.route.geometry.coordinates)).toBeLessThanOrEqual(3);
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
        // Smooth whichever way it was built (out-and-back, or the ring fallback when
        // a far placed point makes the short target unreachable out-and-back).
        expect(countSharpReversals(json.route.geometry.coordinates)).toBeLessThanOrEqual(3);
    });

    it('one-way (no round trip): hits the target with a smooth bow, not a comb', async () => {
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
        // Smooth: the bow adds distance without out-and-back spikes.
        expect(countSharpReversals(json.route.geometry.coordinates)).toBeLessThanOrEqual(3);
        // Still fresh terrain.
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
        // Just the base out-and-back, no detours.
        expect(json.stats.insertedCount).toBe(0);
        expect(json.stats.distanceKm).toBeLessThan(60);
    });
});
