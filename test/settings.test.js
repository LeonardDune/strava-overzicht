import { describe, it, expect, beforeEach } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const db = require('../server/services/db');
const settings = require('../server/services/settings');

beforeEach(() => {
    db.getDb().exec('DELETE FROM athlete_settings;');
});

describe('athlete settings (EPIC 24)', () => {
    it('starts empty and keeps each athlete apart', () => {
        expect(settings.getSettings(1)).toEqual({ home: null, presets: [] });
        settings.setHome(1, { lat: 52.1, lng: 4.3 });
        expect(settings.getSettings(1).home).toEqual({ lat: 52.1, lng: 4.3 });
        expect(settings.getSettings(2).home).toBeNull();
    });

    it('clears the home and rejects nonsense', () => {
        settings.setHome(1, { lat: 52.1, lng: 4.3 });
        settings.setHome(1, null);
        expect(settings.getSettings(1).home).toBeNull();
        expect(settings.parseLatLng({ lat: 200, lng: 4 })).toBeNull();
        expect(settings.parseLatLng({ lat: 'x', lng: 4 })).toBeNull();
    });

    it('stores presets with only valid planner choices', () => {
        const p = settings.addPreset(1, {
            name: '  Zaterdagrondje ',
            options: { mode: 'race', vibe: 'vlot', targetKm: 80.4, roundTrip: true, evil: 'x', squadrats: 'ja' },
            fromHome: true,
        });
        expect(p).toMatchObject({ name: 'Zaterdagrondje', fromHome: true });
        expect(p.options).toEqual({ mode: 'race', vibe: 'vlot', targetKm: 80, roundTrip: true });
        expect(settings.getSettings(1).presets).toHaveLength(1);
        expect(settings.addPreset(1, { name: '   ' })).toBeNull();
    });

    it('deletes a preset and caps the list', () => {
        const p = settings.addPreset(1, { name: 'A' });
        expect(settings.deletePreset(1, 'nope')).toBe(false);
        expect(settings.deletePreset(1, p.id)).toBe(true);
        for (let i = 0; i < settings.MAX_PRESETS; i++) settings.addPreset(1, { name: `P${i}` });
        expect(settings.addPreset(1, { name: 'te veel' })).toBeNull();
    });
});
