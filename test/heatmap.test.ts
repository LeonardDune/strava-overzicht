import { describe, it, expect } from 'vitest';
import { heatmapTileZoom, getHeatmapColor } from '../client/src/lib/heatmap';

describe('heatmap', () => {
    it('uses cells finer than the map zoom, capped', () => {
        expect(heatmapTileZoom(10)).toBe(12);
        expect(heatmapTileZoom(11.4)).toBe(13);
        expect(heatmapTileZoom(18)).toBe(16);
    });

    it('colours from light (rare) to dark red (often)', () => {
        expect(getHeatmapColor(1, 100)).toBe('#fdd49e');
        expect(getHeatmapColor(100, 100)).toBe('#b30000');
        expect(getHeatmapColor(200, 100)).toBe('#b30000');
    });
});
