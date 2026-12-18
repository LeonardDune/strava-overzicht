const axios = require('axios');

/**
 * OpenRouteService geocoder (Pelias autocomplete), the fallback when no
 * self-hosted Photon is configured. Reuses ORS_API_KEY from the routing layer.
 */
const BASE = () => process.env.ORS_URL || 'https://api.openrouteservice.org';

const id = 'ors';

function isConfigured() {
    return !!process.env.ORS_API_KEY;
}

/**
 * @param {string} query
 * @param {{lat:number,lng:number}|null} near
 * @param {number} limit
 */
async function search(query, near, limit) {
    const params = { text: query, size: limit };
    if (near) {
        params['focus.point.lat'] = near.lat;
        params['focus.point.lon'] = near.lng;
    }
    const res = await axios.get(`${BASE()}/geocode/autocomplete`, {
        params,
        headers: { Authorization: process.env.ORS_API_KEY },
        timeout: 5000,
    });
    const features = Array.isArray(res.data?.features) ? res.data.features : [];
    return features
        .filter((f) => Array.isArray(f?.geometry?.coordinates))
        .map((f) => {
            const p = f.properties || {};
            const [lng, lat] = f.geometry.coordinates;
            const label = p.name || p.label || 'Onbekende plek';
            // Pelias' label is "name, locality, region, country"; drop the leading name.
            const rest = (p.label || '').startsWith(`${label}, `) ? p.label.slice(label.length + 2) : '';
            return { label, sublabel: rest, lat, lng, kind: p.layer || null };
        });
}

module.exports = { id, isConfigured, search };
