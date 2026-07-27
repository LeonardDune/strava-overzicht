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

const ACCENT = '#fc4c02';

/** Draws the planner's start marker and planned route, and captures the
 * start-point click while the planner is active. The squadrats grid/territory
 * lives in SquadratsLayer. */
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
                fillColor: ACCENT,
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
        if (routeGeometry) {
            const latlngs = routeGeometry.coordinates.map(([lng, lat]) => [lat, lng]) as [number, number][];
            L.polyline(latlngs, { color: ACCENT, weight: 5, opacity: 0.95 }).addTo(g);
        }
    }, [routeGeometry]);

    return null;
}
