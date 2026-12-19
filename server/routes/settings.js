const express = require('express');
const settings = require('../services/settings');

const router = express.Router();

function handle(fn) {
    return (req, res) => {
        try {
            fn(req, res);
        } catch (err) {
            console.error('Settings error:', err.message);
            res.status(500).json({ error: 'Instellingen zijn tijdelijk niet beschikbaar.' });
        }
    };
}

// GET /api/settings — { home, presets }
router.get('/', handle((req, res) => res.json(settings.getSettings(req.athleteId))));

// PUT /api/settings/home — body { lat, lng } or { home: null } to clear.
router.put('/home', handle((req, res) => {
    const body = req.body || {};
    if (body.home === null) return res.json(settings.setHome(req.athleteId, null));
    const home = settings.parseLatLng(body);
    if (!home) return res.status(400).json({ error: 'Ongeldige locatie.' });
    res.json(settings.setHome(req.athleteId, home));
}));

// POST /api/settings/presets — body { name, options, fromHome }
router.post('/presets', handle((req, res) => {
    const preset = settings.addPreset(req.athleteId, req.body || {});
    if (!preset) {
        return res.status(400).json({ error: `Naam ontbreekt, of je hebt al ${settings.MAX_PRESETS} voorkeuren.` });
    }
    res.status(201).json({ preset });
}));

// PUT /api/settings/presets/:id — body with any of { name, options, fromHome }
router.put('/presets/:id', handle((req, res) => {
    const exists = settings.getSettings(req.athleteId).presets.some((p) => p.id === req.params.id);
    if (!exists) return res.status(404).json({ error: 'Niet gevonden.' });
    const preset = settings.updatePreset(req.athleteId, req.params.id, req.body || {});
    if (!preset) return res.status(400).json({ error: 'Naam ontbreekt.' });
    res.json({ preset });
}));

// DELETE /api/settings/presets/:id
router.delete('/presets/:id', handle((req, res) => {
    if (!settings.deletePreset(req.athleteId, req.params.id)) return res.status(404).json({ error: 'Niet gevonden.' });
    res.status(204).end();
}));

module.exports = router;
