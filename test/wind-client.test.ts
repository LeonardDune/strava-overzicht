import { describe, it, expect } from 'vitest';
import {
    arrowRotation, departureLabel, effortLabel, fromLocalInput, latestDeparture, nextFullHour, toLocalInput,
    windBadgeHtml, windDetail, windHeadline, windSplit,
} from '../client/src/lib/wind';
import { optionTags } from '../client/src/lib/routeOptions';
import { DEFAULT_PLANNER_OPTIONS, parsePlannerOptions, serializePlannerOptions } from '../client/src/lib/plannerOptions';
import { presetOptionsFrom, presetSummary } from '../client/src/lib/presets';
import type { PlanOption, PlanWind } from '../client/src/types';

const wind: PlanWind = {
    speedMs: 6.2, gustMs: 9.4, directionDeg: 225, directionLabel: 'ZW', bft: 4, outOfRange: false,
    departAt: '2026-12-23T08:00:00.000Z', source: 'Open-Meteo',
};

describe('wind texts (F28.4)', () => {
    it('says strength, direction and gusts', () => {
        expect(windHeadline(wind)).toBe('Bft 4 uit ZW');
        expect(windDetail(wind)).toBe('6 m/s, windstoten 9 m/s');
        expect(windDetail({ ...wind, gustMs: 6.4 })).toBe('6 m/s');
    });
    it('splits a route into head-, tail- and crosswind km', () => {
        expect(windSplit({ headKm: 18.4, tailKm: 24, crossKm: 61.6, effortPct: 7 })).toBe('18 km tegenwind · 24 km meewind · 62 km zijwind');
    });
    it('labels extra effort', () => {
        expect(effortLabel(12)).toBe('+12% zwaarder');
        expect(effortLabel(-5)).toBe('−5% lichter');
        expect(effortLabel(0)).toBe('als windstil');
    });
    it('points the arrow where the wind blows to', () => {
        expect(arrowRotation(225)).toBe(45);
        expect(arrowRotation(0)).toBe(180);
        expect(windBadgeHtml(270, 5, 'W')).toContain('rotate(90deg)');
        expect(windBadgeHtml(270, 5, 'W')).toContain('<span>5</span>');
    });
});

describe('departure time', () => {
    const now = new Date(2026, 11, 23, 7, 20).getTime(); // local time
    it('rounds up to the next full hour', () => {
        expect(nextFullHour(now)).toBe(new Date(2026, 11, 23, 8, 0).getTime());
    });
    it('reaches to the end of the day after tomorrow', () => {
        expect(latestDeparture(now)).toBe(new Date(2026, 11, 25, 23, 0).getTime());
    });
    it('round-trips a datetime-local value', () => {
        const t = new Date(2026, 11, 24, 9, 15).getTime();
        expect(toLocalInput(t)).toBe('2026-12-24T09:15');
        expect(fromLocalInput('2026-12-24T09:15')).toBe(t);
        expect(fromLocalInput('')).toBeNull();
    });
    it('labels now, today, tomorrow and later', () => {
        expect(departureLabel(null, now)).toBe('nu');
        expect(departureLabel(now + 60e3, now)).toBe('nu');
        expect(departureLabel(new Date(2026, 11, 23, 14, 0).getTime(), now)).toBe('vandaag 14:00');
        expect(departureLabel(new Date(2026, 11, 24, 9, 0).getTime(), now)).toBe('morgen 09:00');
        expect(departureLabel(new Date(2026, 11, 25, 9, 0).getTime(), now)).toMatch(/09:00$/);
    });
});

describe('meewind in options, presets and the table', () => {
    it('remembers the Meewind goal but not the departure time', () => {
        const stored = JSON.parse(serializePlannerOptions({ ...DEFAULT_PLANNER_OPTIONS, wind: true, departAt: 123 }));
        expect(stored.wind).toBe(true);
        expect(stored.departAt).toBeUndefined();
        expect(parsePlannerOptions(stored)).toMatchObject({ wind: true, departAt: null });
        expect(parsePlannerOptions({}).wind).toBe(false);
    });
    it('keeps Meewind in a preset', () => {
        const options = presetOptionsFrom({ ...DEFAULT_PLANNER_OPTIONS, wind: true, squadrats: false });
        expect(options.wind).toBe(true);
        expect(presetSummary({ id: 'a', name: 'x', options, fromHome: false })).toContain('meewind');
    });
    it('tags the option with clearly the least headwind', () => {
        const opt = (headKm: number): PlanOption => ({
            geometry: { type: 'LineString', coordinates: [[4.5, 52], [4.6, 52.1]] },
            distanceMeters: 40000, newTiles: [], direction: 'noord',
            stats: { distanceKm: 40, newTileCount: 0, detours: 0, wind: { headKm, tailKm: 10, crossKm: 10, effortPct: 5 } },
        });
        const tags = optionTags([opt(12), opt(4), opt(9)]);
        expect(tags[1]).toContain('Minste tegenwind');
        expect(tags[0]).not.toContain('Minste tegenwind');
    });
});
