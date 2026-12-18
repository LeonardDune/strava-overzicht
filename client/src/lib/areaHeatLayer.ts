import L from 'leaflet';
import { buildPalette, blurGrid, densityStyle } from './heatmap';
import type { HeatmapStyle } from './heatmapStyle';

interface Track {
    latLngs: L.LatLng[];
    bounds: L.LatLngBounds;
}

const PALETTE = buildPalette();
const CELL = 4; // CSS px per density cell
const RADIUS_PX = 18; // spread of one ride over the area, in CSS px

// Per style: transparency cut-off, max opacity and how it mixes with the map.
const STYLE: Record<HeatmapStyle, { cutoff: number; maxAlpha: number; blend: string; greyMap: boolean }> = {
    zacht: { cutoff: 0.3, maxAlpha: 0.6, blend: 'normal', greyMap: false },
    doordruk: { cutoff: 0.25, maxAlpha: 0.85, blend: 'multiply', greyMap: false },
    grijs: { cutoff: 0.25, maxAlpha: 0.85, blend: 'multiply', greyMap: true },
};

/**
 * Area heatmap: how intensively you rode an area, as a smooth density field.
 *
 * 1. Every activity is stroked once (additive, rgb(1,0,0)) into an offscreen
 *    canvas: each pixel's red channel = number of rides that crossed it.
 * 2. Pixels are pooled into 4 px cells and blurred (≈ Gaussian, ~18 px) into a
 *    density field, relative to the densest spot in view.
 * 3. Low densities are fully transparent; the rest is coloured blue → red.
 *    Depending on the style it is drawn normally, multiplied with the map
 *    (labels and roads stay visible through the colour), or over a greyed map.
 */
export class AreaHeatLayer extends L.Layer {
    private tracks: Track[] = [];
    private canvas: HTMLCanvasElement | null = null;
    private density: HTMLCanvasElement | null = null;
    private small: HTMLCanvasElement | null = null;
    private style: HeatmapStyle;

    constructor(
        private paneName: string,
        style: HeatmapStyle
    ) {
        super();
        this.style = style;
    }

    setTracks(latLngLists: [number, number][][]): void {
        this.tracks = latLngLists
            .filter((l) => l.length > 1)
            .map((l) => {
                const latLngs = l.map(([lat, lng]) => L.latLng(lat, lng));
                return { latLngs, bounds: L.latLngBounds(latLngs) };
            });
        if (this._map) this.redraw();
    }

    setStyle(style: HeatmapStyle): void {
        this.style = style;
        if (this._map) {
            this.applyMapLook();
            this.redraw();
        }
    }

    onAdd(map: L.Map): this {
        const canvas = L.DomUtil.create('canvas', 'areaheat-canvas leaflet-zoom-hide') as HTMLCanvasElement;
        canvas.style.pointerEvents = 'none';
        map.getPane(this.paneName)?.appendChild(canvas);
        this.canvas = canvas;
        this.density = document.createElement('canvas');
        this.small = document.createElement('canvas');
        map.on('moveend resize', this.redraw, this);
        this.applyMapLook();
        this.redraw();
        return this;
    }

    onRemove(map: L.Map): this {
        map.off('moveend resize', this.redraw, this);
        this.canvas?.remove();
        this.canvas = this.density = this.small = null;
        this.setGreyMap(map, false);
        return this;
    }

    private applyMapLook(): void {
        const map = this._map;
        if (!map) return;
        const s = STYLE[this.style];
        const pane = map.getPane(this.paneName);
        if (pane) pane.style.mixBlendMode = s.blend;
        this.setGreyMap(map, s.greyMap);
    }

    private setGreyMap(map: L.Map, on: boolean): void {
        map.getContainer().classList.toggle('heatmap-grey-base', on);
    }

    redraw(): void {
        const map = this._map;
        const canvas = this.canvas;
        const density = this.density;
        const small = this.small;
        if (!map || !canvas || !density || !small) return;

        const size = map.getSize();
        const w = size.x;
        const h = size.y;
        density.width = w;
        density.height = h;
        canvas.width = w;
        canvas.height = h;
        canvas.style.width = w + 'px';
        canvas.style.height = h + 'px';
        L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint([0, 0]));

        const dctx = density.getContext('2d', { willReadFrequently: true });
        const ctx = canvas.getContext('2d');
        if (!dctx || !ctx) return;

        // 1. Pass counts per pixel.
        dctx.globalCompositeOperation = 'lighter';
        dctx.strokeStyle = 'rgb(1,0,0)';
        dctx.lineWidth = 2;
        dctx.lineCap = 'round';
        dctx.lineJoin = 'round';
        const view = map.getBounds().pad(0.15);
        for (const t of this.tracks) {
            if (!view.intersects(t.bounds)) continue;
            dctx.beginPath();
            for (let i = 0; i < t.latLngs.length; i++) {
                const p = map.latLngToContainerPoint(t.latLngs[i]);
                if (i === 0) dctx.moveTo(p.x, p.y);
                else dctx.lineTo(p.x, p.y);
            }
            dctx.stroke();
        }

        // 2. Pool into cells (max count per cell), then blur into a density.
        const gw = Math.ceil(w / CELL);
        const gh = Math.ceil(h / CELL);
        const grid = new Float32Array(gw * gh);
        const d = dctx.getImageData(0, 0, w, h).data;
        for (let y = 0; y < h; y++) {
            const gy = ((y / CELL) | 0) * gw;
            for (let x = 0; x < w; x++) {
                const n = d[(y * w + x) * 4];
                if (n === 0) continue;
                const gi = gy + ((x / CELL) | 0);
                if (n > grid[gi]) grid[gi] = n;
            }
        }
        const field = blurGrid(grid, gw, gh, Math.max(1, Math.round(RADIUS_PX / CELL / 1.7)));
        let max = 0;
        for (let i = 0; i < field.length; i++) if (field[i] > max) max = field[i];

        // 3. Colour the small grid, then scale it up smoothly.
        small.width = gw;
        small.height = gh;
        const sctx = small.getContext('2d');
        if (!sctx) return;
        const img = sctx.createImageData(gw, gh);
        const o = img.data;
        const s = STYLE[this.style];
        for (let i = 0; i < field.length; i++) {
            const { pos, alpha } = densityStyle(field[i], max, s.cutoff, s.maxAlpha);
            if (alpha === 0) continue;
            const k = Math.round(pos * 255) * 3;
            o[i * 4] = PALETTE[k];
            o[i * 4 + 1] = PALETTE[k + 1];
            o[i * 4 + 2] = PALETTE[k + 2];
            o[i * 4 + 3] = Math.round(alpha * 255);
        }
        sctx.putImageData(img, 0, 0);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(small, 0, 0, gw * CELL, gh * CELL);
    }
}
