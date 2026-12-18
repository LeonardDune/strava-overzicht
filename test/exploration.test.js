import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const polyline = require('@mapbox/polyline');
const { explorationStats } = require('../server/utils/exploration');
const { lngLatToTile } = require('../shared/tiles');

// A z14 tile is ~0.022° wide; walk east along a latitude to touch `n` tiles starting at tile offset `from`.
const LAT = 52.1;
function ride(date, from, n) {
    const t0 = lngLatToTile(LAT, 5.0, 14);
    const pts = [];
    for (let i = from; i < from + n; i++) {
        const lng = ((t0.x + i + 0.5) / 2 ** 14) * 360 - 180;
        pts.push([LAT, lng]);
    }
    return { start_date_local: `${date}T09:00:00Z`, map: { summary_polyline: polyline.encode(pts) } };
}

describe('explorationStats (EPIC 21)', () => {
    const now = new Date(2026, 11, 18);
    const acts = [
        ride('2026-11-02', 0, 3), // 3 new
        ride('2026-12-01', 2, 3), // 1 repeat (tile 2), 2 new
        ride('2026-12-05', 0, 5), // all repeats
        { start_date_local: '2026-12-06T09:00:00Z', map: { summary_polyline: '' } }, // no route: ignored
    ];
    const s = explorationStats(acts, polyline.decode, { now, months: 3 });

    it('counts squadrats in total and new this month', () => {
        expect(s.totals.squadrats).toBe(5);
        expect(s.thisMonth).toMatchObject({ month: '2026-12', squadrats: 2 });
        expect(s.totals.squadratinhos).toBeGreaterThan(0);
        expect(s.since).toBe('2026-11-02');
    });

    it('splits each month into new and repeated squadrats', () => {
        expect(s.months.map((m) => m.month)).toEqual(['2026-10', '2026-11', '2026-12']);
        expect(s.months[1]).toMatchObject({ newTiles: 3, repeatTiles: 0, rides: 1 });
        expect(s.months[2]).toMatchObject({ newTiles: 2, repeatTiles: 6, rides: 2 });
    });

    it('keeps the max square per month end; a single row of tiles is a 1x1 square', () => {
        expect(s.months.map((m) => m.maxSquare)).toEqual([0, 1, 1]);
        expect(s.totals.maxSquare).toBe(1);
    });

    it('lists the days with new squadrats', () => {
        expect(s.days).toEqual([
            { date: '2026-11-02', newTiles: 3 },
            { date: '2026-12-01', newTiles: 2 },
        ]);
    });

    it('carries the max square from before the window into empty months', () => {
        const old = explorationStats([ride('2025-01-10', 0, 3)], polyline.decode, { now, months: 2 });
        expect(old.months.map((m) => m.maxSquare)).toEqual([1, 1]);
        expect(old.thisMonth.squadrats).toBe(0);
    });
});
