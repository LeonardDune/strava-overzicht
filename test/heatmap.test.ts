import { describe, it, expect } from 'vitest';
import { buildPalette, blurGrid, densityStyle, HEATMAP_STOPS } from '../client/src/lib/heatmap';

describe('heatmap', () => {
    it('palette runs from the first to the last colour stop', () => {
        const p = buildPalette();
        expect(p.length).toBe(256 * 3);
        expect([p[0], p[1], p[2]]).toEqual(HEATMAP_STOPS[0][1]);
        expect([p[765], p[766], p[767]]).toEqual(HEATMAP_STOPS[HEATMAP_STOPS.length - 1][1]);
    });

    it('blur spreads a point over its neighbourhood and keeps the total', () => {
        const w = 21, h = 21;
        const g = new Float32Array(w * h);
        g[10 * w + 10] = 100;
        const out = blurGrid(g, w, h, 2);
        const total = out.reduce((a, b) => a + b, 0);
        expect(total).toBeCloseTo(100, 3);
        expect(out[10 * w + 10]).toBeLessThan(100);
        expect(out[10 * w + 12]).toBeGreaterThan(0);
        expect(out[0]).toBe(0);
        expect(g[10 * w + 10]).toBe(100); // input untouched
    });

    it('keeps low densities fully transparent', () => {
        expect(densityStyle(0.5, 100, 0.12, 0.8).alpha).toBe(0);
        const hi = densityStyle(100, 100, 0.12, 0.8);
        expect(hi.pos).toBe(1);
        expect(hi.alpha).toBeCloseTo(0.8);
        expect(densityStyle(30, 100, 0.12, 0.8).alpha).toBeGreaterThan(0);
    });
});
