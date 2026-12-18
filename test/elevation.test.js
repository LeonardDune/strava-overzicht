import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import express from 'express';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const elevation = require('../server/utils/elevation');
const valhalla = require('../server/services/routing/valhalla');
const ors = require('../server/services/routing/ors');
const axios = require('axios');

describe('elevation helpers', () => {
    it('ignores DEM noise below the climb threshold', () => {
        const flat = [0, 1, 0, 2, 1, 0, 2, 1];
        expect(elevation.profileStats(flat)).toMatchObject({ ascentM: 0, descentM: 0, minM: 0, maxM: 2 });
    });

    it('sums real climbs and descents', () => {
        const hill = [10, 20, 30, 25, 40, 10];
        expect(elevation.profileStats(hill)).toEqual({ ascentM: 35, descentM: 35, minM: 10, maxM: 40 });
    });

    it('fills DEM gaps from the nearest known height', () => {
        expect(elevation.fillGaps([null, 5, null, 7, null])).toEqual([5, 5, 5, 7, 7]);
        expect(elevation.fillGaps([null, null])).toBeNull();
    });

    it('downsamples long lines to vertices on the route, keeping both ends', () => {
        const line = Array.from({ length: 2000 }, (_, i) => [4 + i * 0.0001, 52]);
        const out = elevation.downsampleLine(line, 100);
        expect(out.length).toBeLessThanOrEqual(100);
        expect(out.length).toBeGreaterThan(90);
        expect(out[0]).toBe(line[0]);
        expect(out[out.length - 1]).toBe(line[line.length - 1]);
        out.forEach((p) => expect(line).toContain(p));
    });

    it('builds a profile with cumulative distance per point', () => {
        const coords = [[4, 52], [4.01, 52], [4.02, 52]];
        const p = elevation.buildProfile(coords, [1, null, 9]);
        expect(p.points.map((x) => x.h)).toEqual([1, 1, 9]);
        expect(p.points[0].d).toBe(0);
        expect(p.points[2].d).toBeGreaterThan(1300);
        expect(p.points[2].d).toBeLessThan(1400);
        expect(p.stats.ascentM).toBe(8);
    });
});

describe('engine elevation adapters', () => {
    const origPost = axios.post;
    afterEach(() => {
        axios.post = origPost;
    });

    it('Valhalla: sends the shape to /height and maps no-data to null', async () => {
        let sent;
        axios.post = async (url, body) => {
            sent = { url, body };
            return { data: { height: [3, -32768] } };
        };
        process.env.VALHALLA_URL = 'http://valhalla:8002';
        const h = await valhalla.getElevation([[4.1, 52.1], [4.2, 52.2]]);
        delete process.env.VALHALLA_URL;
        expect(sent.url).toBe('http://valhalla:8002/height');
        expect(sent.body.shape[0]).toEqual({ lat: 52.1, lon: 4.1 });
        expect(h).toEqual([3, null]);
    });

    it('ORS: reads the third coordinate of /elevation/line', async () => {
        let sent;
        axios.post = async (url, body) => {
            sent = { url, body };
            return { data: { geometry: [[4.1, 52.1, 12], [4.2, 52.2, 14]] } };
        };
        const h = await ors.getElevation([[4.1, 52.1], [4.2, 52.2]]);
        expect(sent.url).toMatch(/\/elevation\/line$/);
        expect(sent.body.format_in).toBe('polyline');
        expect(h).toEqual([12, 14]);
    });
});

describe('POST /api/plan/elevation', () => {
    let server;
    let baseUrl;

    beforeAll(async () => {
        const routing = require('../server/services/routing');
        routing.isConfigured = () => true;
        routing.getElevation = async (coords) => ({ heights: coords.map((_, i) => i * 5), engine: 'valhalla' });
        const router = require('../server/routes/planner');
        const app = express();
        app.use(express.json({ limit: '2mb' }));
        app.use('/api/plan', router);
        await new Promise((resolve) => {
            server = app.listen(0, resolve);
        });
        baseUrl = `http://127.0.0.1:${server.address().port}`;
    });

    afterAll(() => server && server.close());

    const post = (body) =>
        fetch(`${baseUrl}/api/plan/elevation`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });

    it('returns profile points and climb stats', async () => {
        const res = await post({ coordinates: [[4, 52], [4.01, 52], [4.02, 52]] });
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.engine).toBe('valhalla');
        expect(body.points).toHaveLength(3);
        expect(body.points[1]).toMatchObject({ h: 5, lat: 52, lng: 4.01 });
        expect(body.stats).toMatchObject({ ascentM: 10, descentM: 0 });
    });

    it('rejects a missing or malformed route', async () => {
        expect((await post({})).status).toBe(400);
        expect((await post({ coordinates: [[4, 52], ['x', 52]] })).status).toBe(400);
    });
});
