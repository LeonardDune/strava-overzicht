import { useEffect, useRef } from 'react';
import { useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import type { LatLng } from '../types';

interface Props {
    active: boolean;
    start: LatLng | null;
    onSetStart: (p: LatLng) => void;
    routeGeometry: { coordinates: [number, number][] } | null;
}

const START = '#fc4c02'; // startpunt: Strava-oranje
const PLAN = '#ff2d95'; // geplande route: magenta — contrasteert met activiteiten (oranje/groen) en squadrats (indigo/teal)
const ARROWS = 10;

function bearing(a: [number, number], b: [number, number]): number {
    const φ1 = (a[0] * Math.PI) / 180;
    const φ2 = (b[0] * Math.PI) / 180;
    const Δλ = ((b[1] - a[1]) * Math.PI) / 180;
    const y = Math.sin(Δλ) * Math.cos(φ2);
    const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
    return (Math.atan2(y, x) * 180) / Math.PI;
}

function segMeters(a: [number, number], b: [number, number]): number {
    const R = 6371e3;
    const φ1 = (a[0] * Math.PI) / 180;
    const φ2 = (b[0] * Math.PI) / 180;
    const dφ = ((b[0] - a[0]) * Math.PI) / 180;
    const dλ = ((b[1] - a[1]) * Math.PI) / 180;
    const h = Math.sin(dφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(dλ / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
}

function arrowIcon(deg: number): L.DivIcon {
    return L.divIcon({
        className: 'route-arrow',
        html: `<svg width="18" height="18" viewBox="0 0 16 16" style="transform:rotate(${deg}deg)"><path d="M8 1 L13 13 L8 10 L3 13 Z" fill="${PLAN}" stroke="#fff" stroke-width="1.5"/></svg>`,
        iconSize: [18, 18],
        iconAnchor: [9, 9],
    });
}

/** Draws the planner's start marker and planned route (with direction arrows),
 * and captures the start-point click while the planner is active. The squadrats
 * grid/territory lives in SquadratsLayer. */
export default function PlannerLayer({ active, start, onSetStart, routeGeometry }: Props) {
    const map = useMap();
    const startRef = useRef<L.LayerGroup | null>(null);
    const routeRef = useRef<L.LayerGroup | null>(null);

    useEffect(() => {
        const s = L.layerGroup().addTo(map);
        const r = L.layerGroup().addTo(map);
        startRef.current = s;
        routeRef.current = r;
        return () => {
            [s, r].forEach((g) => {
                g.clearLayers();
                map.removeLayer(g);
            });
        };
    }, [map]);

    useMapEvents({
        click(e) {
            if (active) onSetStart({ lat: e.latlng.lat, lng: e.latlng.lng });
        },
    });

    useEffect(() => {
        const g = startRef.current;
        if (!g) return;
        g.clearLayers();
        if (start) {
            L.circleMarker([start.lat, start.lng], {
                radius: 8,
                color: '#fff',
                weight: 3,
                fillColor: START,
                fillOpacity: 1,
            })
                .bindTooltip('Startpunt')
                .addTo(g);
        }
    }, [start]);

    useEffect(() => {
        const g = routeRef.current;
        if (!g) return;
        g.clearLayers();
        if (!routeGeometry) return;

        const latlngs = routeGeometry.coordinates.map(([lng, lat]) => [lat, lng]) as [number, number][];
        // White casing under a magenta line so it pops on any background.
        L.polyline(latlngs, { color: '#ffffff', weight: 8, opacity: 0.9 }).addTo(g);
        L.polyline(latlngs, { color: PLAN, weight: 4, opacity: 1 }).addTo(g);

        // Direction arrows evenly spaced by distance along the route.
        const segs = latlngs.slice(1).map((p, i) => segMeters(latlngs[i], p));
        const total = segs.reduce((s, d) => s + d, 0);
        if (total > 0) {
            for (let k = 1; k <= ARROWS; k++) {
                const target = (total * k) / (ARROWS + 1);
                let acc = 0;
                let idx = 0;
                while (idx < segs.length && acc + segs[idx] < target) acc += segs[idx++];
                if (idx >= segs.length) break;
                const a = latlngs[idx];
                const b = latlngs[idx + 1];
                const t = (target - acc) / segs[idx];
                const pos: [number, number] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
                L.marker(pos, { icon: arrowIcon(bearing(a, b)), interactive: false, keyboard: false }).addTo(g);
            }
        }

        // Zoom to the freshly planned route so it is actually in view. Runs only
        // when routeGeometry changes (a new plan), so it never fires on tab
        // switches.
        if (latlngs.length > 0) {
            map.fitBounds(latlngs as L.LatLngBoundsExpression, { padding: [60, 60] });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [routeGeometry]);

    return null;
}
