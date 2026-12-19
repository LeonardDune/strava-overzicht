const express = require('express');
const NodeCache = require('node-cache');
const polyline = require('@mapbox/polyline');
const path = require('path');
const { readActivitiesWithDetail } = require('../services/strava');
const { visitedTiles, tileCenter, tileToBounds } = require(path.join(__dirname, '..', '..', 'shared', 'tiles'));
const { maxSquareInfo } = require('../utils/maxSquare');
const { athleteKey, invalidateAthlete } = require('../utils/athleteCache');
const { getSettings } = require('../services/settings');

const router = express.Router();
const cache = new NodeCache({ stdTTL: 3600 });
const Z = 14; // squadrats

/** Fractional z14 tile coordinates of a lat/lng. */
function fracTile(lat, lng) {
    const n = Math.pow(2, Z);
    const latRad = (lat * Math.PI) / 180;
    return {
        fx: ((lng + 180) / 360) * n,
        fy: ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n,
    };
}

/** Geographic bounds of a tile block x0..x1, y0..y1 (y grows south). */
function blockBounds(x0, y0, x1, y1) {
    const nw = tileToBounds(x0, y0, Z);
    const se = tileToBounds(x1, y1, Z);
    return { north: nw.north, west: nw.west, south: se.south, east: se.east };
}

/**
 * GET /api/maxsquare
 * The athlete's largest solid block of visited squadrats and the unvisited tiles
 * needed to grow it to the next size — the target for a "grow my max square" ride.
 */
router.get('/', async (req, res) => {
    try {
        // Home (if set) decides which of the four growth windows is cheapest to
        // ride; it is part of the cache key so moving home re-picks the window.
        let home = null;
        try {
            home = getSettings(req.athleteId).home;
        } catch {
            home = null;
        }
        const cacheKey = athleteKey(req.athleteId, 'maxsquare') + (home ? `:${home.lat.toFixed(4)},${home.lng.toFixed(4)}` : '');
        let payload = cache.get(cacheKey);
        if (!payload) {
            const activities = await readActivitiesWithDetail(req.athleteId);
            const visited = visitedTiles(activities, Z, polyline.decode);
            const from = home ? fracTile(home.lat, home.lng) : null;
            const info = maxSquareInfo(visited, from ? { from } : {});

            const square = info.square.size > 0
                ? { ...info.square, bounds: blockBounds(info.square.x0, info.square.y0, info.square.x1, info.square.y1) }
                : { size: 0 };
            const needed = info.needed.map((key) => {
                const [x, y] = key.split(',').map(Number);
                const c = tileCenter(x, y, Z);
                return { key, x, y, lat: c.lat, lng: c.lng };
            });

            payload = {
                zoom: Z,
                square,
                nextSize: info.nextSize,
                window: info.window && { ...info.window, bounds: blockBounds(info.window.x0, info.window.y0, info.window.x1, info.window.y1) },
                needed,
            };
            cache.set(cacheKey, payload);
        }
        res.json(payload);
    } catch (err) {
        console.error('Error in /api/maxsquare:', err.message);
        res.status(500).json({ error: 'Kon de max square niet berekenen.' });
    }
});

/** Clears an athlete's cached result (all when omitted). Call when their activity cache changes. */
router.invalidateCache = (athleteId) => invalidateAthlete(cache, athleteId);

module.exports = router;
