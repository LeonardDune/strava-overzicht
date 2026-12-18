import { useEffect, useRef } from 'react';
import { useMap } from 'react-leaflet';
import L from 'leaflet';
import TileUtils from '../lib/tiles';
import type { MaxSquareResponse } from '../types';

interface Props {
    active: boolean;
    show: boolean;
    data: MaxSquareResponse | null;
}

const Z = 14;

/**
 * Highlights the athlete's current max square (outline) and the unvisited tiles
 * needed to grow it by one (amber fills) — the target of a "grow my max square"
 * ride. Drawn on its own pane above the squadrats grid.
 */
export default function MaxSquareLayer({ active, show, data }: Props) {
    const map = useMap();
    const groupRef = useRef<L.LayerGroup | null>(null);

    useEffect(() => {
        map.createPane('maxSquarePane');
        const pane = map.getPane('maxSquarePane');
        if (pane) pane.style.zIndex = '365'; // above squadrats (360), below routes
        const g = L.layerGroup().addTo(map);
        groupRef.current = g;
        return () => {
            g.clearLayers();
            map.removeLayer(g);
            groupRef.current = null;
        };
    }, [map]);

    useEffect(() => {
        const g = groupRef.current;
        if (!g) return;
        g.clearLayers();
        if (!active || !show || !data) return;
        const pane = 'maxSquarePane';

        if (data.square.size > 0 && data.square.bounds) {
            const b = data.square.bounds;
            L.rectangle(
                [
                    [b.south, b.west],
                    [b.north, b.east],
                ],
                { color: '#fc4c02', weight: 2, fill: false, interactive: false, pane }
            ).addTo(g);
        }

        for (const t of data.needed) {
            const bd = TileUtils.tileToBounds(t.x, t.y, Z);
            L.rectangle(
                [
                    [bd.south, bd.west],
                    [bd.north, bd.east],
                ],
                { color: '#f59e0b', weight: 1, fill: true, fillColor: '#f59e0b', fillOpacity: 0.3, interactive: false, pane }
            ).addTo(g);
        }
    }, [active, show, data, map]);

    return null;
}
