// Pure helpers for the area heatmap (see lib/areaHeatLayer.ts).

/**
 * Colour stops from little (blue) to very much ridden (dark red). Starts cool
 * so it doesn't merge with OSM's own yellow/orange roads.
 */
export const HEATMAP_STOPS: [number, [number, number, number]][] = [
    [0, [49, 130, 189]],
    [0.3, [116, 196, 118]],
    [0.55, [254, 217, 118]],
    [0.75, [253, 141, 60]],
    [1, [189, 0, 38]],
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
 * Separable box blur on a w×h grid, repeated `passes` times (3 passes ≈
 * Gaussian). Turns per-cell pass counts into a smooth area density.
 */
export function blurGrid(src: Float32Array, w: number, h: number, radius: number, passes = 3): Float32Array {
    let a = src;
    let b = new Float32Array(src.length);
    const win = radius * 2 + 1;
    for (let p = 0; p < passes; p++) {
        // horizontal a → b
        for (let y = 0; y < h; y++) {
            const row = y * w;
            let sum = 0;
            for (let x = -radius; x <= radius; x++) sum += a[row + Math.min(w - 1, Math.max(0, x))];
            for (let x = 0; x < w; x++) {
                b[row + x] = sum / win;
                sum += a[row + Math.min(w - 1, x + radius + 1)] - a[row + Math.max(0, x - radius)];
            }
        }
        // vertical b → a (a may be src on the first pass: write to a copy)
        if (a === src) a = new Float32Array(src.length);
        for (let x = 0; x < w; x++) {
            let sum = 0;
            for (let y = -radius; y <= radius; y++) sum += b[Math.min(h - 1, Math.max(0, y)) * w + x];
            for (let y = 0; y < h; y++) {
                a[y * w + x] = sum / win;
                sum += b[Math.min(h - 1, y + radius + 1) * w + x] - b[Math.max(0, y - radius) * w + x];
            }
        }
    }
    return a;
}

/**
 * Colour position (0..1) and opacity (0..maxAlpha) for a density relative to
 * the densest spot in view. Below `cutoff` fully transparent, so rarely ridden
 * areas leave the map untouched; square-root scale keeps mid values visible.
 */
export function densityStyle(value: number, max: number, cutoff: number, maxAlpha: number): { pos: number; alpha: number } {
    if (max <= 0 || value <= 0) return { pos: 0, alpha: 0 };
    const t = Math.sqrt(Math.min(1, value / max));
    if (t < cutoff) return { pos: 0, alpha: 0 };
    const pos = (t - cutoff) / (1 - cutoff);
    // Fade in from 0 just above the cut-off: soft edges, no hard border.
    const f = Math.min(1, pos / 0.35);
    return { pos, alpha: maxAlpha * f * f * (3 - 2 * f) };
}
