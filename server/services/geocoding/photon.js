const axios = require('axios');

/**
 * Photon geocoder (self-hosted, EPIC 17 F17.1).
 *
 * Photon is built for search-as-you-type on OSM data. Reached over HTTP at
 * PHOTON_URL (e.g. http://photon:2322), see docker-compose.photon.yml.
 * Coordinates come back as GeoJSON ([lng, lat]).
 */
const BASE = () => (process.env.PHOTON_URL || '').replace(/\/+$/, '');

const id = 'photon';

function isConfigured() {
    return !!process.env.PHOTON_URL;
}

/** "Straat 12, 1234 AB Plaats" style secondary line from Photon properties. */
function sublabelOf(p) {
    const street = p.street ? [p.street, p.housenumber].filter(Boolean).join(' ') : null;
    const place = [p.postcode, p.city || p.town || p.village || p.district].filter(Boolean).join(' ');
    const parts = [street, place, p.state, p.country].filter(Boolean);
    // Drop the part that just repeats the name (e.g. a city result).
    return [...new Set(parts)].filter((x) => x !== p.name).join(', ');
}

/**
 * @param {string} query
 * @param {{lat:number,lng:number}|null} near - bias results toward this point
 * @param {number} limit
 * @returns {Promise<Array<{label:string, sublabel:string, lat:number, lng:number, kind:string|null}>>}
 */
async function search(query, near, limit) {
    const params = { q: query, limit };
    if (near) {
        params.lat = near.lat;
        params.lon = near.lng;
    }
    const res = await axios.get(`${BASE()}/api`, { params, timeout: 5000 });
    const features = Array.isArray(res.data?.features) ? res.data.features : [];
    return features
        .filter((f) => Array.isArray(f?.geometry?.coordinates))
        .map((f) => {
            const p = f.properties || {};
            const [lng, lat] = f.geometry.coordinates;
            const label = p.name || [p.street, p.housenumber].filter(Boolean).join(' ') || p.city || 'Onbekende plek';
            return { label, sublabel: sublabelOf({ ...p, name: label }), lat, lng, kind: p.osm_value || p.type || null };
        });
}

module.exports = { id, isConfigured, search, sublabelOf };
