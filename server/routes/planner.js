const express = require('express');
const path = require('path');
const polyline = require('@mapbox/polyline');
const routing = require('../services/routing');
const { readActivitiesFromCache } = require('../services/strava');
const { dropBacktrackAnchors, countSharpReversals, ringLoopPoints, bestArcBearing, bowPoints, destPoint, resamplePolyline, polylineOverlapFraction } = require('../utils/planner');
const { visitedTiles, visitFrequency, polylineToTiles, lngLatToTile, tileCenter, tileKey } = require(path.join(__dirname, '..', '..', 'shared', 'tiles'));

const router = express.Router();

const Z = 14; // squadrats
const MAX_COORDS = 50; // keep within routing-engine per-request location limits
const MAX_TARGET_KM = 400;
const TARGET_BAND = 0.05; // hit the requested distance within ±5%
const MAX_ROUTING_CALLS = 16; // budget for the distance sweep + refinement
// How far (in tiles) around a raw offset anchor we look for a rideable tile.
const SNAP_TILE_WINDOW = 3;
// Snap limits (metres). Waypoints stay tight (reach roughly there); loop anchors
// snap generously to *some* road — the engine's costing keeps a bike off roads it
// may not use, so a generous snap is safe and avoids unroutable detour points.
const WP_SNAP_M = 1000;
const ANCHOR_SNAP_M = 1500;

/** Unvisited z14 tile keys the route geometry actually passes through. */
function newTilesOnRoute(geometry, visited) {
    const latlngs = geometry.coordinates.map(([lng, lat]) => [lat, lng]);
    const onRoute = polylineToTiles(latlngs, Z);
    return [...onRoute].filter((k) => !visited.has(k));
}

/**
 * POST /api/plan
 * Body: {
 *   points: [{lat,lng}, ...]   // ordered: start, vias..., end (>= 2)
 *   mode, roundTrip:boolean,
 *   squadrats:boolean,         // bias the loop's tiles toward unvisited squadrats
 *   preferNewRoads:boolean,    // bias the loop onto roads in never-visited tiles
 *   targetKm:number,           // aimed total distance (loop hits it within ±5%)
 *   vibe:string                // "sfeer" costing preset (natuur/vlak/klimmen/vlot); optional
 * }
 */
const VIBES = new Set(['natuur', 'vlak', 'klimmen', 'vlot']);

router.post('/', async (req, res) => {
    const { points, mode, roundTrip, squadrats, targetKm, preferNewRoads } = req.body || {};
    // Unknown/absent vibe → no override (undefined), so old clients keep working.
    const vibe = VIBES.has(req.body?.vibe) ? req.body.vibe : undefined;

    if (!Array.isArray(points) || points.length < 2) {
        return res.status(400).json({ error: 'Kies minstens een begin- en eindpunt.' });
    }
    if (points.some((p) => !p || typeof p.lat !== 'number' || typeof p.lng !== 'number')) {
        return res.status(400).json({ error: 'Ongeldig punt (lat/lng ontbreekt).' });
    }
    if (!routing.supportsMode(mode)) {
        return res.status(400).json({ error: `Modus '${mode}' wordt niet ondersteund (zwemmen kan niet worden gepland).` });
    }
    const targetM = Math.min(Math.max(Number(targetKm) || 0, 0), MAX_TARGET_KM) * 1000;

    if (!routing.isConfigured()) {
        return res.status(503).json({
            error: 'Routeplanning is niet geconfigureerd: stel VALHALLA_URL of ORS_API_KEY in en herstart de server.',
        });
    }

    const warnings = [];

    try {
        // Ordered waypoints, optionally closing the loop back to start.
        const waypoints = points.map((p) => [p.lng, p.lat]);
        if (roundTrip) waypoints.push([points[0].lng, points[0].lat]);

        const activities = await readActivitiesFromCache();
        const visited = visitedTiles(activities, Z, polyline.decode);
        // For "prefer roads you've rarely ridden": how often each tile was ridden.
        const freq = preferNewRoads ? visitFrequency(activities, Z, polyline.decode) : null;

        // Base route through the user's waypoints (returns to start if roundTrip).
        // Generous snap radius so a click near — but not exactly on — a road still
        // routes (Komoot-style) instead of failing.
        let base;
        try {
            base = await routing.getRoute(waypoints, mode, { radiusMeters: WP_SNAP_M, vibe });
        } catch (err) {
            if (routing.isPointNotFound(err)) {
                return res.status(422).json({ error: routing.routingErrorMessage(err) });
            }
            throw err;
        }
        let route = base;
        let insertedCount = 0;
        let branch = 'base'; // which strategy produced the final route (for debug)
        const band = targetM * TARGET_BAND;

        // Option 1 — smooth RING LOOP for round trips. Instead of forcing the
        // route through many offset via-points (each pokes in and out: the
        // "uitstulpingen"), we place a few points on an arc around the start,
        // aimed at the most unridden terrain, and ride them as a loop. Few points,
        // far apart, on through-roads → every leg is a natural shortest path and
        // consecutive turns stay gentle, so no out-and-back combs by construction.
        const useRingLoop = (squadrats || preferNewRoads) && targetM > 0 && roundTrip;
        if (useRingLoop) {
            const S = { lat: points[0].lat, lng: points[0].lng };
            const vias = points.slice(1).map((p) => [p.lng, p.lat]);
            const scoreAt = ([lng, lat]) => {
                const { x, y } = lngLatToTile(lat, lng, Z);
                const key = tileKey(x, y);
                if (!visited.has(key)) return 1; // unridden — best
                return freq ? -(freq.get(key) || 0) : 0; // ridden: worse the more often
            };

            // === Primary: spur-free loop — out to a far turnaround, back a
            // DIFFERENT way. There are NO intermediate via-points, so neither leg
            // can U-turn (a shortest path never doubles back). The return avoids the
            // outbound roads (exclude_locations), so it's a real loop, not a retrace.
            let solvedByOutBack = false;
            {
                const snapPoint = async (p) => {
                    const kLng = 1 / (111320 * Math.cos((p[1] * Math.PI) / 180));
                    const kLat = 1 / 110540;
                    const cand = [[0, 0], [400, 0], [-400, 0], [0, 400], [0, -400]].map(([de, dn]) => [p[0] + de * kLng, p[1] + dn * kLat]);
                    let snapped;
                    try {
                        snapped = await routing.locate(cand, mode, { radiusMeters: ANCHOR_SNAP_M, vibe });
                    } catch {
                        snapped = cand.map(() => null);
                    }
                    const s = snapped.find(Boolean);
                    return s ? [s.lng, s.lat] : null;
                };
                let obCalls = 0;
                let obBest = null; // { route, err }
                const evalTurn = async (d) => {
                    if (obCalls >= MAX_ROUTING_CALLS) return null;
                    const theta = bestArcBearing(S, d, scoreAt, { arcDeg: 90 }) + 45; // aim at unridden terrain
                    const P = await snapPoint(destPoint(S, theta, d));
                    if (!P) return null;
                    obCalls++;
                    let out;
                    try {
                        out = await routing.getRoute([[S.lng, S.lat], ...vias, P], mode, { radiusMeters: WP_SNAP_M, vibe });
                    } catch {
                        return null;
                    }
                    const excl = resamplePolyline(out.geometry.coordinates, 800);
                    let back;
                    try {
                        back = await routing.getRoute([P, [S.lng, S.lat]], mode, { radiusMeters: WP_SNAP_M, vibe, excludeLocations: excl });
                    } catch {
                        back = null;
                    }
                    if (!back) return null;
                    // Degenerate if the return just retraces the outbound → not a loop.
                    if (polylineOverlapFraction(out.geometry.coordinates, back.geometry.coordinates, 60) > 0.6) return { dist: null };
                    const coords = out.geometry.coordinates.concat(back.geometry.coordinates.slice(1));
                    const dist = out.distanceMeters + back.distanceMeters;
                    const err = Math.abs(dist - targetM);
                    if (!obBest || err < obBest.err) {
                        obBest = { route: { geometry: { type: 'LineString', coordinates: coords }, distanceMeters: dist, engine: out.engine }, err };
                    }
                    return { d, dist };
                };
                const dMin = Math.min(Math.max(targetM / 4, 1500), 60000);
                const dMax = Math.min(Math.max(targetM / 1.7, 4000), 60000);
                const SAMPLES = 7;
                const sampled = [];
                for (let i = 0; i < SAMPLES && obCalls < MAX_ROUTING_CALLS - 2; i++) {
                    const d = dMin * Math.pow(dMax / dMin, i / (SAMPLES - 1));
                    const r = await evalTurn(d);
                    if (r && r.dist) sampled.push({ d, dist: r.dist });
                }
                let below = null;
                let above = null;
                for (const s of sampled) {
                    if (s.dist <= targetM && (!below || s.dist > below.dist)) below = s;
                    if (s.dist >= targetM && (!above || s.dist < above.dist)) above = s;
                }
                if (below && above) {
                    let a = below.d;
                    let b = above.d;
                    for (let i = 0; i < 3 && obCalls < MAX_ROUTING_CALLS; i++) {
                        const mid = (a + b) / 2;
                        const r = await evalTurn(mid);
                        if (!r || !r.dist) break;
                        if (r.dist < targetM) a = mid;
                        else b = mid;
                    }
                }
                if (obBest && obBest.err <= band) {
                    route = obBest.route;
                    insertedCount = 1;
                    solvedByOutBack = true;
                    branch = 'roundtrip-outback';
                }
            }

            // === Fallback: ring loop (used only if the out-and-back couldn't find a
            // varied return that hits the target — e.g. a dead-end peninsula). ===
            if (!solvedByOutBack) {
            branch = 'roundtrip-ring';
            // Centre the ring on the centroid of the placed points, so a loop that
            // must pass through several points doesn't degenerate into a long
            // out-and-back to a far point. Placed points (besides the start) join
            // the loop, ordered by bearing so the ride goes cleanly around.
            const C = {
                lat: points.reduce((s, p) => s + p.lat, 0) / points.length,
                lng: points.reduce((s, p) => s + p.lng, 0) / points.length,
            };
            const extras = points.slice(1).map((p) => [p.lng, p.lat]);
            const bearingFrom = ([lng, lat]) =>
                Math.atan2((lng - C.lng) * Math.cos((C.lat * Math.PI) / 180), lat - C.lat);
            const K = Math.max(4, Math.min(6, MAX_COORDS - points.length - 2));
            const ARC = 285;

            // Snap a ring point onto a road, probing a few nearby offsets since a
            // road may be a few hundred metres from the ideal point.
            const kLat = 1 / 110540;
            const kLng = 1 / (111320 * Math.cos((C.lat * Math.PI) / 180));
            const OFF = 400;
            const NUDGES = [[0, 0], [OFF, 0], [-OFF, 0], [0, OFF], [0, -OFF]];
            const snapRing = async (ring) => {
                const flat = [];
                const meta = [];
                for (const p of ring) {
                    meta.push({ start: flat.length });
                    for (const [de, dn] of NUDGES) flat.push([p[0] + de * kLng, p[1] + dn * kLat]);
                }
                let snapped;
                try {
                    snapped = await routing.locate(flat, mode, { radiusMeters: ANCHOR_SNAP_M });
                } catch {
                    snapped = flat.map(() => null);
                }
                const mPerLng = 111320 * Math.cos((C.lat * Math.PI) / 180);
                const out = [];
                ring.forEach((p, idx) => {
                    const m = meta[idx];
                    // Pick the snapped road CLOSEST to the ideal ring point, so points
                    // stay on the smooth arc instead of jumping ~400 m to whichever
                    // nudge happened to snap first (which bends the loop into a spur).
                    let best = null;
                    let bestD = Infinity;
                    for (let j = 0; j < NUDGES.length; j++) {
                        const s = snapped[m.start + j];
                        if (!s) continue;
                        const d = Math.hypot((s.lng - p[0]) * mPerLng, (s.lat - p[1]) * 110540);
                        if (d < bestD) {
                            bestD = d;
                            best = [s.lng, s.lat];
                        }
                    }
                    if (best) out.push(best);
                });
                return out; // may be shorter than `ring` if some points couldn't snap
            };

            let best = base;
            let bestErr = Math.abs(base.distanceMeters - targetM);
            let bestSpur = countSharpReversals(base.geometry.coordinates);
            let calls = 0;
            const consider = (rt, count) => {
                if (!rt) return;
                const err = Math.abs(rt.distanceMeters - targetM);
                const within = err <= band;
                const bestWithin = bestErr <= band;
                let take = false;
                let spur = null;
                if (within && !bestWithin) take = true;
                else if (within && bestWithin) {
                    spur = countSharpReversals(rt.geometry.coordinates);
                    take = spur < bestSpur || (spur === bestSpur && err < bestErr);
                } else if (!within && !bestWithin) take = err < bestErr;
                if (take) {
                    best = rt;
                    bestErr = err;
                    insertedCount = count;
                    if (within) bestSpur = spur ?? countSharpReversals(rt.geometry.coordinates);
                }
            };
            const evalR = async (R) => {
                if (calls >= MAX_ROUTING_CALLS) return null;
                const theta = bestArcBearing(C, R, scoreAt, { arcDeg: ARC });
                const snapped = await snapRing(ringLoopPoints(C, R, K, ARC, theta));
                if (snapped.length + extras.length < 2) return null;
                // Order the ring points + any extra placed points around the
                // centroid by bearing, so the loop sweeps cleanly around instead of
                // doubling back. Start/end stay at the user's start point.
                // Order ring points + any placed extras around the centroid by
                // bearing, so the loop sweeps cleanly around. (No backtrack-filter
                // here: the ring is convex by construction; filtering would clip the
                // radial→arc transition at the first/last point.)
                const loopPts = [...snapped, ...extras].sort((a, b) => bearingFrom(a) - bearingFrom(b));
                const coords = [[S.lng, S.lat], ...loopPts, [S.lng, S.lat]];
                const radiuses = coords.map((_, i) => (i === 0 || i === coords.length - 1 ? WP_SNAP_M : ANCHOR_SNAP_M));
                calls++;
                try {
                    const rt = await routing.getRoute(coords, mode, { radiuses, vibe });
                    consider(rt, snapped.length);
                    return rt;
                } catch {
                    return null;
                }
            };

            // Loop perimeter grows ~monotonically with the ring radius R; sample
            // the range, then refine between the samples bracketing the target.
            const rMin = Math.min(Math.max(targetM / 12, 1500), 30000);
            const rMax = Math.min(Math.max(targetM / 4, 4000), 30000);
            const SAMPLES = 8;
            const sampled = [];
            for (let i = 0; i < SAMPLES && calls < MAX_ROUTING_CALLS; i++) {
                const R = rMin * Math.pow(rMax / rMin, i / (SAMPLES - 1));
                const rt = await evalR(R);
                if (rt) sampled.push({ R, d: rt.distanceMeters });
            }
            let below = null;
            let above = null;
            for (const s of sampled) {
                if (s.d <= targetM && (!below || s.d > below.d)) below = s;
                if (s.d >= targetM && (!above || s.d < above.d)) above = s;
            }
            if (below && above) {
                let a = below.R;
                let b = above.R;
                for (let i = 0; i < 4 && calls < MAX_ROUTING_CALLS; i++) {
                    if (bestErr <= band) break;
                    const mid = (a + b) / 2;
                    const rt = await evalR(mid);
                    if (!rt) break;
                    if (rt.distanceMeters < targetM) a = mid;
                    else b = mid;
                }
            }
            route = best;
            if (bestErr > band) {
                warnings.push(
                    `Kon de streefafstand niet binnen 5% halen: ~${Math.round(route.distanceMeters / 1000)} km bij streef ${Math.round(targetM / 1000)} km. Probeer een andere streefafstand of een ander startpunt.`
                );
            }
            } // end fallback ring loop
        } else if ((squadrats || preferNewRoads) && targetM > 0) {
            branch = 'oneway-bow';
            // One-way distance target: a smooth BOW out to the unridden side on
            // each leg (a few points on a half-sine, NOT a comb of offset anchors),
            // swept on the bulge for distance. Few points, far apart → each leg is a
            // natural route and the bows curve gently: no out-and-back combs.
            const legs = waypoints.length - 1;
            const perLeg = Math.max(2, Math.min(4, Math.floor((MAX_COORDS - waypoints.length - 1) / Math.max(1, legs))));

            const scoreAt = ([lng, lat]) => {
                const { x, y } = lngLatToTile(lat, lng, Z);
                const key = tileKey(x, y);
                if (!visited.has(key)) return 1;
                return freq ? -(freq.get(key) || 0) : 0;
            };
            // Which side of leg A→B holds more unridden terrain (sample both bows).
            const sideFor = (A, B, bulge) =>
                scoreAt(bowPoints(A, B, bulge, 1, 1)[0]) >= scoreAt(bowPoints(A, B, bulge, 1, -1)[0]) ? 1 : -1;

            // Snap [lng,lat] points onto roads: probe a few nearby offsets, keep the
            // road CLOSEST to the ideal point (so the bow stays smooth); null = none.
            const kLat = 1 / 110540;
            const OFF = 300;
            const snapMany = async (pts) => {
                const flat = [];
                const meta = [];
                for (const p of pts) {
                    const kLng = 1 / (111320 * Math.cos((p[1] * Math.PI) / 180));
                    const cand = [[0, 0], [OFF, 0], [-OFF, 0], [0, OFF], [0, -OFF]].map(([de, dn]) => [p[0] + de * kLng, p[1] + dn * kLat]);
                    meta.push({ start: flat.length, raw: p, n: cand.length });
                    for (const c of cand) flat.push(c);
                }
                let snapped;
                try {
                    snapped = await routing.locate(flat, mode, { radiusMeters: ANCHOR_SNAP_M, vibe });
                } catch {
                    snapped = flat.map(() => null);
                }
                return meta.map((m) => {
                    const mLng = 111320 * Math.cos((m.raw[1] * Math.PI) / 180);
                    let best = null;
                    let bestD = Infinity;
                    for (let j = 0; j < m.n; j++) {
                        const s = snapped[m.start + j];
                        if (!s) continue;
                        const d = Math.hypot((s.lng - m.raw[0]) * mLng, (s.lat - m.raw[1]) * 110540);
                        if (d < bestD) {
                            bestD = d;
                            best = [s.lng, s.lat];
                        }
                    }
                    return best;
                });
            };

            let calls = 0;
            let best = base;
            let bestErr = Math.abs(base.distanceMeters - targetM);
            let bestSpur = countSharpReversals(base.geometry.coordinates);
            const consider = (rt, count) => {
                if (!rt) return;
                const err = Math.abs(rt.distanceMeters - targetM);
                const within = err <= band;
                const bestWithin = bestErr <= band;
                let take = false;
                let spur = null;
                if (within && !bestWithin) take = true;
                else if (within && bestWithin) {
                    spur = countSharpReversals(rt.geometry.coordinates);
                    take = spur < bestSpur || (spur === bestSpur && err < bestErr);
                } else if (!within && !bestWithin) take = err < bestErr;
                if (take) {
                    best = rt;
                    bestErr = err;
                    insertedCount = count;
                    if (within) bestSpur = spur ?? countSharpReversals(rt.geometry.coordinates);
                }
            };
            const evalBulge = async (bulge) => {
                if (calls >= MAX_ROUTING_CALLS) return null;
                const legBows = [];
                for (let i = 0; i < legs; i++) {
                    const A = { lat: waypoints[i][1], lng: waypoints[i][0] };
                    const B = { lat: waypoints[i + 1][1], lng: waypoints[i + 1][0] };
                    legBows.push(bowPoints(A, B, bulge, perLeg, sideFor(A, B, bulge)));
                }
                const snappedAll = await snapMany(legBows.flat());
                const coords = [waypoints[0]];
                const radiuses = [WP_SNAP_M];
                let count = 0;
                let k = 0;
                for (let i = 0; i < legs; i++) {
                    const snappedLeg = [];
                    for (let j = 0; j < legBows[i].length; j++) {
                        const s = snappedAll[k++];
                        if (s) snappedLeg.push(s);
                    }
                    const kept = dropBacktrackAnchors(waypoints[i], waypoints[i + 1], snappedLeg);
                    for (const p of kept) {
                        coords.push(p);
                        radiuses.push(ANCHOR_SNAP_M);
                        count++;
                    }
                    coords.push(waypoints[i + 1]);
                    radiuses.push(WP_SNAP_M);
                }
                calls++;
                try {
                    const rt = await routing.getRoute(coords, mode, { radiuses, vibe });
                    consider(rt, count);
                    return rt;
                } catch {
                    return null;
                }
            };

            if (base.distanceMeters > targetM * (1 + TARGET_BAND)) {
                warnings.push(
                    `Je route door de punten is al ~${Math.round(base.distanceMeters / 1000)} km — langer dan je streefafstand van ${Math.round(targetM / 1000)} km. Zet punten dichter bij elkaar of verhoog de streefafstand.`
                );
            } else if (base.distanceMeters >= targetM * (1 - TARGET_BAND)) {
                // Already within ±5% through the waypoints alone; leave it be.
            } else {
                const bMin = Math.min(Math.max(targetM / 40, 800), 40000);
                const bMax = Math.min(Math.max(targetM / 2, 4000), 40000);
                const SAMPLES = 8;
                const sampled = [];
                for (let i = 0; i < SAMPLES && calls < MAX_ROUTING_CALLS; i++) {
                    const bulge = bMin * Math.pow(bMax / bMin, i / (SAMPLES - 1));
                    const rt = await evalBulge(bulge);
                    if (rt) sampled.push({ b: bulge, d: rt.distanceMeters });
                }
                let below = null;
                let above = null;
                for (const s of sampled) {
                    if (s.d <= targetM && (!below || s.d > below.d)) below = s;
                    if (s.d >= targetM && (!above || s.d < above.d)) above = s;
                }
                if (below && above) {
                    let a = below.b;
                    let b = above.b;
                    for (let i = 0; i < 4 && calls < MAX_ROUTING_CALLS; i++) {
                        if (bestErr <= band) break;
                        const mid = (a + b) / 2;
                        const rt = await evalBulge(mid);
                        if (!rt) break;
                        if (rt.distanceMeters < targetM) a = mid;
                        else b = mid;
                    }
                }
                route = best;
                if (bestErr > band) {
                    warnings.push(
                        `Kon de streefafstand niet binnen 5% halen: ~${Math.round(route.distanceMeters / 1000)} km bij streef ${Math.round(targetM / 1000)} km. Er is in die richting mogelijk te weinig berijdbaar wegennet; probeer een andere streefafstand of andere punten.`
                    );
                }
            }
        }

        const newTiles = newTilesOnRoute(route.geometry, visited);

        // Newness of the final route: the average times you've ridden the tiles it
        // crosses (lower = fresher terrain). Only when preferNewRoads was requested.
        let avgVisitFreq = null;
        if (freq) {
            const routeTiles = polylineToTiles(
                route.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
                Z
            );
            let sum = 0;
            routeTiles.forEach((k) => {
                sum += freq.get(k) || 0;
            });
            avgVisitFreq = routeTiles.size ? Math.round((sum / routeTiles.size) * 10) / 10 : 0;
        }

        res.json({
            route: { geometry: route.geometry, distanceMeters: route.distanceMeters },
            newTiles,
            stats: {
                distanceKm: Math.round((route.distanceMeters / 1000) * 10) / 10,
                newTileCount: newTiles.length,
                waypointCount: points.length,
                insertedCount,
                engine: route.engine || null,
                ...(avgVisitFreq != null ? { avgVisitFreq } : {}),
            },
            warnings,
            // Diagnostics (opt-in via `debug:true`) so we can see, from a real run,
            // which strategy ran and how far off the target it landed — without
            // exposing anything or guessing.
            ...(req.body?.debug
                ? {
                      debug: {
                          branch,
                          roundTrip: !!roundTrip,
                          squadrats: !!squadrats,
                          preferNewRoads: !!preferNewRoads,
                          targetKm: Math.round((targetM / 1000) * 10) / 10,
                          achievedKm: Math.round((route.distanceMeters / 1000) * 10) / 10,
                          overshootPct: targetM
                              ? Math.round(((route.distanceMeters - targetM) / targetM) * 1000) / 10
                              : null,
                          baseKm: Math.round((base.distanceMeters / 1000) * 10) / 10,
                          insertedCount,
                          reversals120: countSharpReversals(route.geometry.coordinates, { stepM: 120, turnDeg: 120 }),
                          reversals150: countSharpReversals(route.geometry.coordinates, { stepM: 120, turnDeg: 150 }),
                      },
                  }
                : {}),
        });
    } catch (err) {
        const detail = err.response ? JSON.stringify(err.response.data) : err.message;
        console.error('Error in /api/plan:', detail);
        const status = routing.isPointNotFound(err) ? 422 : 502;
        res.status(status).json({ error: routing.routingErrorMessage(err), detail });
    }
});

/** Minimal GPX track from [lng,lat] coordinates, for visual inspection. */
function coordsToGpx(coords, name) {
    const pts = coords
        .map(([lng, lat]) => `      <trkpt lat="${lat.toFixed(6)}" lon="${lng.toFixed(6)}"></trkpt>`)
        .join('\n');
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n' +
        '<gpx version="1.1" creator="Strava Activity Map" xmlns="http://www.topografix.com/GPX/1/1">\n' +
        `  <trk>\n    <name>${name}</name>\n    <trkseg>\n${pts}\n    </trkseg>\n  </trk>\n</gpx>\n`
    );
}

/**
 * GET /api/plan/probe — a self-contained A/B test of Valhalla's `heading` lever
 * on the REAL engine, so we can verify (not guess) whether telling the router to
 * pass through each via-point in the loop's tangent direction suppresses the
 * spurs. Builds a ring of `points` via-points on a circle of radius km/(2π) and
 * routes start→ring→start twice: A = plain (today's behaviour, no heading),
 * B = each via marked `through` with a tangent `heading`. Returns the reversal
 * counts + distances side by side; add &format=gpx&variant=A|B to download either
 * shape and eyeball it.
 *
 *   /api/plan/probe?lat=52.05&lng=4.55&km=40&points=6&mode=cycling&tol=45
 */
router.get('/probe', async (req, res) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        return res.status(400).json({ error: 'Geef lat en lng op, bv. /api/plan/probe?lat=52.05&lng=4.55&km=40' });
    }
    const km = Math.min(Math.max(Number(req.query.km) || 40, 5), 200);
    const mode = req.query.mode || 'cycling';
    const n = Math.min(Math.max(parseInt(req.query.points, 10) || 6, 3), 10);
    const tol = Math.min(Math.max(Number(req.query.tol) || 45, 5), 180);
    const startBearing = Number(req.query.bearing) || 0;
    if (!routing.supportsMode(mode)) {
        return res.status(400).json({ error: `Modus '${mode}' wordt niet ondersteund.` });
    }
    if (!routing.isConfigured()) {
        return res.status(503).json({ error: 'Routeplanning is niet geconfigureerd (VALHALLA_URL/ORS_API_KEY).' });
    }

    const center = { lat, lng };
    const R = (km * 1000) / (2 * Math.PI);
    // Ring points at increasing bearing (clockwise); travelling v_i → v_{i+1} goes
    // clockwise, so the tangent direction of travel at a point is bearing + 90°.
    const ring = [];
    for (let i = 0; i < n; i++) {
        const b = (startBearing + (360 * i) / n) % 360;
        const p = destPoint(center, b, R); // [lng, lat]
        ring.push({ lng: p[0], lat: p[1], heading: (b + 90) % 360 });
    }
    const S = [center.lng, center.lat];
    const coords = [S, ...ring.map((p) => [p.lng, p.lat]), S];
    const headings = [null, ...ring.map((p) => p.heading), null];

    async function run(withHeading) {
        try {
            const opts = withHeading
                ? { radiusMeters: 1500, headings, headingTolerance: tol, throughVias: true }
                : { radiusMeters: 1500 };
            const rt = await routing.getRoute(coords, mode, opts);
            const c = rt.geometry.coordinates;
            return {
                ok: true,
                distanceKm: Math.round((rt.distanceMeters / 1000) * 10) / 10,
                reversals120: countSharpReversals(c, { stepM: 120, turnDeg: 120 }),
                reversals150: countSharpReversals(c, { stepM: 120, turnDeg: 150 }),
                vertices: c.length,
                engine: rt.engine || null,
                geometry: c,
            };
        } catch (err) {
            return {
                ok: false,
                error: routing.routingErrorMessage(err) || err.message,
                code: err?.response?.data?.error_code ?? null,
            };
        }
    }

    const A = await run(false);
    const B = await run(true);

    if ((req.query.format || 'json') === 'gpx') {
        const wantB = req.query.variant === 'B';
        const v = wantB ? B : A;
        if (!v.ok || !v.geometry) {
            return res.status(422).json({ error: 'Geen route voor deze variant.', detail: v });
        }
        res.setHeader('Content-Type', 'application/gpx+xml');
        res.setHeader('Content-Disposition', `attachment; filename="probe-${wantB ? 'B-heading' : 'A-plain'}.gpx"`);
        return res.send(coordsToGpx(v.geometry, wantB ? 'probe B (heading)' : 'probe A (plain)'));
    }

    const strip = ({ geometry, ...rest }) => rest;
    res.json({
        center,
        km,
        radiusM: Math.round(R),
        points: n,
        headingToleranceDeg: tol,
        mode,
        A: strip(A),
        B: strip(B),
        note:
            'A = zonder heading (huidige aanpak), B = met heading+through (nieuwe aanpak). '
            + 'Lager reversals120/150 bij B = de heading-hendel onderdrukt de spurs. '
            + 'Bekijk de vormen: voeg &format=gpx&variant=A of &variant=B toe aan de URL.',
    });
});

module.exports = router;
