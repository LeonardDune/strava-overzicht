const axios = require('axios');

/**
 * Wind forecast from Open-Meteo (EPIC 28 F28.1).
 *
 * Free for non-commercial use, no API key, 10,000 calls a day. The data is
 * CC BY 4.0: the app shows "Winddata: Open-Meteo" wherever it is used.
 *
 * One call returns the hourly forecast (wind speed, direction and gusts at
 * 10 m) for today and the next two days at one location. Results are cached
 * per ~10 km square (0.1°) for an hour, so planning a few routes in the same
 * area costs one call.
 *
 * WIND=off switches the source off; OPEN_METEO_URL points at another
 * (e.g. self-hosted) instance.
 */
const BASE = () => (process.env.OPEN_METEO_URL || 'https://api.open-meteo.com').replace(/\/+$/, '');
const CACHE_MS = 60 * 60 * 1000;
const FORECAST_DAYS = 3;
const TIMEOUT_MS = 5000;

const cache = new Map(); // key → { at, data }

function isEnabled() {
    return (process.env.WIND || '').toLowerCase() !== 'off';
}

/** Cache key: the ~10 km square the point lies in. */
function cellKey(lat, lng) {
    return `${Math.round(lat * 10)},${Math.round(lng * 10)}`;
}

/**
 * @typedef {{ times: number[], speed: number[], direction: number[], gusts: number[], lat: number, lng: number }} WindForecast
 *   times in ms since epoch (hourly), speed and gusts in m/s, direction in
 *   degrees the wind comes FROM (meteorological convention).
 */

/** Open-Meteo's JSON → WindForecast, dropping hours with missing values. */
function parseForecast(data) {
    const h = data?.hourly;
    if (!h || !Array.isArray(h.time)) throw new Error('Open-Meteo: geen uurlijkse verwachting in het antwoord.');
    const out = { times: [], speed: [], direction: [], gusts: [], lat: data.latitude, lng: data.longitude };
    h.time.forEach((t, i) => {
        const s = h.wind_speed_10m?.[i];
        const d = h.wind_direction_10m?.[i];
        if (typeof t !== 'number' || typeof s !== 'number' || typeof d !== 'number') return;
        out.times.push(t * 1000);
        out.speed.push(s);
        out.direction.push(d);
        out.gusts.push(typeof h.wind_gusts_10m?.[i] === 'number' ? h.wind_gusts_10m[i] : s);
    });
    if (!out.times.length) throw new Error('Open-Meteo: lege verwachting.');
    return out;
}

/**
 * Hourly wind forecast around a point.
 * @param {number} lat
 * @param {number} lng
 * @param {{ now?: number }} [opts] - clock override for tests
 * @returns {Promise<WindForecast>}
 */
async function getWindForecast(lat, lng, { now = Date.now() } = {}) {
    const key = cellKey(lat, lng);
    const hit = cache.get(key);
    if (hit && now - hit.at < CACHE_MS) return hit.data;
    const res = await axios.get(`${BASE()}/v1/forecast`, {
        params: {
            // Centre of the cache square, so every point in it gets the same answer.
            latitude: Math.round(lat * 10) / 10,
            longitude: Math.round(lng * 10) / 10,
            hourly: 'wind_speed_10m,wind_direction_10m,wind_gusts_10m',
            wind_speed_unit: 'ms',
            timeformat: 'unixtime',
            timezone: 'GMT',
            forecast_days: FORECAST_DAYS,
        },
        timeout: TIMEOUT_MS,
    });
    const data = parseForecast(res.data);
    cache.set(key, { at: now, data });
    // Keep the cache small: drop entries older than the cache window.
    if (cache.size > 200) {
        for (const [k, v] of cache) if (now - v.at >= CACHE_MS) cache.delete(k);
    }
    return data;
}

function clearCache() {
    cache.clear();
}

module.exports = { isEnabled, getWindForecast, parseForecast, cellKey, clearCache };
