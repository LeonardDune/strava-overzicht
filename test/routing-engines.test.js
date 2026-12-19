import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import ors from '../server/services/routing/ors.js';
import valhalla from '../server/services/routing/valhalla.js';
import { engineInfo, supportsMode, isConfigured } from '../server/services/routing/index.js';

const ENV_KEYS = ['ROUTING_ENGINE', 'VALHALLA_URL', 'ORS_API_KEY', 'ORS_URL'];

describe('ORS adapter mode mapping', () => {
    it('maps app modes to ORS profiles and rejects swimming', () => {
        expect(ors.profileFor('race')).toBe('cycling-road');
        expect(ors.profileFor('cycling')).toBe('cycling-regular');
        expect(ors.profileFor('mtb')).toBe('cycling-mountain');
        expect(ors.profileFor('hike')).toBe('foot-hiking');
        expect(ors.profileFor('walk')).toBe('foot-walking');
        expect(ors.profileFor('swim')).toBeNull();
        expect(ors.supportsMode('swim')).toBe(false);
    });
});

describe('Valhalla adapter costing', () => {
    it('uses bicycle costing with a road bike + low bad-surface tolerance for race', () => {
        const c = valhalla.costingFor('race');
        expect(c.costing).toBe('bicycle');
        expect(c.options.bicycle_type).toBe('Road');
        expect(c.options.use_roads).toBeLessThanOrEqual(0.6);
    });

    it('prefers cycleways (low use_roads) for general cycling', () => {
        expect(valhalla.costingFor('cycling').options.use_roads).toBeLessThanOrEqual(0.4);
    });

    it('allows demanding mountain trails for hiking (SAC scale)', () => {
        const c = valhalla.costingFor('hike');
        expect(c.costing).toBe('pedestrian');
        expect(c.options.max_hiking_difficulty).toBeGreaterThanOrEqual(3);
    });

    it('keeps everyday walking on easy paths', () => {
        expect(valhalla.costingFor('walk').options.max_hiking_difficulty).toBeLessThanOrEqual(1);
    });

    it('does not support swimming', () => {
        expect(valhalla.supportsMode('swim')).toBe(false);
        expect(valhalla.costingFor('swim')).toBeNull();
    });
});

describe('Valhalla "sfeer"/vibe costing overrides (EPIC 18 stap B)', () => {
    it('leaves the base costing untouched without a vibe (or with "standaard"/unknown)', () => {
        const base = valhalla.costingFor('cycling');
        expect(valhalla.costingFor('cycling', undefined).options).toEqual(base.options);
        expect(valhalla.costingFor('cycling', 'standaard').options).toEqual(base.options);
        expect(valhalla.costingFor('cycling', 'zomaar-iets').options).toEqual(base.options);
    });

    it('"vlak" lowers use_hills and "klimmen" raises it, for both costings', () => {
        expect(valhalla.costingFor('cycling', 'vlak').options.use_hills).toBeLessThan(0.3);
        expect(valhalla.costingFor('cycling', 'klimmen').options.use_hills).toBeGreaterThan(0.7);
        // pedestrian mode honours the same vibe
        expect(valhalla.costingFor('hike', 'vlak').options.use_hills).toBeLessThan(0.3);
        expect(valhalla.costingFor('hike', 'klimmen').options.use_hills).toBeGreaterThan(0.7);
    });

    it('"natuur" pushes a bike away from roads toward quiet streets', () => {
        const c = valhalla.costingFor('cycling', 'natuur');
        expect(c.options.use_roads).toBeLessThan(valhalla.costingFor('cycling').options.use_roads);
        expect(c.options.use_living_streets).toBeGreaterThan(0.5);
    });

    it('"vlot" biases a bike toward through-roads', () => {
        expect(valhalla.costingFor('cycling', 'vlot').options.use_roads).toBeGreaterThan(0.6);
    });

    it('only merges options that exist for the mode\'s costing (gated per costing type)', () => {
        // use_roads is bicycle-only; a pedestrian vibe must not inject it.
        expect(valhalla.costingFor('walk', 'natuur').options.use_roads).toBeUndefined();
        expect(valhalla.costingFor('walk', 'natuur').options.use_tracks).toBeGreaterThan(0.5);
    });

    it('does not mutate the shared MODE_COSTING base objects', () => {
        const before = { ...valhalla.MODE_COSTING.cycling.options };
        valhalla.costingFor('cycling', 'natuur');
        expect(valhalla.MODE_COSTING.cycling.options).toEqual(before);
    });
});

describe('Valhalla location building (heading / through)', () => {
    const coords = [
        [4.55, 52.05], // start
        [4.60, 52.08], // via
        [4.55, 52.05], // end (back to start)
    ];

    it('emits no heading or type without the options (plain locations)', () => {
        const locs = valhalla.toLocations(coords, { radiusMeters: 1500 });
        expect(locs.every((l) => l.heading === undefined && l.type === undefined)).toBe(true);
        expect(locs[0]).toMatchObject({ lat: 52.05, lon: 4.55, radius: 200 });
    });

    it('sets a normalised heading + tolerance from the headings array', () => {
        const locs = valhalla.toLocations(coords, {
            headings: [null, 450, null], // 450° must wrap to 90°
            headingTolerance: 45,
        });
        expect(locs[0].heading).toBeUndefined();
        expect(locs[1].heading).toBe(90);
        expect(locs[1].heading_tolerance).toBe(45);
    });

    it('marks only intermediate points as "through" (never the endpoints)', () => {
        const locs = valhalla.toLocations(coords, { throughVias: true });
        expect(locs[0].type).toBeUndefined();
        expect(locs[1].type).toBe('through');
        expect(locs[locs.length - 1].type).toBeUndefined();
    });
});

describe('engine selection factory', () => {
    let saved;
    beforeEach(() => {
        saved = {};
        for (const k of ENV_KEYS) {
            saved[k] = process.env[k];
            delete process.env[k];
        }
    });
    afterEach(() => {
        for (const k of ENV_KEYS) {
            if (saved[k] === undefined) delete process.env[k];
            else process.env[k] = saved[k];
        }
    });

    it('reports unconfigured when no engine env is set', () => {
        expect(isConfigured()).toBe(false);
        expect(engineInfo()).toEqual({ primary: null, fallbacks: [] });
    });

    it('auto prefers Valhalla and keeps ORS as fallback when both are set', () => {
        process.env.VALHALLA_URL = 'http://valhalla:8002';
        process.env.ORS_API_KEY = 'key';
        expect(engineInfo()).toEqual({ primary: 'valhalla', fallbacks: ['ors'] });
    });

    it('falls back to ORS when only ORS is configured', () => {
        process.env.ORS_API_KEY = 'key';
        expect(engineInfo()).toEqual({ primary: 'ors', fallbacks: [] });
        expect(isConfigured()).toBe(true);
    });

    it('honours an explicit ROUTING_ENGINE=ors preference', () => {
        process.env.ROUTING_ENGINE = 'ors';
        process.env.VALHALLA_URL = 'http://valhalla:8002';
        process.env.ORS_API_KEY = 'key';
        expect(engineInfo()).toEqual({ primary: 'ors', fallbacks: ['valhalla'] });
    });

    it('validates modes engine-agnostically', () => {
        expect(supportsMode('race')).toBe(true);
        expect(supportsMode('swim')).toBe(false);
    });
});

describe('exclude polygons ("drukste wegen")', () => {
    const axios = require('axios');
    const ring = [[5, 52], [5.01, 52], [5.01, 52.01], [5, 52.01], [5, 52]];
    let realPost;
    let sent;
    beforeEach(() => {
        realPost = axios.post;
        sent = null;
        axios.post = async (url, body) => {
            sent = body;
            if (url.includes('/route')) {
                return { data: { trip: { legs: [{ shape: '' }], summary: { length: 1 } } } };
            }
            return { data: { features: [{ geometry: { type: 'LineString', coordinates: [] }, properties: { summary: { distance: 1000 } } }] } };
        };
        process.env.VALHALLA_URL = 'http://valhalla:8002';
    });
    afterEach(() => {
        axios.post = realPost;
        delete process.env.VALHALLA_URL;
    });

    it('Valhalla sends exclude_polygons only when given', async () => {
        const valhalla = require('../server/services/routing/valhalla');
        await valhalla.getRoute([[5, 52], [5.1, 52.1]], 'cycling', { excludePolygons: [ring] });
        expect(sent.exclude_polygons).toEqual([ring]);
        await valhalla.getRoute([[5, 52], [5.1, 52.1]], 'cycling', {});
        expect(sent.exclude_polygons).toBeUndefined();
    });

    it('ORS sends them as avoid_polygons (MultiPolygon)', async () => {
        const ors = require('../server/services/routing/ors');
        await ors.getRoute([[5, 52], [5.1, 52.1]], 'cycling', { excludePolygons: [ring] });
        expect(sent.options.avoid_polygons).toEqual({ type: 'MultiPolygon', coordinates: [[ring]] });
    });
});
