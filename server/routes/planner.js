const express = require('express');
const path = require('path');
const polyline = require('@mapbox/polyline');
const routing = require('../services/routing');
const { readActivitiesFromCache } = require('../services/strava');
const { loopAnchors } = require('../utils/planner');
const { visitedTiles, visitFrequency, polylineToTiles, lngLatToTile, tileCenter, tileKey } = require(path.join(__dirname, '..', '..', 'shared', 'tiles'));

const router = express.Router();

const Z = 14; // squadrats
const MAX_COORDS = 50; // keep within routing-engine per-request location limits
const MAX_TARGET_KM = 400;
const TARGET_BAND = 0.05; // hit the requested distance within ±5%
const MAX_ROUTING_CALLS = 12; // budget for the binary search on the loop size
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
 *   preferNewRoads:boolean,    // bias the loop toward the least-ridden tiles
 *   targetKm:number            // aimed total distance (loop hits it within ±5%)
 * }
 */
router.post('/', async (req, res) => {
    const { points, mode, roundTrip, squadrats, targetKm, preferNewRoads } = req.body || {};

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
            base = await routing.getRoute(waypoints, mode, { radiusMeters: WP_SNAP_M });
        } catch (err) {
            if (routing.isPointNotFound(err)) {
                return res.status(422).json({ error: routing.routingErrorMessage(err) });
            }
            throw err;
        }
        let route = base;
        let insertedCount = 0;

        // Stap B: hit the requested distance with a detour loop. We add distance by
        // pushing evenly-spaced "anchor" points out from each leg (alternating sides
        // → a real loop with a varied return) and BINARY-SEARCH how far to push them
        // (offset r) against the ACTUAL routed distance, landing within ±5% of the
        // target. A final pass nudges anchors onto nearby tiles that serve the goal —
        // unvisited squadrats, or (preferNewRoads) the least-ridden tiles — as long
        // as that keeps us in-band.
        if ((squadrats || preferNewRoads) && targetM > 0) {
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

            // Nudge each anchor onto the nearest unvisited z14 tile centre (within a
            // tile), so the loop actively grabs squadrats rather than just crossing
            // whatever it happens to pass.
            const snapToNewTiles = (anchorsByLeg) =>
                anchorsByLeg.map((arr) =>
                    arr.map(([lng, lat]) => {
                        const { x, y } = lngLatToTile(lat, lng, Z);
                        let best = null;
                        let bestD = Infinity;
                        for (let dx = -1; dx <= 1; dx++) {
                            for (let dy = -1; dy <= 1; dy++) {
                                if (visited.has(tileKey(x + dx, y + dy))) continue;
                                const c = tileCenter(x + dx, y + dy, Z);
                                const d = Math.hypot(c.lng - lng, c.lat - lat);
                                if (d < bestD) {
                                    bestD = d;
                                    best = [c.lng, c.lat];
                                }
                            }
                        }
                        return best || [lng, lat];
                    })
                );

            // Prefer-new-roads variant: snap each anchor onto the LEAST-ridden nearby
            // tile (visit count 0 = never ridden wins, then rarely), biasing the whole
            // loop onto fresh terrain.
            const snapToLowFreq = (anchorsByLeg) =>
                anchorsByLeg.map((arr) =>
                    arr.map(([lng, lat]) => {
                        const { x, y } = lngLatToTile(lat, lng, Z);
                        let best = null;
                        let bestF = Infinity;
                        let bestD = Infinity;
                        for (let dx = -1; dx <= 1; dx++) {
                            for (let dy = -1; dy <= 1; dy++) {
                                const f = freq.get(tileKey(x + dx, y + dy)) || 0;
                                const c = tileCenter(x + dx, y + dy, Z);
                                const d = Math.hypot(c.lng - lng, c.lat - lat);
                                if (f < bestF || (f === bestF && d < bestD)) {
                                    bestF = f;
                                    bestD = d;
                                    best = [c.lng, c.lat];
                                }
                            }
                        }
                        return best || [lng, lat];
                    })
                );

            const snapForGoal = preferNewRoads ? snapToLowFreq : snapToNewTiles;

            const N = Math.max(2, MAX_COORDS - waypoints.length);
            const rMax = Math.min(Math.max(targetM / 4, 5000), 20000);

            let calls = 0;
            let best = base;
            let bestErr = Math.abs(base.distanceMeters - targetM);
            let bestR = 0;
            const consider = (rt, r, count) => {
                if (!rt) return;
                const err = Math.abs(rt.distanceMeters - targetM);
                if (err < bestErr) {
                    best = rt;
                    bestErr = err;
                    bestR = r;
                    insertedCount = count;
                }
            };
            const evalGeo = async (r) => {
                const { finalCoords, radiuses, count } = buildLoopCoords(loopAnchors(waypoints, r, N));
                try {
                    const rt = await routing.getRoute(finalCoords, mode, { radiuses });
                    consider(rt, r, count);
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
                // Bracket: grow r until the loop reaches (or passes) the target.
                let lo = 0;
                let hi = 0;
                let r = Math.min(Math.max(targetM / 40, 400), rMax);
                let reached = false;
                while (calls < MAX_ROUTING_CALLS) {
                    const rt = await evalGeo(r);
                    calls++;
                    if (rt && rt.distanceMeters >= targetM) {
                        hi = r;
                        reached = true;
                        break;
                    }
                    if (rt) lo = r; // successful but still short → raise the floor
                    if (r >= rMax) break;
                    r = Math.min(r * 1.8, rMax);
                }
                // Binary-search r in [lo, hi] on the actual distance.
                if (reached) {
                    let a = lo;
                    let b = hi;
                    for (let i = 0; i < 8 && calls < MAX_ROUTING_CALLS; i++) {
                        if (bestErr <= targetM * TARGET_BAND) break; // already in band
                        const mid = (a + b) / 2;
                        const rt = await evalGeo(mid);
                        calls++;
                        if (!rt) {
                            b = mid;
                            continue;
                        }
                        if (rt.distanceMeters < targetM) a = mid;
                        else b = mid;
                    }
                }

                // Final best-effort: pull anchors onto nearby unvisited tiles, but
                // only keep it if we stay within the ±5% band.
                if (best !== base && calls < MAX_ROUTING_CALLS) {
                    const snapped = buildLoopCoords(snapForGoal(loopAnchors(waypoints, bestR, N)));
                    try {
                        const rt = await routing.getRoute(snapped.finalCoords, mode, { radiuses: snapped.radiuses });
                        if (rt && Math.abs(rt.distanceMeters - targetM) <= targetM * TARGET_BAND) {
                            best = rt;
                            insertedCount = snapped.count;
                        }
                    } catch (err) {
                        /* keep the geometric best */
                    }
                }

                route = best;
                if (bestErr > targetM * TARGET_BAND) {
                    warnings.push(
                        `Kon de streefafstand niet binnen 5% halen: ~${Math.round(route.distanceMeters / 1000)} km bij streef ${Math.round(targetM / 1000)} km. Probeer een ander streefgetal of andere punten.`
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
