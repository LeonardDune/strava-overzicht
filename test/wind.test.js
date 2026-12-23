import { describe, it, expect, afterEach } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const axios = require('axios');
const wind = require('../server/utils/wind');
const weather = require('../server/services/weather/openmeteo');
const { candidateCost } = require('../server/utils/planner');
const { parseDepartAt } = require('../server/routes/planner');

const H = 3600e3;
const T0 = Date.UTC(2026, 11, 23, 8);

/** Forecast with the same wind every hour for a day. */
function steady(speed, direction) {
    const f = { times: [], speed: [], direction: [], gusts: [], lat: 52, lng: 5 };
    for (let i = 0; i < 24; i++) {
        f.times.push(T0 + i * H);
        f.speed.push(speed);
        f.direction.push(direction);
        f.gusts.push(speed * 1.5);
    }
    return f;
}

/** Straight line due north (or south with dir=-1), ~len km, densified. */
function line(lenKm, dir = 1, from = [5, 52]) {
    const pts = [];
    const n = Math.round(lenKm * 10);
    for (let i = 0; i <= n; i++) pts.push([from[0], from[1] + (dir * (lenKm / 111.2) * i) / n]);
    return pts;
}

describe('wind helpers (F28.2)', () => {
    it('maps m/s to Beaufort', () => {
        expect(wind.beaufort(0.1)).toBe(0);
        expect(wind.beaufort(3)).toBe(2);
        expect(wind.beaufort(6)).toBe(4);
        expect(wind.beaufort(9)).toBe(5);
        expect(wind.beaufort(40)).toBe(12);
    });

    it('weighs light wind hardly and Bft 5+ fully', () => {
        expect(wind.windFactor(2)).toBe(0);
        expect(wind.windFactor(4)).toBeCloseTo(2 / 3);
        expect(wind.windFactor(7)).toBe(1);
    });

    it('interpolates between hours, direction as a vector across north', () => {
        const f = { times: [T0, T0 + H], speed: [4, 6], direction: [350, 10], gusts: [6, 8] };
        const w = wind.windAt(f, T0 + H / 2);
        expect(w.speed).toBeCloseTo(5);
        expect(Math.min(w.direction, 360 - w.direction)).toBeLessThan(3);
        expect(w.outOfRange).toBe(false);
        expect(wind.windAt(f, T0 + 5 * H).outOfRange).toBe(true);
    });

    it('labels wind directions in Dutch', () => {
        expect(wind.windDirLabel(225)).toBe('ZW');
        expect(wind.windDirLabel(90)).toBe('O');
        expect(wind.windDirLabel(359)).toBe('N');
    });

    it('splits a line into ~200 m steps that add up to its length', () => {
        const steps = wind.stepsAlong(line(5));
        const total = steps.reduce((s, x) => s + x.lenM, 0);
        expect(total).toBeGreaterThan(4900);
        expect(total).toBeLessThan(5100);
        expect(steps.length).toBeGreaterThan(12);
        for (const s of steps) expect(Math.min(s.heading, 360 - s.heading)).toBeLessThan(1);
    });

    it('riding north into a north wind is all headwind and harder', () => {
        const r = wind.windOnRoute(line(10), steady(6, 0), { departMs: T0 });
        expect(r.headKm).toBeCloseTo(10, 0);
        expect(r.tailKm).toBe(0);
        expect(r.effort).toBeGreaterThan(0.5);
    });

    it('riding north with a south wind is all tailwind and easier', () => {
        const r = wind.windOnRoute(line(10), steady(6, 180), { departMs: T0 });
        expect(r.tailKm).toBeCloseTo(10, 0);
        expect(r.effort).toBeLessThan(0);
    });

    it('a west wind on a north-south ride is crosswind and costs nothing', () => {
        const r = wind.windOnRoute(line(10), steady(6, 270), { departMs: T0 });
        expect(r.crossKm).toBeCloseTo(10, 0);
        expect(Math.abs(r.effort)).toBeLessThan(0.01);
    });

    it('headwind first, tailwind home scores better than the reverse', () => {
        // Square loop from its south-west corner: north, east, south, west.
        const d = 10 / 111.2;
        const corners = [[5, 52], [5, 52 + d], [5 + d * 1.64, 52 + d], [5 + d * 1.64, 52], [5, 52]];
        const loop = [];
        for (let i = 1; i < corners.length; i++) {
            const [a, b] = [corners[i - 1], corners[i]];
            for (let k = 0; k < 100; k++) loop.push([a[0] + ((b[0] - a[0]) * k) / 100, a[1] + ((b[1] - a[1]) * k) / 100]);
        }
        loop.push(corners[0]);
        const f = steady(6, 0); // from the north: the first side is headwind
        const headFirst = wind.windOnRoute(loop, f, { departMs: T0 });
        const tailFirst = wind.windOnRoute([...loop].reverse(), f, { departMs: T0 });
        expect(headFirst.headKm).toBeCloseTo(tailFirst.headKm, 0);
        expect(headFirst.effort).toBeLessThan(tailFirst.effort);
    });

    it('uses the wind at the time each part is ridden', () => {
        // Calm for 1 hour, then a strong north wind: a 40 km ride north meets it in the second half.
        const f = steady(0.5, 0);
        for (let i = 1; i < 24; i++) f.speed[i] = 10;
        const early = wind.windOnRoute(line(40), f, { departMs: T0 });
        const later = wind.windOnRoute(line(40), f, { departMs: T0 + 2 * H });
        expect(later.effort).toBeGreaterThan(early.effort);
    });

    it('wind matters less on foot than on a bike', () => {
        const f = steady(6, 0);
        const bike = wind.windOnRoute(line(5), f, { departMs: T0, mode: 'cycling' });
        const walk = wind.windOnRoute(line(5), f, { departMs: T0, mode: 'walk' });
        expect(walk.effort).toBeLessThan(bike.effort);
    });

    it('summarises the wind at departure', () => {
        const s = wind.windSummary(steady(6.04, 225), T0);
        expect(s).toMatchObject({ speedMs: 6, gustMs: 9.1, directionDeg: 225, directionLabel: 'ZW', bft: 4, outOfRange: false });
    });
});

describe('wind in the candidate cost (F28.3)', () => {
    const g = { targetM: 50000, band: 0.05, wind: true, windFactor: 1 };
    it('prefers the easier loop when distances are equal', () => {
        const easy = { dist: 50000, rev: 0, windEffort: 0.1 };
        const hard = { dist: 50000, rev: 0, windEffort: 0.4 };
        expect(candidateCost(easy, g)).toBeLessThan(candidateCost(hard, g));
    });
    it('ignores the wind without the goal or in light wind', () => {
        const c = { dist: 50000, rev: 0, windEffort: 0.4 };
        expect(candidateCost(c, { ...g, wind: false })).toBe(candidateCost({ dist: 50000, rev: 0 }, g));
        expect(candidateCost(c, { ...g, windFactor: 0 })).toBe(candidateCost({ dist: 50000, rev: 0 }, g));
    });
    it('never pulls a loop off its distance', () => {
        const off = { dist: 60000, rev: 0, windEffort: -0.5 };
        const on = { dist: 50000, rev: 0, windEffort: 0.5 };
        expect(candidateCost(on, g)).toBeLessThan(candidateCost(off, g));
    });
    it('keeps unridden road the main goal', () => {
        const gg = { ...g, preferNewRoads: true };
        const fresh = { dist: 50000, rev: 0, newShare: 0.8, windEffort: 0.3 };
        const known = { dist: 50000, rev: 0, newShare: 0.2, windEffort: 0.1 };
        expect(candidateCost(fresh, gg)).toBeLessThan(candidateCost(known, gg));
    });
});

describe('departure time', () => {
    const now = T0;
    it('defaults to now for missing, invalid or past times', () => {
        expect(parseDepartAt(undefined, now)).toBe(now);
        expect(parseDepartAt('gisteren', now)).toBe(now);
        expect(parseDepartAt(new Date(now - H).toISOString(), now)).toBe(now);
    });
    it('accepts a future time, capped at three days', () => {
        expect(parseDepartAt(new Date(now + 2 * H).toISOString(), now)).toBe(now + 2 * H);
        expect(parseDepartAt(now + 10 * 24 * H, now)).toBe(now + 72 * H);
    });
});

describe('Open-Meteo (F28.1)', () => {
    const origGet = axios.get;
    afterEach(() => {
        axios.get = origGet;
        weather.clearCache();
        delete process.env.WIND;
    });
    const answer = {
        latitude: 52.1,
        longitude: 5.1,
        hourly: {
            time: [T0 / 1000, T0 / 1000 + 3600, T0 / 1000 + 7200],
            wind_speed_10m: [5, 6, null],
            wind_direction_10m: [220, 230, 240],
            wind_gusts_10m: [9, 10, 11],
        },
    };

    it('asks for hourly wind in m/s and parses it, skipping incomplete hours', async () => {
        let sent;
        axios.get = async (url, cfg) => {
            sent = { url, params: cfg.params };
            return { data: answer };
        };
        const f = await weather.getWindForecast(52.09, 5.12, { now: T0 });
        expect(sent.url).toBe('https://api.open-meteo.com/v1/forecast');
        expect(sent.params).toMatchObject({
            latitude: 52.1,
            longitude: 5.1,
            hourly: 'wind_speed_10m,wind_direction_10m,wind_gusts_10m',
            wind_speed_unit: 'ms',
            timeformat: 'unixtime',
        });
        expect(f.times).toEqual([T0, T0 + H]);
        expect(f.speed).toEqual([5, 6]);
        expect(f.direction).toEqual([220, 230]);
        expect(f.gusts).toEqual([9, 10]);
    });

    it('caches per ~10 km square for an hour', async () => {
        let calls = 0;
        axios.get = async () => {
            calls++;
            return { data: answer };
        };
        await weather.getWindForecast(52.09, 5.12, { now: T0 });
        await weather.getWindForecast(52.11, 5.08, { now: T0 + 10 * 60e3 });
        expect(calls).toBe(1);
        await weather.getWindForecast(52.11, 5.08, { now: T0 + 61 * 60e3 });
        expect(calls).toBe(2);
        await weather.getWindForecast(52.5, 5.1, { now: T0 + 61 * 60e3 });
        expect(calls).toBe(3);
    });

    it('rejects an answer without wind data', () => {
        expect(() => weather.parseForecast({ hourly: {} })).toThrow();
    });

    it('can be switched off', () => {
        expect(weather.isEnabled()).toBe(true);
        process.env.WIND = 'off';
        expect(weather.isEnabled()).toBe(false);
    });
});
