import { describe, it, expect } from 'vitest';
import { buildPalette, densityPosition, heatLineWidth, HEATMAP_STOPS } from '../client/src/lib/heatmap';

describe('heatmap', () => {
    it('palette runs from the first to the last colour stop', () => {
        const p = buildPalette();
        expect(p.length).toBe(256 * 3);
        expect([p[0], p[1], p[2]]).toEqual(HEATMAP_STOPS[0][1]);
        expect([p[765], p[766], p[767]]).toEqual(HEATMAP_STOPS[HEATMAP_STOPS.length - 1][1]);
    });

    it('places pass counts on a log scale', () => {
        expect(densityPosition(0, 50)).toBe(0);
        expect(densityPosition(1, 50)).toBe(0);
        expect(densityPosition(50, 50)).toBe(1);
        expect(densityPosition(1, 1)).toBe(1);
        // a handful of passes is already well up the scale
        expect(densityPosition(5, 200)).toBeGreaterThan(0.25);
        expect(densityPosition(10, 50)).toBeLessThan(densityPosition(20, 50));
    });

    it('widens lines when zooming in', () => {
        expect(heatLineWidth(10)).toBeLessThan(heatLineWidth(16));
    });
});
