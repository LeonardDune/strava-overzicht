// Pure helpers for the line-density heatmap (see lib/heatLinesLayer.ts).

/**
 * Colour stops from rarely (deep blue-violet) to very often ridden (yellow).
 * Cool-to-warm and well away from OSM's own orange/yellow road fills, so the
 * base map stays readable underneath.
 */
export const HEATMAP_STOPS: [number, [number, number, number]][] = [
    [0, [72, 40, 180]],
    [0.35, [170, 30, 160]],
    [0.6, [230, 60, 90]],
    [0.8, [250, 140, 40]],
    [1, [255, 230, 60]],
];

/** 256-entry RGB lookup table over HEATMAP_STOPS. */
export function buildPalette(stops = HEATMAP_STOPS): Uint8ClampedArray {
    const out = new Uint8ClampedArray(256 * 3);
    for (let i = 0; i < 256; i++) {
        const t = i / 255;
        let k = 0;
        while (k < stops.length - 2 && t > stops[k + 1][0]) k++;
        const [t0, c0] = stops[k];
        const [t1, c1] = stops[k + 1];
        const f = t1 === t0 ? 0 : Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
        for (let c = 0; c < 3; c++) out[i * 3 + c] = Math.round(c0[c] + (c1[c] - c0[c]) * f);
    }
    return out;
}

/**
 * Position (0..1) of a pass count on the colour scale. Logarithmic, so a
 * handful of passes is already visible next to a commute road ridden 200x.
 */
export function densityPosition(count: number, maxCount: number): number {
    if (count <= 0 || maxCount <= 0) return 0;
    if (maxCount <= 1) return 1;
    return Math.min(1, Math.log1p(count - 1) / Math.log1p(maxCount - 1));
}

/** Stroke width in CSS pixels: thin when zoomed out, a bit wider up close. */
export function heatLineWidth(zoom: number): number {
    if (zoom <= 11) return 2;
    if (zoom <= 13) return 3;
    if (zoom <= 15) return 4;
    return 5;
}
