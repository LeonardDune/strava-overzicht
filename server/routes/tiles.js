const express = require('express');
const NodeCache = require('node-cache');
const polyline = require('@mapbox/polyline');
const path = require('path');
const { readActivitiesWithDetail, detailProgress } = require('../services/strava');
const { athleteKey, invalidateAthlete } = require('../utils/athleteCache');
// Single source of truth for tile math, shared with the browser (UMD module).
const { visitedTiles } = require(path.join(__dirname, '..', '..', 'shared', 'tiles'));

const router = express.Router();
const tilesCache = new NodeCache({ stdTTL: 3600 }); // 1 hour

const DEFAULT_ZOOM = 14; // squadrats
const MIN_ZOOM = 1;
const MAX_ZOOM = 20;

/**
 * GET /api/tiles?zoom=14
 * Returns the set of tiles the athlete has visited, derived from the cached
 * activity history. Zoom 14 = squadrats, zoom 17 = squadratinhos.
 */
router.get('/', async (req, res) => {
    let zoom = parseInt(req.query.zoom, 10);
    if (Number.isNaN(zoom)) zoom = DEFAULT_ZOOM;
    if (zoom < MIN_ZOOM || zoom > MAX_ZOOM) {
        return res.status(400).json({ error: `zoom must be between ${MIN_ZOOM} and ${MAX_ZOOM}` });
    }

    try {
        const cacheKey = athleteKey(req.athleteId, `tiles_${zoom}`);
        let tiles = tilesCache.get(cacheKey);

        if (!tiles) {
            const activities = await readActivitiesWithDetail(req.athleteId);
            tiles = Array.from(visitedTiles(activities, zoom, polyline.decode));
            tilesCache.set(cacheKey, tiles);
        }

        res.json({ zoom, count: tiles.length, tiles });
    } catch (err) {
        console.error('Error in /api/tiles endpoint:', err.message);
        res.status(500).json({ error: 'Failed to compute visited tiles.' });
    }
});

/**
 * GET /api/tiles/detail-status
 * How many activities with a route already have their full GPS track
 * (accurate tiles, F4.1.7): `{ total, done }`.
 */
router.get('/detail-status', async (req, res) => {
    try {
        await readActivitiesWithDetail(req.athleteId); // imports an old JSON cache on first use
        res.json(detailProgress(req.athleteId));
    } catch (err) {
        console.error('Error in /api/tiles/detail-status:', err.message);
        res.status(500).json({ error: 'Failed to read detail progress.' });
    }
});

/** Clears an athlete's cached tile sets (all when omitted). Call when their activity cache changes. */
router.invalidateCache = (athleteId) => invalidateAthlete(tilesCache, athleteId);

module.exports = router;
