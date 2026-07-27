const express = require('express');
const path = require('path');
const polyline = require('@mapbox/polyline');
const routing = require('../services/routing');
const { readActivitiesFromCache } = require('../services/strava');
const { tilesInBounds, pointInPolygon, radiusBounds, greedyTour, haversineMeters } = require('../utils/planner');
const { visitedTiles } = require(path.join(__dirname, '..', '..', 'shared', 'tiles'));

const router = express.Router();

const Z = 14; // squadrats
const MAX_CANDIDATES = 48; // keep the ORS matrix within free-tier limits
const MAX_KM = 300;

function bboxOfRing(ring) {
    let north = -90;
    let south = 90;
    let east = -180;
    let west = 180;
    for (const [lng, lat] of ring) {
        if (lat > north) north = lat;
        if (lat < south) south = lat;
        if (lng > east) east = lng;
        if (lng < west) west = lng;
    }
    return { north, south, east, west };
}

/**
 * POST /api/plan
 * Body: { start:{lat,lng}, maxKm, mode, tripType:'round'|'one-way' }
 * Plans a route that visits as many not-yet-visited squadrats (z14 tiles) as
 * possible within the distance budget, for the chosen travel mode.
 */
router.post('/', async (req, res) => {
    const { start, maxKm, mode, tripType } = req.body || {};

    // --- validation ---
    if (!start || typeof start.lat !== 'number' || typeof start.lng !== 'number') {
        return res.status(400).json({ error: 'Een geldig startpunt (lat/lng) is verplicht.' });
    }
    const profile = routing.profileFor(mode);
    if (!profile) {
        return res.status(400).json({ error: `Modus '${mode}' wordt niet ondersteund (zwemmen kan niet worden gepland).` });
    }
    const km = Number(maxKm);
    if (!Number.isFinite(km) || km <= 0) {
        return res.status(400).json({ error: 'maxKm moet een positief getal zijn.' });
    }
    if (km > MAX_KM) {
        return res.status(400).json({ error: `maxKm is begrensd op ${MAX_KM}.` });
    }
    const round = tripType !== 'one-way';

    if (!routing.isConfigured()) {
        return res.status(503).json({
            error: 'Routeplanning is niet geconfigureerd: ORS_API_KEY ontbreekt. Zet die in .env en herstart de server.',
        });
    }

    const warnings = [];
    const budgetMeters = km * 1000;
    const rangeMeters = round ? budgetMeters / 2 : budgetMeters;

    try {
        // --- visited tiles ---
        const activities = await readActivitiesFromCache();
        const visited = visitedTiles(activities, Z, polyline.decode);

        // --- reachable region: isochrone, with a bbox fallback ---
        let ring = null;
        try {
            ring = await routing.getIsochrone(start, rangeMeters, profile);
        } catch (e) {
            warnings.push('Isochroon niet beschikbaar; bereik geschat met een bounding-box.');
        }
        const bounds = ring ? bboxOfRing(ring) : radiusBounds(start, rangeMeters);

        // --- candidate tiles: unvisited and within reach ---
        let candidates = tilesInBounds(bounds, Z).filter((t) => {
            if (visited.has(t.key)) return false;
            if (ring) return pointInPolygon([t.center.lng, t.center.lat], ring);
            return haversineMeters([start.lat, start.lng], [t.center.lat, t.center.lng]) <= rangeMeters;
        });

        if (candidates.length === 0) {
            return res.json({
                route: null,
                newTiles: [],
                stats: { distanceKm: 0, newTileCount: 0, candidateCount: 0, unreachableCount: 0 },
                warnings: [...warnings, 'Geen niet-aangetikte squadrats binnen bereik.'],
            });
        }

        // Cap to the nearest candidates to keep the distance matrix small.
        if (candidates.length > MAX_CANDIDATES) {
            candidates.sort(
                (a, b) =>
                    haversineMeters([start.lat, start.lng], [a.center.lat, a.center.lng]) -
                    haversineMeters([start.lat, start.lng], [b.center.lat, b.center.lng])
            );
            candidates = candidates.slice(0, MAX_CANDIDATES);
            warnings.push(`Veel kandidaten; beperkt tot de ${MAX_CANDIDATES} dichtstbijzijnde niet-aangetikte tegels.`);
        }

        // --- distance matrix (start + candidate centres) ---
        const locations = [[start.lng, start.lat], ...candidates.map((t) => [t.center.lng, t.center.lat])];
        const matrix = await routing.getMatrix(locations, profile);
        const unreachableCount = candidates.filter((_, i) => matrix[0][i + 1] == null).length;

        // --- greedy orienteering ---
        const { selected } = greedyTour(matrix, budgetMeters, round ? 'round' : 'one-way');
        if (selected.length === 0) {
            return res.json({
                route: null,
                newTiles: [],
                stats: { distanceKm: 0, newTileCount: 0, candidateCount: candidates.length, unreachableCount },
                warnings: [...warnings, 'Budget te klein om een niet-aangetikte tegel te bereiken.'],
            });
        }

        const selectedTiles = selected.map((i) => candidates[i - 1]);

        // --- snap to a real on-road route ---
        const routeCoords = [
            [start.lng, start.lat],
            ...selectedTiles.map((t) => [t.center.lng, t.center.lat]),
        ];
        if (round) routeCoords.push([start.lng, start.lat]);
        const route = await routing.getRoute(routeCoords, profile);

        res.json({
            route: { geometry: route.geometry, distanceMeters: route.distanceMeters },
            newTiles: selectedTiles.map((t) => t.key),
            stats: {
                distanceKm: Math.round((route.distanceMeters / 1000) * 10) / 10,
                newTileCount: selectedTiles.length,
                candidateCount: candidates.length,
                unreachableCount,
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
