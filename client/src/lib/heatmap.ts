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

const key = (x: number, y: number) => x + ',' + y;

/**
 * Number of rides per tile, given the set of tiles each ride touched. A ride
 * counts once per tile however often it crosses it.
 */
export function countRidesPerTile(rideTiles: Iterable<Iterable<string>>): Map<string, number> {
    const counts = new Map<string, number>();
    for (const tiles of rideTiles) for (const k of tiles) counts.set(k, (counts.get(k) ?? 0) + 1);
    return counts;
}

/**
 * Spread each tile's count over its neighbours with a Gaussian kernel
 * (sigma in tiles), giving a smooth density in fixed geographic units, the
 * same whatever part of the map is on screen.
 */
export function smoothTileCounts(counts: Map<string, number>, sigma = 1): Map<string, number> {
    const r = Math.ceil(sigma * 2.5);
    const kernel: [number, number, number][] = [];
    let sum = 0;
    for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
            const w = Math.exp(-(dx * dx + dy * dy) / (2 * sigma * sigma));
            kernel.push([dx, dy, w]);
            sum += w;
        }
    const out = new Map<string, number>();
    counts.forEach((n, k) => {
        const [x, y] = k.split(',').map(Number);
        for (const [dx, dy, w] of kernel) {
            const kk = key(x + dx, y + dy);
            out.set(kk, (out.get(kk) ?? 0) + (n * w) / sum);
        }
    });
    return out;
}

/** Largest value in a map (0 if empty). */
export function maxValue(values: Map<string, number>): number {
    let max = 0;
    values.forEach((v) => {
        if (v > max) max = v;
    });
    return max;
}

/**
 * Value at fractional tile coordinates (fx, fy), bilinearly interpolated
 * between tile centres, so tile edges don't show.
 */
export function sampleBilinear(values: Map<string, number>, fx: number, fy: number): number {
    const x = fx - 0.5;
    const y = fy - 0.5;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const tx = x - x0;
    const ty = y - y0;
    const v = (xx: number, yy: number) => values.get(key(xx, yy)) ?? 0;
    const top = v(x0, y0) * (1 - tx) + v(x0 + 1, y0) * tx;
    const bottom = v(x0, y0 + 1) * (1 - tx) + v(x0 + 1, y0 + 1) * tx;
    return top * (1 - ty) + bottom * ty;
}

/**
 * Colour position (0..1) and opacity (0..maxAlpha) for a density, measured
 * against the busiest spot over ALL rides (not just what's on screen), so a
 * colour means the same thing everywhere. Logarithmic: a handful of rides is
 * visible next to a road ridden hundreds of times. Below `cutoff` fully
 * transparent, with a soft fade-in just above it.
 */
export function densityStyle(value: number, globalMax: number, cutoff: number, maxAlpha: number): { pos: number; alpha: number } {
    if (globalMax <= 0 || value <= 0) return { pos: 0, alpha: 0 };
    const t = Math.min(1, Math.log1p(value) / Math.log1p(globalMax));
    if (t < cutoff) return { pos: 0, alpha: 0 };
    const pos = (t - cutoff) / (1 - cutoff);
    const f = Math.min(1, pos / 0.3);
    return { pos, alpha: maxAlpha * f * f * (3 - 2 * f) };
}

/** Fractional Web-Mercator tile coordinates of a point at zoom z. */
export function toTileXY(lat: number, lng: number, z: number): [number, number] {
    const n = Math.pow(2, z);
    const x = ((lng + 180) / 360) * n;
    const r = (lat * Math.PI) / 180;
    const y = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n;
    return [x, y];
}

/**
 * Every tile a track passes through at zoom z, also between its points
 * (simplified Strava lines can jump several tiles per segment).
 */
export function tilesAlongTrack(latLngs: [number, number][], z: number): Set<string> {
    const out = new Set<string>();
    let prev: [number, number] | null = null;
    for (const [lat, lng] of latLngs) {
        const p = toTileXY(lat, lng, z);
        if (prev) {
            const steps = Math.ceil(Math.max(Math.abs(p[0] - prev[0]), Math.abs(p[1] - prev[1])) * 2);
            for (let s = 1; s < steps; s++) {
                const t = s / steps;
                out.add(key(Math.floor(prev[0] + (p[0] - prev[0]) * t), Math.floor(prev[1] + (p[1] - prev[1]) * t)));
            }
        }
        out.add(key(Math.floor(p[0]), Math.floor(p[1])));
        prev = p;
    }
    return out;
}
