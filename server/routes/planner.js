const express = require('express');
const path = require('path');
const polyline = require('@mapbox/polyline');
const routing = require('../services/routing');
const { readActivitiesFromCache } = require('../services/strava');
const { tilesInBounds, nearestOnPath, haversineMeters } = require('../utils/planner');
const { visitedTiles, polylineToTiles } = require(path.join(__dirname, '..', '..', 'shared', 'tiles'));

const router = express.Router();

const Z = 14; // squadrats
const MAX_COORDS = 48; // keep ORS directions within limits
const DETOUR_RADIUS_M = 700; // corridor half-width for candidate tiles
const MAX_DETOUR_KM = 100;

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
 *   maxDetourKm:number         // extra budget for detours (squadrats only)
 * }
 */
router.post('/', async (req, res) => {
    const { points, mode, roundTrip, squadrats, maxDetourKm } = req.body || {};

    if (!Array.isArray(points) || points.length < 2) {
        return res.status(400).json({ error: 'Kies minstens een begin- en eindpunt.' });
    }
    if (points.some((p) => !p || typeof p.lat !== 'number' || typeof p.lng !== 'number')) {
        return res.status(400).json({ error: 'Ongeldig punt (lat/lng ontbreekt).' });
    }
    const profile = routing.profileFor(mode);
    if (!profile) {
        return res.status(400).json({ error: `Modus '${mode}' wordt niet ondersteund (zwemmen kan niet worden gepland).` });
    }
    const detourM = Math.min(Math.max(Number(maxDetourKm) || 0, 0), MAX_DETOUR_KM) * 1000;

    if (!routing.isConfigured()) {
        return res.status(503).json({
            error: 'Routeplanning is niet geconfigureerd: ORS_API_KEY ontbreekt. Zet die in .env en herstart de server.',
        });
    }

    const warnings = [];

    try {
        // Ordered waypoints, optionally closing the loop back to start.
        const waypoints = points.map((p) => [p.lng, p.lat]);
        if (roundTrip) waypoints.push([points[0].lng, points[0].lat]);

        const activities = await readActivitiesFromCache();
        const visited = visitedTiles(activities, Z, polyline.decode);

        // Base route through the user's waypoints.
        let route = await routing.getRoute(waypoints, profile);
        let insertedCount = 0;

        // Stap B: weave unvisited tiles that lie in a corridor along the route.
        if (squadrats && detourM > 0) {
            const routePath = route.geometry.coordinates.map(([lng, lat]) => [lat, lng]);

            // Candidate unvisited tiles near the route.
            const candidates = tilesInBounds(bboxOfLatLngs(routePath), Z)
                .filter((t) => !visited.has(t.key))
                .map((t) => ({ ...t, np: nearestOnPath([t.center.lat, t.center.lng], routePath) }))
                .filter((t) => t.np.dist <= DETOUR_RADIUS_M);

            // Greedy by cheapest detour (out-and-back estimate), keep them in
            // route order, and respect the extra-distance budget and coord cap.
            candidates.sort((a, b) => a.np.dist - b.np.dist);
            const roomForCoords = MAX_COORDS - waypoints.length;
            let spent = 0;
            const chosen = [];
            for (const t of candidates) {
                if (chosen.length >= roomForCoords) break;
                const cost = 2 * t.np.dist; // rough out-and-back
                if (spent + cost > detourM) continue;
                spent += cost;
                chosen.push(t);
            }

            if (chosen.length > 0) {
                // Positions of the base waypoints along the route.
                const wpAlong = waypoints.map((w) => nearestOnPath([w[1], w[0]], routePath).along);
                const items = [
                    ...waypoints.map((w, i) => ({ coord: w, along: wpAlong[i], base: true })),
                    ...chosen.map((t) => ({ coord: [t.center.lng, t.center.lat], along: t.np.along, base: false })),
                ].sort((a, b) => a.along - b.along);

                const finalCoords = items.map((it) => it.coord);
                route = await routing.getRoute(finalCoords, profile);
                insertedCount = chosen.length;
            } else {
                warnings.push('Geen niet-aangetikte squadrats in een korte omweg langs deze route.');
            }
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
            },
            warnings,
        });
    } catch (err) {
        const detail = err.response ? JSON.stringify(err.response.data) : err.message;
        console.error('Error in /api/plan:', detail);
        res.status(502).json({ error: 'Routeplanning mislukt (routing-service).', detail });
    }
});

module.exports = router;
