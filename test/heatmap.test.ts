import { describe, it, expect } from 'vitest';
import {
    buildPalette,
    HEATMAP_STOPS,
    countRidesPerTile,
    smoothTileCounts,
    maxValue,
    sampleBilinear,
    densityStyle,
    tilesAlongTrack,
    toTileXY,
} from '../client/src/lib/heatmap';

describe('heatmap', () => {
    it('palette runs from the first to the last colour stop', () => {
        const p = buildPalette();
        expect([p[0], p[1], p[2]]).toEqual(HEATMAP_STOPS[0][1]);
        expect([p[765], p[766], p[767]]).toEqual(HEATMAP_STOPS[HEATMAP_STOPS.length - 1][1]);
    });

    it('counts each ride once per tile', () => {
        const c = countRidesPerTile([new Set(['1,1', '1,2']), new Set(['1,1'])]);
        expect(c.get('1,1')).toBe(2);
        expect(c.get('1,2')).toBe(1);
    });

    it('smoothing keeps the total and spreads to neighbours', () => {
        const s = smoothTileCounts(new Map([['10,10', 100]]), 1);
        let total = 0;
        s.forEach((v) => (total += v));
        expect(total).toBeCloseTo(100, 6);
        expect(s.get('11,10')!).toBeGreaterThan(0);
        expect(maxValue(s)).toBe(s.get('10,10'));
    });

    it('interpolates between tile centres', () => {
        const v = new Map([['0,0', 10], ['1,0', 20]]);
        expect(sampleBilinear(v, 0.5, 0.5)).toBeCloseTo(10);
        expect(sampleBilinear(v, 1.0, 0.5)).toBeCloseTo(15);
    });

    it('colour is measured against the global maximum, not the view', () => {
        // A spot with 5 rides looks the same wherever it is; it only reaches the
        // top of the scale if it is the busiest spot overall.
        const low = densityStyle(5, 500, 0.15, 0.85);
        const top = densityStyle(500, 500, 0.15, 0.85);
        expect(low.pos).toBeLessThan(0.3);
        expect(top.pos).toBe(1);
        expect(densityStyle(0.05, 500, 0.15, 0.85).alpha).toBe(0);
    });

    it('fills tiles between distant track points', () => {
        const [x0, y0] = toTileXY(52.0, 4.3, 16);
        const tiles = tilesAlongTrack(
            [
                [52.0, 4.3],
                [52.0, 4.35],
            ],
            16
        );
        const [x1] = toTileXY(52.0, 4.35, 16);
        expect(tiles.size).toBe(Math.floor(x1) - Math.floor(x0) + 1);
        expect(tiles.has(`${Math.floor(x0)},${Math.floor(y0)}`)).toBe(true);
    });
});
