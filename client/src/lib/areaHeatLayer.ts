import L from 'leaflet';
import { buildPalette, tilesAlongTrack, countRidesPerTile, smoothTileCounts, maxValue, sampleBilinear, densityStyle } from './heatmap';

const PALETTE = buildPalette();
export const AREA_HEAT_Z = 16; // geographic resolution of the density (~380 m tiles in NL)
const Z = AREA_HEAT_Z;
const SIGMA = 1.2; // smoothing, in tiles
const CELL = 4; // CSS px per rendered cell
const CUTOFF = 0.15; // below this share of the log scale: fully transparent
const MAX_ALPHA = 0.85;

/** Rides per z16 tile, smoothed; the colour scale runs against the busiest spot. */
export function buildAreaDensity(latLngLists: [number, number][][]): { density: Map<string, number>; globalMax: number } {
    const rideTiles = latLngLists.filter((l) => l.length > 0).map((l) => tilesAlongTrack(l, Z));
    const density = smoothTileCounts(countRidesPerTile(rideTiles), SIGMA);
    return { density, globalMax: maxValue(density) };
}

/**
 * Paints the density onto a canvas of w×h CSS px. Screen pixel (px, py) sits at
 * fractional z16 tile (fx0 + px·scale, fy0 + py·scale). Shared by the Leaflet
 * layer and the MapLibre overlay, so both look the same.
 */
export function renderAreaHeat(
    ctx: CanvasRenderingContext2D,
    small: HTMLCanvasElement,
    w: number,
    h: number,
    fx0: number,
    fy0: number,
    scale: number,
    density: Map<string, number>,
    globalMax: number
): void {
    ctx.clearRect(0, 0, w, h);
    if (globalMax <= 0) return;
    const gw = Math.ceil(w / CELL);
    const gh = Math.ceil(h / CELL);
    small.width = gw;
    small.height = gh;
    const sctx = small.getContext('2d');
    if (!sctx) return;
    const img = sctx.createImageData(gw, gh);
    const o = img.data;
    for (let gy = 0; gy < gh; gy++) {
        const fy = fy0 + (gy + 0.5) * CELL * scale;
        for (let gx = 0; gx < gw; gx++) {
            const fx = fx0 + (gx + 0.5) * CELL * scale;
            const { pos, alpha } = densityStyle(sampleBilinear(density, fx, fy), globalMax, CUTOFF, MAX_ALPHA);
            if (alpha === 0) continue;
            const i = (gy * gw + gx) * 4;
            const k = Math.round(pos * 255) * 3;
            o[i] = PALETTE[k];
            o[i + 1] = PALETTE[k + 1];
            o[i + 2] = PALETTE[k + 2];
            o[i + 3] = Math.round(alpha * 255);
        }
    }
    sctx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(small, 0, 0, gw * CELL, gh * CELL);
}

/**
 * Area heatmap ("Doordruk"): how intensively you rode an area.
 *
 * Density is computed once per activity set in fixed geographic units: rides
 * per z16 tile, smoothed over its neighbours. The colour scale runs against
 * the busiest spot over all rides, so colours stay put when you pan or zoom.
 * The layer is multiplied with the map (mix-blend-mode), so labels and roads
 * stay readable through the colour; low densities are fully transparent.
 */
export class AreaHeatLayer extends L.Layer {
    private density = new Map<string, number>();
    private globalMax = 0;
    private canvas: HTMLCanvasElement | null = null;
    private small: HTMLCanvasElement | null = null;

    constructor(private paneName: string) {
        super();
    }

    setTracks(latLngLists: [number, number][][]): void {
        const d = buildAreaDensity(latLngLists);
        this.density = d.density;
        this.globalMax = d.globalMax;
        if (this._map) this.redraw();
    }

    onAdd(map: L.Map): this {
        const canvas = L.DomUtil.create('canvas', 'areaheat-canvas leaflet-zoom-hide') as HTMLCanvasElement;
        canvas.style.pointerEvents = 'none';
        const pane = map.getPane(this.paneName);
        pane?.appendChild(canvas);
        if (pane) pane.style.mixBlendMode = 'multiply';
        this.canvas = canvas;
        this.small = document.createElement('canvas');
        map.on('moveend resize', this.redraw, this);
        this.redraw();
        return this;
    }

    onRemove(map: L.Map): this {
        map.off('moveend resize', this.redraw, this);
        this.canvas?.remove();
        this.canvas = this.small = null;
        return this;
    }

    redraw(): void {
        const map = this._map;
        const canvas = this.canvas;
        const small = this.small;
        if (!map || !canvas || !small) return;

        const size = map.getSize();
        canvas.width = size.x;
        canvas.height = size.y;
        canvas.style.width = size.x + 'px';
        canvas.style.height = size.y + 'px';
        L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint([0, 0]));
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        // Screen pixel → fractional z16 tile: world pixel at this zoom scaled.
        const zoom = map.getZoom();
        const origin = map.containerPointToLayerPoint([0, 0]).add(map.getPixelOrigin());
        const scale = Math.pow(2, AREA_HEAT_Z - zoom) / 256;
        renderAreaHeat(ctx, small, size.x, size.y, origin.x * scale, origin.y * scale, scale, this.density, this.globalMax);
    }
}
