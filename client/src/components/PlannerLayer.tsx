import { useEffect, useRef } from 'react';
import { useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import TileUtils from '../lib/tiles';
import type { LatLng } from '../types';

interface Props {
    active: boolean;
    start: LatLng | null;
    onSetStart: (p: LatLng) => void;
    routeGeometry: { coordinates: [number, number][] } | null;
    visited: Set<string> | null;
    showUnvisited: boolean;
}

const ACCENT = '#fc4c02';
const MAX_TILES = 4000; // safety cap for the unvisited overlay

export default function PlannerLayer({ active, start, onSetStart, routeGeometry, visited, showUnvisited }: Props) {
    const map = useMap();
    const startRef = useRef<L.LayerGroup | null>(null);
    const routeRef = useRef<L.LayerGroup | null>(null);
    const tilesRef = useRef<L.LayerGroup | null>(null);

    useEffect(() => {
        const s = L.layerGroup().addTo(map);
        const r = L.layerGroup().addTo(map);
        const t = L.layerGroup().addTo(map);
        startRef.current = s;
        routeRef.current = r;
        tilesRef.current = t;
        return () => {
            [s, r, t].forEach((g) => {
                g.clearLayers();
                map.removeLayer(g);
            });
        };
    }, [map]);

    // Pick the start point by clicking the map while the planner is active.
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
            L.polyline(latlngs, { color: ACCENT, weight: 5, opacity: 0.9 }).addTo(g);
        }
    }, [routeGeometry]);

    // Faint squares for not-yet-visited z14 tiles in the current viewport.
    useEffect(() => {
        const g = tilesRef.current;
        if (!g) return;
        const draw = () => {
            g.clearLayers();
            if (!active || !showUnvisited || !visited) return;
            if (map.getZoom() < 11) return; // otherwise too many tiles
            const b = map.getBounds();
            const nw = TileUtils.lngLatToTile(b.getNorth(), b.getWest(), 14);
            const se = TileUtils.lngLatToTile(b.getSouth(), b.getEast(), 14);
            let count = 0;
            for (let x = nw.x; x <= se.x && count < MAX_TILES; x++) {
                for (let y = nw.y; y <= se.y && count < MAX_TILES; y++) {
                    if (visited.has(`${x},${y}`)) continue;
                    const bd = TileUtils.tileToBounds(x, y, 14);
                    L.rectangle(
                        [
                            [bd.south, bd.west],
                            [bd.north, bd.east],
                        ],
                        { color: ACCENT, weight: 1, opacity: 0.35, fill: true, fillOpacity: 0.06, interactive: false }
                    ).addTo(g);
                    count++;
                }
            }
        };
        draw();
        map.on('moveend', draw);
        return () => {
            map.off('moveend', draw);
        };
    }, [active, showUnvisited, visited, map]);

    return null;
}
