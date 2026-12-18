import { describe, it, expect, beforeAll } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

// Point the store at a throwaway dir before it loads (it reads DATA_DIR at import).
let store;
beforeAll(async () => {
    process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'routes-store-'));
    store = await import('../server/services/routes.js');
});

const sample = (name) => ({
    name,
    mode: 'race',
    distanceKm: 42.5,
    roundTrip: true,
    squadrats: true,
    targetKm: 40,
    newTileCount: 7,
    waypoints: [{ lat: 52, lng: 5 }, { lat: 52.1, lng: 5.1 }],
    geometry: { type: 'LineString', coordinates: [[5, 52], [5.1, 52.1]] },
});

describe('saved-routes store', () => {
    it('saves with a server id/createdAt and sanitizes fields', () => {
        const r = store.saveRoute('u1', sample('Ochtendrit'));
        expect(r.id).toBeTruthy();
        expect(r.createdAt).toBeGreaterThan(0);
        expect(r.name).toBe('Ochtendrit');
        expect(r.distanceKm).toBe(42.5);
        expect(r.waypoints).toHaveLength(2);
        expect(store.getRoute('u1', r.id)).toEqual(r);
    });

    it('keeps the ride preferences when given, and omits them otherwise', () => {
        const withPrefs = store.saveRoute('u5', { ...sample('met'), preferNewRoads: true, vibe: 'natuur' });
        expect(withPrefs.preferNewRoads).toBe(true);
        expect(withPrefs.vibe).toBe('natuur');
        const without = store.saveRoute('u5', sample('zonder'));
        expect(without).not.toHaveProperty('preferNewRoads');
        expect(without).not.toHaveProperty('vibe');
    });

    it('scopes routes per user', () => {
        store.saveRoute('u2', sample('Van u2'));
        expect(store.listRoutes('u1').every((r) => r.name !== 'Van u2')).toBe(true);
        expect(store.listRoutes('u2').map((r) => r.name)).toContain('Van u2');
    });

    it('lists newest first', () => {
        const a = store.saveRoute('u3', { ...sample('eerste'), });
        a.createdAt = 1000; // force order deterministically
        const b = store.saveRoute('u3', sample('tweede'));
        b.createdAt = 2000;
        const names = store.listRoutes('u3').map((r) => r.name);
        expect(names).toEqual(['tweede', 'eerste']);
    });

    it('renames and deletes; misses return null/false', () => {
        const r = store.saveRoute('u4', sample('oud'));
        expect(store.renameRoute('u4', r.id, 'nieuw').name).toBe('nieuw');
        expect(store.renameRoute('u4', 'nope', 'x')).toBeNull();
        expect(store.deleteRoute('u4', r.id)).toBe(true);
        expect(store.deleteRoute('u4', r.id)).toBe(false);
        expect(store.getRoute('u4', r.id)).toBeNull();
    });
});
