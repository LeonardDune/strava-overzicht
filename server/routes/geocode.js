const express = require('express');
const NodeCache = require('node-cache');
const geocoding = require('../services/geocoding');

/**
 * GET /api/geocode?q=<text>&lat=<n>&lng=<n>
 * → { results: [{label, sublabel, lat, lng, kind}], engine }
 *
 * Search-as-you-type for planner start/waypoints (EPIC 17 F17.1). lat/lng is
 * optional and biases results toward that point (the map centre).
 */
const router = express.Router();

const MIN_QUERY = 2;
const MAX_QUERY = 200;
const LIMIT = 6;
// Typing produces the same prefixes again and again; a short cache spares the
// geocoder (and the ORS day quota). Bias is rounded to ~1 km so a slightly
// panned map still hits the cache.
const cache = new NodeCache({ stdTTL: 600, maxKeys: 5000 });

router.get('/', async (req, res) => {
    const q = String(req.query.q || '').trim();
    if (q.length < MIN_QUERY) return res.json({ results: [], engine: null });
    if (q.length > MAX_QUERY) return res.status(400).json({ error: 'Zoekterm is te lang.' });

    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    const near =
        Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
            ? { lat: Math.round(lat * 100) / 100, lng: Math.round(lng * 100) / 100 }
            : null;

    if (!geocoding.isConfigured()) {
        return res.status(503).json({ error: 'Zoeken is niet geconfigureerd: stel PHOTON_URL of ORS_API_KEY in.' });
    }

    const key = `${q.toLowerCase()}|${near ? `${near.lat},${near.lng}` : ''}`;
    const hit = cache.get(key);
    if (hit) return res.json(hit);

    try {
        const out = await geocoding.search(q, near, LIMIT);
        try {
            cache.set(key, out);
        } catch {
            // maxKeys reached: serve uncached rather than fail.
        }
        res.json(out);
    } catch (err) {
        console.error('[geocode]', err.message);
        res.status(502).json({ error: 'Zoeken mislukt; probeer het zo nog eens.' });
    }
});

module.exports = router;
