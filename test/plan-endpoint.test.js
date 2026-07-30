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

// The athlete's ridden terrain: a dense inland mesh (freq 1) east of the coast,
// plus a heavily-ridden corridor near the direct S→E line (high freq) so
// "prefer new roads" has a reason to avoid it.
function buildActivities() {
    const acts = [];
    for (let lat = 51.96; lat <= 52.281; lat += 0.02) {
        const pts = [];
        for (let lng = 4.4; lng <= 4.781; lng += 0.01) pts.push([lat, lng]); // [lat,lng] for encode
        acts.push({ polyline: polyline.encode(pts) });
    }
    for (let k = 0; k < 8; k++) {
        const pts = [];
        for (let t = 0; t <= 1.001; t += 0.05) {
            const lat = 52.05 + (52.13 - 52.05) * t;
            const lng = 4.55 + (4.4 - 4.55) * t;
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
        return {
            distanceMeters: m * 1.25, // road detour factor
            geometry: { type: 'LineString', coordinates: coords.map((c) => [c[0], c[1]]) },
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
        // The bare base route (S→E→S) is ~45 km; the loop must grow it to ~100.
        expect(json.stats.distanceKm).toBeGreaterThan(94.9);
        expect(json.stats.distanceKm).toBeLessThan(105.1);
        expect(json.warnings).toEqual([]);
        expect(json.stats.insertedCount).toBeGreaterThan(0);
        expect(typeof json.stats.avgVisitFreq).toBe('number');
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
