import L from 'leaflet';
import { buildPalette, tilesAlongTrack, countRidesPerTile, smoothTileCounts, maxValue, sampleBilinear, densityStyle } from './heatmap';

const PALETTE = buildPalette();
const Z = 16; // geographic resolution of the density (~380 m tiles in NL)
const SIGMA = 1.2; // smoothing, in tiles
const CELL = 4; // CSS px per rendered cell
const CUTOFF = 0.15; // below this share of the log scale: fully transparent
const MAX_ALPHA = 0.85;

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
        const rideTiles = latLngLists.filter((l) => l.length > 0).map((l) => tilesAlongTrack(l, Z));
        this.density = smoothTileCounts(countRidesPerTile(rideTiles), SIGMA);
        this.globalMax = maxValue(this.density);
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
        if (!ctx || this.globalMax <= 0) return;

        // Screen pixel → fractional z16 tile: world pixel at this zoom scaled.
        const zoom = map.getZoom();
        const origin = map.containerPointToLayerPoint([0, 0]).add(map.getPixelOrigin());
        const scale = Math.pow(2, Z - zoom) / 256;

        const gw = Math.ceil(size.x / CELL);
        const gh = Math.ceil(size.y / CELL);
        small.width = gw;
        small.height = gh;
        const sctx = small.getContext('2d');
        if (!sctx) return;
        const img = sctx.createImageData(gw, gh);
        const o = img.data;
        for (let gy = 0; gy < gh; gy++) {
            const fy = (origin.y + (gy + 0.5) * CELL) * scale;
            for (let gx = 0; gx < gw; gx++) {
                const fx = (origin.x + (gx + 0.5) * CELL) * scale;
                const { pos, alpha } = densityStyle(sampleBilinear(this.density, fx, fy), this.globalMax, CUTOFF, MAX_ALPHA);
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
}
