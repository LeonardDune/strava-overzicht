const express = require('express');
const path = require('path');
const polyline = require('@mapbox/polyline');
const routing = require('../services/routing');
const { readActivitiesFromCache } = require('../services/strava');
const { tilesInBounds, nearestOnPath, chooseDetourTiles, sideOfSegment } = require('../utils/planner');
const { visitedTiles, polylineToTiles } = require(path.join(__dirname, '..', '..', 'shared', 'tiles'));

const router = express.Router();

const Z = 14; // squadrats
const MAX_COORDS = 50; // keep within routing-engine per-request location limits
const DETOUR_RADIUS_MIN = 500; // corridor half-width: floor (m)
const DETOUR_RADIUS_MAX = 4000; // corridor half-width: ceiling, avoids wild off-route jumps (m)
const MAX_ENRICH_ROUTES = 6; // passes spent converging on the target (route + widen)
const MAX_TARGET_KM = 400;
// Snap limits (metres). Kept small so we never force the route onto a distant
// car road: a waypoint/tile only attaches to a road that is genuinely nearby.
const WP_SNAP_M = 1000; // user waypoints (they intend to reach roughly there)
const TILE_SNAP_M = 500; // squadrats detour tiles (must be close to a road)

function bboxOfLatLngs(latlngs, pad = 0.01) {
    let north = -90;
    let south = 90;
    let east = -180;
    let west = 180;
    for (const [lat, lng] of latlngs) {
        if (lat > north) north = lat;
        if (lat < south) south = lat;
        if (lng > east) east = lng;
        if (lng < west) west = lng;
    }
    return { north: north + pad, south: south - pad, east: east + pad, west: west - pad };
}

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
 *   squadrats:boolean,         // insert unvisited-tile detours
 *   targetKm:number            // aimed total distance; detours fill up to it
 * }
 */
router.post('/', async (req, res) => {
    const { points, mode, roundTrip, squadrats, targetKm } = req.body || {};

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

        // Stap B: pad the route toward the target distance with unvisited tiles in
        // a corridor along it. Detour budget = target − base length.
        const detourBudget = squadrats ? targetM - base.distanceMeters : 0;
        if (squadrats && detourBudget > 0) {
            const routePath = base.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
            const routeLen = base.distanceMeters;

            // Monotonic along-positions of the base waypoints (handles the
            // round-trip return, whose coordinate equals the start).
            const wpAlong = [];
            let cursor = 0;
            for (const w of waypoints) {
                const r = nearestOnPath([w[1], w[0]], routePath, cursor);
                wpAlong.push(r.along);
                cursor = r.idx;
            }

            // Give each leg a single side so its detours form a smooth outward arc
            // instead of a left-right zig-zag "comb". Alternating the side per leg
            // makes a round trip (out then back) bulge to opposite sides — a real
            // loop with a varied return rather than retracing the same roads.
            const legOf = (along) => {
                for (let i = 0; i < waypoints.length - 1; i++) {
                    if (along >= wpAlong[i] && along < wpAlong[i + 1]) return i;
                }
                return waypoints.length - 2;
            };
            const desiredSide = (leg) => (leg % 2 === 0 ? 1 : -1);
            const onWantedSide = (t) => {
                const i = legOf(t.np.along);
                const s = sideOfSegment(waypoints[i], waypoints[i + 1], [t.center.lng, t.center.lat]);
                return s === 0 || s === desiredSide(i);
            };

            // Place chosen tiles into their leg by along-position, keeping waypoint
            // order (incl. the return-to-start). Per-point snap radius: generous for
            // user waypoints, tight for detour tiles so they never drag the route
            // onto a far car road.
            const buildCoords = (chosen) => {
                const finalCoords = [waypoints[0]];
                const radiuses = [WP_SNAP_M];
                for (let i = 0; i < waypoints.length - 1; i++) {
                    const legTiles = chosen
                        .filter((t) => t.np.along >= wpAlong[i] && t.np.along < wpAlong[i + 1])
                        .sort((a, b) => a.np.along - b.np.along);
                    for (const t of legTiles) {
                        finalCoords.push([t.center.lng, t.center.lat]);
                        radiuses.push(TILE_SNAP_M);
                    }
                    finalCoords.push(waypoints[i + 1]);
                    radiuses.push(WP_SNAP_M);
                }
                return { finalCoords, radiuses };
            };

            // Converge on the target using the ACTUAL routed distance. Each pass adds
            // detours sized to the remaining gap and re-routes; when the corridor is
            // exhausted but we're still short, we WIDEN it so the route may reach
            // farther tiles (bigger loops) — up to a ceiling that scales with the
            // target. Bounded number of routing calls keeps latency in check.
            const roomForCoords = MAX_COORDS - waypoints.length;
            const perSlot = detourBudget / Math.max(roomForCoords, 1);
            const radiusMax = Math.min(Math.max(targetM / 8, DETOUR_RADIUS_MAX), 12000);
            let radius = Math.min(Math.max((perSlot / 2) * 1.6, DETOUR_RADIUS_MIN), radiusMax);

            const chosenTiles = [];
            const chosenKeys = new Set();
            let unroutable = false;
            for (let pass = 0; pass < MAX_ENRICH_ROUTES; pass++) {
                const remaining = targetM - route.distanceMeters;
                const slotsLeft = roomForCoords - chosenKeys.size;
                if (remaining <= targetM * 0.05 || slotsLeft <= 0) break;

                const padDeg = radius / 111000 + 0.003;
                const pool = tilesInBounds(bboxOfLatLngs(routePath, padDeg), Z)
                    .filter((t) => !visited.has(t.key) && !chosenKeys.has(t.key))
                    .map((t) => ({ ...t, np: nearestOnPath([t.center.lat, t.center.lng], routePath) }))
                    .filter((t) => t.np.dist <= radius && onWantedSide(t));

                // Approach the target in steps (not all remaining slots at once) so
                // a widened pass full of far tiles can't wildly overshoot; the next
                // pass re-measures and tops up.
                const slotsThisPass = Math.max(1, Math.ceil(slotsLeft * 0.6));
                const add = chooseDetourTiles(pool, routeLen, remaining, slotsThisPass);
                if (add.length === 0) {
                    if (radius >= radiusMax) break; // nothing left to reach
                    radius = Math.min(radius * 1.4, radiusMax); // widen gently and retry
                    continue;
                }
                for (const t of add) {
                    chosenTiles.push(t);
                    chosenKeys.add(t.key);
                }
                const { finalCoords, radiuses } = buildCoords(chosenTiles);
                try {
                    route = await routing.getRoute(finalCoords, mode, { radiuses });
                    insertedCount = chosenTiles.length;
                } catch (err) {
                    // An inserted tile was unroutable — keep the best route so far.
                    unroutable = true;
                    break;
                }
                // Still well short? Widen the corridor for the next pass.
                if (route.distanceMeters < targetM * 0.9) {
                    radius = Math.min(radius * 1.3, radiusMax);
                }
            }

            if (insertedCount === 0) {
                warnings.push(
                    unroutable
                        ? 'Sommige squadrats-omwegen waren niet bereikbaar en zijn overgeslagen.'
                        : 'Geen niet-aangetikte squadrats in een korte omweg langs deze route.'
                );
            } else if (route.distanceMeters < targetM * 0.85) {
                warnings.push(
                    `Kon met de niet-aangetikte squadrats in de buurt maar ~${Math.round(route.distanceMeters / 1000)} km maken (streef: ${Math.round(targetM / 1000)} km). Er zijn te weinig nog te pakken tegels langs deze route.`
                );
            }
        } else if (squadrats && targetM > 0 && detourBudget <= 0) {
            warnings.push(
                `Je route door de punten is al ~${Math.round(base.distanceMeters / 1000)} km; verhoog de streefafstand voor squadrats-omwegen.`
            );
        }

        const newTiles = newTilesOnRoute(route.geometry, visited);

        res.json({
            route: { geometry: route.geometry, distanceMeters: route.distanceMeters },
            newTiles,
            stats: {
                distanceKm: Math.round((route.distanceMeters / 1000) * 10) / 10,
                newTileCount: newTiles.length,
                waypointCount: points.length,
                insertedCount,
                engine: route.engine || null,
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
