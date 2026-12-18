import L from 'leaflet';
import { buildPalette, densityPosition, heatLineWidth } from './heatmap';

interface Track {
    latLngs: L.LatLng[];
    bounds: L.LatLngBounds;
}

const PALETTE = buildPalette();
const MAX_COUNT = 255; // one 8-bit channel holds the pass count
const MIN_ALPHA = 0.55; // rarely ridden lines stay readable but see-through
const MAX_ALPHA = 0.95;

/**
 * Heatmap drawn on the ridden lines themselves (like Strava's global heatmap)
 * instead of coloured tiles: only the pixels you actually passed get colour,
 * so the base map shows through everywhere else.
 *
 * How: every activity is stroked once with additive blending into an
 * offscreen canvas at rgb(1,0,0), so each pixel's red channel equals the number
 * of activities that crossed it (an activity crossing itself counts once).
 * Those counts are mapped through a log colour scale onto the visible canvas.
 * Redrawn for the viewport after every pan/zoom.
 */
export class HeatLinesLayer extends L.Layer {
    private tracks: Track[] = [];
    private canvas: HTMLCanvasElement | null = null;
    private density: HTMLCanvasElement | null = null;
    private counts: Uint8ClampedArray | null = null;
    private dpr = 1;
    private tooltip: HTMLDivElement | null = null;

    constructor(private paneName: string) {
        super();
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

    onAdd(map: L.Map): this {
        const canvas = L.DomUtil.create('canvas', 'heatlines-canvas leaflet-zoom-hide') as HTMLCanvasElement;
        canvas.style.pointerEvents = 'none';
        map.getPane(this.paneName)?.appendChild(canvas);
        this.canvas = canvas;
        this.density = document.createElement('canvas');

        const tooltip = document.createElement('div');
        tooltip.className = 'heatmap-tooltip';
        tooltip.style.display = 'none';
        document.body.appendChild(tooltip);
        this.tooltip = tooltip;

        map.on('moveend resize', this.redraw, this);
        map.on('mousemove', this.onMouseMove, this);
        map.on('mouseout', this.hideTooltip, this);
        this.redraw();
        return this;
    }

    onRemove(map: L.Map): this {
        map.off('moveend resize', this.redraw, this);
        map.off('mousemove', this.onMouseMove, this);
        map.off('mouseout', this.hideTooltip, this);
        this.canvas?.remove();
        this.tooltip?.remove();
        this.canvas = null;
        this.density = null;
        this.counts = null;
        this.tooltip = null;
        return this;
    }

    redraw(): void {
        const map = this._map;
        const canvas = this.canvas;
        const density = this.density;
        if (!map || !canvas || !density) return;

        const size = map.getSize();
        const dpr = (this.dpr = window.devicePixelRatio || 1);
        const w = Math.round(size.x * dpr);
        const h = Math.round(size.y * dpr);
        for (const c of [canvas, density]) {
            c.width = w;
            c.height = h;
        }
        canvas.style.width = size.x + 'px';
        canvas.style.height = size.y + 'px';
        L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint([0, 0]));

        const dctx = density.getContext('2d', { willReadFrequently: true });
        const ctx = canvas.getContext('2d');
        if (!dctx || !ctx) return;

        // 1. Pass counts: additive strokes of rgb(1,0,0).
        dctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        dctx.globalCompositeOperation = 'lighter';
        dctx.strokeStyle = 'rgb(1,0,0)';
        dctx.lineWidth = heatLineWidth(map.getZoom());
        dctx.lineCap = 'round';
        dctx.lineJoin = 'round';
        const view = map.getBounds().pad(0.1);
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

        // 2. Colour them. Scale against the busiest pixel in view so the
        //    gradient always uses its full range.
        const src = dctx.getImageData(0, 0, w, h);
        const d = src.data;
        let max = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i] > max) max = d[i];
        this.counts = new Uint8ClampedArray(w * h);
        const out = ctx.createImageData(w, h);
        const o = out.data;
        for (let i = 0, px = 0; i < d.length; i += 4, px++) {
            const n = d[i];
            if (n === 0) continue;
            this.counts[px] = n;
            const pos = densityPosition(n, Math.min(max, MAX_COUNT));
            const k = Math.round(pos * 255) * 3;
            o[i] = PALETTE[k];
            o[i + 1] = PALETTE[k + 1];
            o[i + 2] = PALETTE[k + 2];
            o[i + 3] = Math.round(255 * (MIN_ALPHA + (MAX_ALPHA - MIN_ALPHA) * pos));
        }
        ctx.putImageData(out, 0, 0);
    }

    /** Pass count under the cursor (busiest pixel within a few px). */
    private onMouseMove(e: L.LeafletMouseEvent): void {
        const counts = this.counts;
        const canvas = this.canvas;
        if (!counts || !canvas || !this.tooltip) return;
        const r = 4;
        const cx = Math.round(e.containerPoint.x * this.dpr);
        const cy = Math.round(e.containerPoint.y * this.dpr);
        let best = 0;
        for (let y = cy - r; y <= cy + r; y++) {
            if (y < 0 || y >= canvas.height) continue;
            for (let x = cx - r; x <= cx + r; x++) {
                if (x < 0 || x >= canvas.width) continue;
                const n = counts[y * canvas.width + x];
                if (n > best) best = n;
            }
        }
        if (best === 0) return this.hideTooltip();
        this.tooltip.style.display = 'block';
        this.tooltip.textContent = '';
        this.tooltip.append('Bezoeken: ');
        const b = document.createElement('b');
        b.textContent = best >= MAX_COUNT ? `${MAX_COUNT}+` : String(best);
        this.tooltip.append(b);
        this.tooltip.style.left = e.originalEvent.clientX + 10 + 'px';
        this.tooltip.style.top = e.originalEvent.clientY + 10 + 'px';
    }

    private hideTooltip(): void {
        if (this.tooltip) this.tooltip.style.display = 'none';
    }
}
