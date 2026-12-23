import { useEffect, useRef } from 'react';
import { useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import type { LatLng, Waypoint } from '../types';
import { windBadgeHtml } from '../lib/wind';

interface Props {
    active: boolean;
    points: Waypoint[];
    onAddPoint: (p: LatLng) => void;
    onUpdatePoint: (id: string, p: LatLng) => void;
    routeGeometry: { coordinates: [number, number][] } | null;
    routeColor?: string;
    /** Other route options (F27.6): drawn behind the route, tap to choose. */
    alternatives?: { index: number; geometry: { coordinates: [number, number][] }; color: string }[];
    onSelectAlternative?: (index: number) => void;
    /** Refit the map when this changes (a new plan), not on every route swap. */
    fitKey?: unknown;
    fitBottom?: number;
    /** Spot hovered in the elevation profile, marked on the route. */
    hoverPoint: LatLng | null;
    /** Wind at the start (F28.4). */
    wind?: { directionDeg: number; directionLabel: string; bft: number } | null;
}

const PLAN = '#ff2d95'; // route: magenta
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

function arrowIcon(deg: number, color: string): L.DivIcon {
    return L.divIcon({
        className: 'route-arrow',
        html: `<svg width="18" height="18" viewBox="0 0 16 16" style="transform:rotate(${deg}deg)"><path d="M8 1 L13 13 L8 10 L3 13 Z" fill="${color}" stroke="#fff" stroke-width="1.5"/></svg>`,
        iconSize: [18, 18],
        iconAnchor: [9, 9],
    });
}

function wpIcon(label: string, color: string): L.DivIcon {
    return L.divIcon({
        className: 'wp-marker',
        html: `<div class="wp-pin" style="background:${color}">${label}</div>`,
        iconSize: [26, 26],
        iconAnchor: [13, 13],
    });
}

/** Renders draggable waypoint markers (Start/Via/Eind) and the planned route
 * with direction arrows; clicking the map adds a waypoint while active. */
export default function PlannerLayer({
    active,
    points,
    onAddPoint,
    onUpdatePoint,
    routeGeometry,
    routeColor = PLAN,
    alternatives = [],
    onSelectAlternative,
    fitKey,
    fitBottom = 60,
    hoverPoint,
    wind = null,
}: Props) {
    const map = useMap();
    const markersRef = useRef<L.LayerGroup | null>(null);
    const routeRef = useRef<L.LayerGroup | null>(null);

    // Keep latest callbacks/flags in refs so the marker/click effects don't
    // rebuild on every parent render (which would fight with dragging).
    const activeRef = useRef(active);
    activeRef.current = active;
    const addRef = useRef(onAddPoint);
    addRef.current = onAddPoint;
    const updRef = useRef(onUpdatePoint);
    updRef.current = onUpdatePoint;
    const selectAltRef = useRef(onSelectAlternative);
    selectAltRef.current = onSelectAlternative;

    useEffect(() => {
        const m = L.layerGroup().addTo(map);
        const r = L.layerGroup().addTo(map);
        markersRef.current = m;
        routeRef.current = r;
        return () => {
            [m, r].forEach((g) => {
                g.clearLayers();
                map.removeLayer(g);
            });
        };
    }, [map]);

    useMapEvents({
        click(e) {
            if (activeRef.current) addRef.current({ lat: e.latlng.lat, lng: e.latlng.lng });
        },
    });

    // Draggable waypoint markers.
    useEffect(() => {
        const g = markersRef.current;
        if (!g) return;
        g.clearLayers();
        const last = points.length - 1;
        points.forEach((p, i) => {
            const isStart = i === 0;
            const isEnd = i === last && points.length > 1;
            const label = isStart ? 'S' : isEnd ? 'E' : String(i);
            const color = isStart ? '#16a34a' : isEnd ? '#dc2626' : '#475569';
            const marker = L.marker([p.lat, p.lng], { icon: wpIcon(label, color), draggable: true, keyboard: false });
            marker.on('dragend', () => {
                const ll = marker.getLatLng();
                updRef.current(p.id, { lat: ll.lat, lng: ll.lng });
            });
            marker.addTo(g);
        });
    }, [points]);

    // Planned route + direction arrows, with the other route options behind it.
    useEffect(() => {
        const g = routeRef.current;
        if (!g) return;
        g.clearLayers();
        if (!routeGeometry) return;

        for (const alt of alternatives) {
            const ll = alt.geometry.coordinates.map(([lng, lat]) => [lat, lng]) as [number, number][];
            L.polyline(ll, { color: '#ffffff', weight: 7, opacity: 0.8, interactive: false }).addTo(g);
            const line = L.polyline(ll, { color: alt.color, weight: 4, opacity: 0.6 }).addTo(g);
            // A wide invisible line makes the option easy to tap.
            const hit = L.polyline(ll, { color: alt.color, weight: 18, opacity: 0 }).addTo(g);
            for (const l of [line, hit]) {
                l.on('click', (e) => {
                    L.DomEvent.stop(e);
                    selectAltRef.current?.(alt.index);
                });
            }
        }

        const latlngs = routeGeometry.coordinates.map(([lng, lat]) => [lat, lng]) as [number, number][];
        L.polyline(latlngs, { color: '#ffffff', weight: 8, opacity: 0.9 }).addTo(g);
        L.polyline(latlngs, { color: routeColor, weight: 5, opacity: 1 }).addTo(g);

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
                L.marker(pos, { icon: arrowIcon(bearing(a, b), routeColor), interactive: false, keyboard: false }).addTo(g);
            }
        }
    }, [routeGeometry, routeColor, alternatives]);

    // Fit the route and its options on a new plan (not when an option is picked).
    const lastFit = useRef<unknown>(undefined);
    useEffect(() => {
        if (!routeGeometry) return;
        const key = fitKey ?? routeGeometry;
        if (lastFit.current === key) return;
        lastFit.current = key;
        const all = [routeGeometry, ...alternatives.map((a) => a.geometry)].flatMap((gm) =>
            gm.coordinates.map(([lng, lat]) => [lat, lng] as [number, number])
        );
        if (all.length > 0) map.fitBounds(all as L.LatLngBoundsExpression, { paddingTopLeft: [60, 60], paddingBottomRight: [60, fitBottom] });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [routeGeometry, fitKey]);

    // Elevation-profile hover marker (F17.2). One marker, moved rather than
    // recreated, so scrubbing along the chart stays smooth.
    const hoverRef = useRef<L.Marker | null>(null);
    useEffect(() => {
        if (!hoverPoint) {
            hoverRef.current?.remove();
            hoverRef.current = null;
            return;
        }
        if (!hoverRef.current) {
            hoverRef.current = L.marker([hoverPoint.lat, hoverPoint.lng], {
                icon: L.divIcon({ className: '', html: '<div class="elevation-hover"></div>', iconSize: [14, 14], iconAnchor: [7, 7] }),
                interactive: false,
                keyboard: false,
                zIndexOffset: 1000,
            }).addTo(map);
        } else {
            hoverRef.current.setLatLng([hoverPoint.lat, hoverPoint.lng]);
        }
    }, [hoverPoint, map]);
    useEffect(() => () => {
        hoverRef.current?.remove();
    }, []);

    // Wind badge up-right of the start pin (F28.4).
    const start = points[0];
    useEffect(() => {
        if (!wind || !start) return;
        const m = L.marker([start.lat, start.lng], {
            icon: L.divIcon({
                className: '',
                html: windBadgeHtml(wind.directionDeg, wind.bft, wind.directionLabel),
                iconSize: [40, 24],
                iconAnchor: [-18, 46],
            }),
            interactive: false,
            keyboard: false,
        }).addTo(map);
        return () => {
            m.remove();
        };
    }, [wind, start?.lat, start?.lng, map]);

    return null;
}
