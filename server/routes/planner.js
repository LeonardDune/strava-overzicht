const express = require('express');
const path = require('path');
const polyline = require('@mapbox/polyline');
const routing = require('../services/routing');
const { readActivitiesFromCache } = require('../services/strava');
const { loopAnchors, dropBacktrackAnchors, countSharpReversals } = require('../utils/planner');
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

        // Stap B: hit the requested distance with a detour loop. Distance is added
        // by pushing evenly-spaced "anchor" points out from each leg — for a round
        // trip the outbound and return legs bulge to opposite sides, so it forms a
        // real loop instead of retracing — and we sweep how far to push them
        // (offset r) against the ACTUAL routed distance, landing within ±5% of the
        // target.
        //
        // Each raw offset anchor is snapped onto a real road using the engine's
        // road network (Valhalla /locate): the router knows every road, including
        // ones you've never ridden, so anchors land on genuine roads and a bulge
        // into the sea or a car-free reserve simply drops out instead of failing
        // the whole request. When "ongereden wegen" / "squadrats" is on we probe a
        // few nearby points per anchor and prefer the road that lies in a tile you
        // have NEVER visited — actually-unridden roads, not merely rarely-ridden.
        if ((squadrats || preferNewRoads) && targetM > 0) {
            const N = Math.min(14, Math.max(2, MAX_COORDS - waypoints.length));
            const rMax = Math.min(Math.max(targetM / 4, 5000), 25000);
            const useLocate = routing.supportsLocate();

            const buildLoopCoords = (anchorsByLeg) => {
                const finalCoords = [waypoints[0]];
                const radiuses = [WP_SNAP_M];
                let count = 0;
                for (let i = 0; i < waypoints.length - 1; i++) {
                    for (const a of anchorsByLeg[i] || []) {
                        finalCoords.push(a);
                        radiuses.push(ANCHOR_SNAP_M);
                        count++;
                    }
                    finalCoords.push(waypoints[i + 1]);
                    radiuses.push(WP_SNAP_M);
                }
                return { finalCoords, radiuses, count };
            };

            // --- snapping onto real roads via the engine, biased to unridden tiles ---
            const kLat = 1 / 111320;
            const kLng = 1 / (111320 * Math.cos((points[0].lat * Math.PI) / 180));
            // Keep the sideways probe modest: a large nudge pulls an anchor onto a
            // far side street, which then reads as a spur. 300 m still finds a
            // nearby unridden road without a big lateral excursion.
            const NUDGE_M = 300;
            // Probe the anchor itself plus four points ~300 m around it, so we can
            // pick a nearby road in an unvisited tile when one exists.
            const NUDGES = [[0, 0], [NUDGE_M, 0], [-NUDGE_M, 0], [0, NUDGE_M], [0, -NUDGE_M]];
            const candidatesFor = ([lng, lat]) =>
                NUDGES.map(([de, dn]) => [lng + de * kLng, lat + dn * kLat]);

            // Cache snaps across sweep iterations (nearby r's probe similar points).
            const locCache = new Map();
            const lkey = (lng, lat) => `${lat.toFixed(4)},${lng.toFixed(4)}`;
            const locateMany = async (pts) => {
                const miss = [];
                for (const [lng, lat] of pts) {
                    if (!locCache.has(lkey(lng, lat))) miss.push([lng, lat]);
                }
                if (miss.length) {
                    let snapped;
                    try {
                        snapped = await routing.locate(miss, mode, { radiusMeters: ANCHOR_SNAP_M, vibe });
                    } catch (err) {
                        snapped = miss.map(() => null);
                    }
                    miss.forEach((p, i) => locCache.set(lkey(p[0], p[1]), snapped[i] || null));
                }
                return pts.map(([lng, lat]) => locCache.get(lkey(lng, lat)) || null);
            };

            const snapViaLocate = async (anchorsByLeg) => {
                const flat = [];
                const meta = [];
                anchorsByLeg.forEach((arr, leg) => {
                    for (const a of arr) {
                        const cands = candidatesFor(a);
                        meta.push({ leg, raw: a, start: flat.length, n: cands.length });
                        for (const c of cands) flat.push(c);
                    }
                });
                const snapped = await locateMany(flat);
                const out = anchorsByLeg.map(() => []);
                const prevKey = anchorsByLeg.map(() => null);
                // Pick the road CLOSEST to where the anchor wants to be (on the
                // smooth offset line), so the bulge stays smooth. An unvisited
                // (unridden) tile only wins when it's within UNVISITED_BONUS_M of
                // that closest option — i.e. essentially on the way. This keeps the
                // whole bulge in unridden terrain (it's offset off your ridden
                // corridor) WITHOUT yanking each anchor onto a far side street,
                // which was turning the loop into a comb of spurs.
                const UNVISITED_BONUS_M = 150;
                for (const m of meta) {
                    const mPerDegLng = 111320 * Math.cos((m.raw[1] * Math.PI) / 180);
                    let best = null;
                    let bestKey = null;
                    let bestCost = Infinity;
                    for (let j = 0; j < m.n; j++) {
                        const s = snapped[m.start + j];
                        if (!s) continue;
                        const { x, y } = lngLatToTile(s.lat, s.lng, Z);
                        const key = tileKey(x, y);
                        const dMeters = Math.hypot(
                            (s.lng - m.raw[0]) * mPerDegLng,
                            (s.lat - m.raw[1]) * 111320
                        );
                        const cost = dMeters - (visited.has(key) ? 0 : UNVISITED_BONUS_M);
                        if (cost < bestCost) {
                            bestCost = cost;
                            best = [s.lng, s.lat];
                            bestKey = key;
                        }
                    }
                    if (best && bestKey !== prevKey[m.leg]) {
                        out[m.leg].push(best);
                        prevKey[m.leg] = bestKey;
                    }
                }
                return out;
            };

            // Fallback when the engine can't snap (e.g. ORS primary): keep anchors on
            // tiles the athlete has actually ridden so they stay routable.
            const W = SNAP_TILE_WINDOW;
            const snapToRidden = (anchorsByLeg) =>
                anchorsByLeg.map((arr) => {
                    const out = [];
                    let prev = null;
                    for (const [lng, lat] of arr) {
                        const { x, y } = lngLatToTile(lat, lng, Z);
                        let best = null;
                        let bestKey = null;
                        let bestScore = Infinity;
                        let bestD = Infinity;
                        for (let dx = -W; dx <= W; dx++) {
                            for (let dy = -W; dy <= W; dy++) {
                                const key = tileKey(x + dx, y + dy);
                                if (!visited.has(key)) continue;
                                const f = freq ? freq.get(key) || 0 : 0;
                                const c = tileCenter(x + dx, y + dy, Z);
                                const d = Math.hypot(c.lng - lng, c.lat - lat);
                                const score = preferNewRoads ? f : d;
                                if (score < bestScore || (score === bestScore && d < bestD)) {
                                    bestScore = score;
                                    bestD = d;
                                    best = [c.lng, c.lat];
                                    bestKey = key;
                                }
                            }
                        }
                        if (best && bestKey !== prev) {
                            out.push(best);
                            prev = bestKey;
                        }
                    }
                    return out;
                });

            const snapAnchors = useLocate ? snapViaLocate : async (abl) => snapToRidden(abl);

            let calls = 0;
            let best = base;
            let bestErr = Math.abs(base.distanceMeters - targetM);
            let bestSpur = countSharpReversals(base.geometry.coordinates);
            const band = targetM * TARGET_BAND;
            // Prefer the smoothest route AMONG those that hit the target distance.
            // Distance stays primary (we still want your ±5%); spikiness is the
            // tie-breaker so, given two loops that both hit the target, we keep the
            // one with fewer out-and-back "uitstulpingen".
            const consider = (rt, count) => {
                if (!rt) return;
                const err = Math.abs(rt.distanceMeters - targetM);
                const within = err <= band;
                const bestWithin = bestErr <= band;
                let take = false;
                let spur = null;
                if (within && !bestWithin) {
                    take = true; // first candidate to reach the band wins
                } else if (within && bestWithin) {
                    spur = countSharpReversals(rt.geometry.coordinates);
                    take = spur < bestSpur || (spur === bestSpur && err < bestErr);
                } else if (!within && !bestWithin) {
                    take = err < bestErr; // neither hits target → closest distance
                }
                if (take) {
                    best = rt;
                    bestErr = err;
                    insertedCount = count;
                    if (within) bestSpur = spur ?? countSharpReversals(rt.geometry.coordinates);
                }
            };
            const evalR = async (r) => {
                if (calls >= MAX_ROUTING_CALLS) return null;
                const anchors = await snapAnchors(loopAnchors(waypoints, r, N));
                // Drop anchors that would make the route poke into a street and
                // double straight back (the "uitstulping"): each leg is checked
                // against its own start/end so only sharp reversals are removed,
                // gentle detour bulges survive.
                const deSpurred = anchors.map((arr, leg) =>
                    dropBacktrackAnchors(waypoints[leg], waypoints[leg + 1], arr)
                );
                const { finalCoords, radiuses, count } = buildLoopCoords(deSpurred);
                calls++;
                try {
                    const rt = await routing.getRoute(finalCoords, mode, { radiuses, vibe });
                    consider(rt, count);
                    return rt;
                } catch (err) {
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
                // Sweep the offset r across its range and keep whatever routes
                // closest to the target. Snapping onto real roads makes distance
                // grow with r but not perfectly smoothly (and a sea-bound leg simply
                // stops adding), so we sample the range rather than assume a clean
                // monotonic curve, then refine between the two samples that bracket
                // the target.
                const rMin = Math.min(Math.max(targetM / 40, 800), rMax);
                const SAMPLES = 8;
                const sampled = [];
                for (let i = 0; i < SAMPLES && calls < MAX_ROUTING_CALLS; i++) {
                    const r = rMin * Math.pow(rMax / rMin, i / (SAMPLES - 1));
                    const rt = await evalR(r);
                    if (rt) sampled.push({ r, d: rt.distanceMeters });
                    // Don't stop at the first in-band sample: keep sampling so
                    // `consider` can pick the SMOOTHEST route among those that hit
                    // the target (spikiness tie-break), not just the first to land.
                }
                let below = null;
                let above = null;
                for (const s of sampled) {
                    if (s.d <= targetM && (!below || s.d > below.d)) below = s;
                    if (s.d >= targetM && (!above || s.d < above.d)) above = s;
                }
                if (below && above) {
                    let a = below.r;
                    let b = above.r;
                    for (let i = 0; i < 4 && calls < MAX_ROUTING_CALLS; i++) {
                        if (bestErr <= targetM * TARGET_BAND) break;
                        const mid = (a + b) / 2;
                        const rt = await evalR(mid);
                        if (!rt) break;
                        if (rt.distanceMeters < targetM) a = mid;
                        else b = mid;
                    }
                }

                route = best;
                if (bestErr > targetM * TARGET_BAND) {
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
        });
    } catch (err) {
        const detail = err.response ? JSON.stringify(err.response.data) : err.message;
        console.error('Error in /api/plan:', detail);
        const status = routing.isPointNotFound(err) ? 422 : 502;
        res.status(status).json({ error: routing.routingErrorMessage(err), detail });
    }
});

module.exports = router;
