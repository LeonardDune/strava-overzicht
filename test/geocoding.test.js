import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import express from 'express';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const axios = require('axios');
const photon = require('../server/services/geocoding/photon');
const ors = require('../server/services/geocoding/ors');
const geocoding = require('../server/services/geocoding');

const ENV_KEYS = ['GEOCODER', 'PHOTON_URL', 'ORS_API_KEY'];
const saved = {};
const origGet = axios.get;

afterEach(() => {
    axios.get = origGet;
    for (const k of ENV_KEYS) {
        if (saved[k] === undefined) delete process.env[k];
        else process.env[k] = saved[k];
    }
});
for (const k of ENV_KEYS) saved[k] = process.env[k];

const photonFeature = {
    geometry: { coordinates: [5.1214, 52.0907] },
    properties: { name: 'Domtoren', street: 'Domplein', housenumber: '21', postcode: '3512 JC', city: 'Utrecht', country: 'Nederland', osm_value: 'tower' },
};

describe('Photon adapter', () => {
    it('queries /api with a location bias and normalises features', async () => {
        process.env.PHOTON_URL = 'http://photon:2322/';
        let sent;
        axios.get = async (url, cfg) => {
            sent = { url, params: cfg.params };
            return { data: { features: [photonFeature] } };
        };
        const r = await photon.search('dom', { lat: 52.09, lng: 5.12 }, 5);
        expect(sent.url).toBe('http://photon:2322/api');
        expect(sent.params).toMatchObject({ q: 'dom', limit: 5, lat: 52.09, lon: 5.12 });
        expect(r).toEqual([
            { label: 'Domtoren', sublabel: 'Domplein 21, 3512 JC Utrecht, Nederland', lat: 52.0907, lng: 5.1214, kind: 'tower' },
        ]);
    });

    it('does not repeat the name in the sublabel for a city', () => {
        expect(photon.sublabelOf({ name: 'Utrecht', city: 'Utrecht', state: 'Utrecht', country: 'Nederland' })).toBe('Nederland');
    });
});

describe('ORS adapter', () => {
    it('uses Pelias autocomplete with focus.point and strips the name from the label', async () => {
        process.env.ORS_API_KEY = 'k';
        let sent;
        axios.get = async (url, cfg) => {
            sent = { url, cfg };
            return {
                data: {
                    features: [{ geometry: { coordinates: [4.9, 52.37] }, properties: { name: 'Amsterdam', label: 'Amsterdam, NH, Nederland', layer: 'locality' } }],
                },
            };
        };
        const r = await ors.search('amst', { lat: 52, lng: 5 }, 6);
        expect(sent.url).toMatch(/\/geocode\/autocomplete$/);
        expect(sent.cfg.params).toMatchObject({ text: 'amst', size: 6, 'focus.point.lat': 52, 'focus.point.lon': 5 });
        expect(sent.cfg.headers.Authorization).toBe('k');
        expect(r[0]).toEqual({ label: 'Amsterdam', sublabel: 'NH, Nederland', lat: 52.37, lng: 4.9, kind: 'locality' });
    });
});

describe('geocoding facade', () => {
    it('prefers Photon and falls back to ORS when Photon is down', async () => {
        process.env.PHOTON_URL = 'http://photon:2322';
        process.env.ORS_API_KEY = 'k';
        delete process.env.GEOCODER;
        expect(geocoding.engineInfo()).toEqual({ primary: 'photon', fallbacks: ['ors'] });
        axios.get = async (url) => {
            if (url.includes('photon')) throw new Error('ECONNREFUSED');
            return { data: { features: [] } };
        };
        const out = await geocoding.search('x', null, 5);
        expect(out.engine).toBe('ors');
    });

    it('uses ORS alone when no Photon is configured', () => {
        delete process.env.PHOTON_URL;
        process.env.ORS_API_KEY = 'k';
        expect(geocoding.engineInfo()).toEqual({ primary: 'ors', fallbacks: [] });
    });

    it('honours GEOCODER=ors', () => {
        process.env.PHOTON_URL = 'http://photon:2322';
        process.env.ORS_API_KEY = 'k';
        process.env.GEOCODER = 'ors';
        expect(geocoding.engineInfo().primary).toBe('ors');
    });
});

describe('GET /api/geocode', () => {
    let server;
    let baseUrl;
    let calls = 0;
    const origSearch = geocoding.search;
    const origConfigured = geocoding.isConfigured;

    beforeAll(async () => {
        geocoding.isConfigured = () => true;
        geocoding.search = async (q, near) => {
            calls++;
            return { results: [{ label: q, sublabel: '', lat: near?.lat ?? 0, lng: near?.lng ?? 0, kind: null }], engine: 'photon' };
        };
        const app = express();
        app.use('/api/geocode', require('../server/routes/geocode'));
        await new Promise((resolve) => {
            server = app.listen(0, resolve);
        });
        baseUrl = `http://127.0.0.1:${server.address().port}`;
    });

    afterAll(() => {
        geocoding.search = origSearch;
        geocoding.isConfigured = origConfigured;
        return server && server.close();
    });

    it('returns no results for a too-short query without calling the geocoder', async () => {
        const res = await fetch(`${baseUrl}/api/geocode?q=a`);
        expect(await res.json()).toEqual({ results: [], engine: null });
        expect(calls).toBe(0);
    });

    it('rounds the bias and caches repeated queries', async () => {
        const a = await (await fetch(`${baseUrl}/api/geocode?q=Utrecht&lat=52.0912&lng=5.1199`)).json();
        await fetch(`${baseUrl}/api/geocode?q=utrecht&lat=52.0899&lng=5.1201`);
        expect(a.results[0]).toMatchObject({ label: 'Utrecht', lat: 52.09, lng: 5.12 });
        expect(a.engine).toBe('photon');
        expect(calls).toBe(1);
    });
});
