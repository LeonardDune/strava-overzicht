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
