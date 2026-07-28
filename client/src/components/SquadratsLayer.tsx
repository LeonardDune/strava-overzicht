import { useEffect, useRef } from 'react';
import { useMap } from 'react-leaflet';
import L from 'leaflet';
import TileUtils from '../lib/tiles';

interface Props {
    active: boolean;
    show: boolean;
    visited14: Set<string> | null;
    visited17: Set<string> | null;
}

// Cool colours, distinct from the warm heatmap/routes and from each other.
const SQUADRATS = { fill: 'rgba(99,102,241,0.22)', grid: 'rgba(99,102,241,0.40)' }; // z14, indigo
const SQUADRATINHOS = { fill: 'rgba(13,148,136,0.30)', grid: 'rgba(13,148,136,0.45)' }; // z17, teal

const Z14_MIN_ZOOM = 11; // squadrats visible from here
const Z17_MIN_ZOOM = 14; // squadratinhos only make sense when zoomed in
const MAX_GRID_LINES = 240;
const MAX_FILLS = 5000;

/**
 * Renders the Squadrats territory the way squadrats.com does: visited tiles are
 * filled, so the gaps (not-yet-tapped tiles) read as empty cells in the grid.
 * Two zoom levels with distinct colours: z14 squadrats (indigo) and, when zoomed
 * further in, z17 squadratinhos (teal). Drawn on a dedicated pane below routes.
 */
export default function SquadratsLayer({ active, show, visited14, visited17 }: Props) {
    const map = useMap();
    const groupRef = useRef<L.LayerGroup | null>(null);

    useEffect(() => {
        map.createPane('squadratsPane');
        const pane = map.getPane('squadratsPane');
        if (pane) pane.style.zIndex = '360'; // above tiles/heatmap, below overlay routes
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

        const draw = () => {
            g.clearLayers();
            if (!active || !show) return;
            const zoom = map.getZoom();
            const b = map.getBounds();
            if (zoom >= Z14_MIN_ZOOM) drawLevel(g, b, 14, visited14, SQUADRATS);
            if (zoom >= Z17_MIN_ZOOM) drawLevel(g, b, 17, visited17, SQUADRATINHOS);
        };

        draw();
        map.on('moveend', draw);
        return () => {
            map.off('moveend', draw);
        };
    }, [active, show, visited14, visited17, map]);

    return null;
}

function drawLevel(
    group: L.LayerGroup,
    bounds: L.LatLngBounds,
    z: number,
    visited: Set<string> | null,
    colors: { fill: string; grid: string }
) {
    const nw = TileUtils.lngLatToTile(bounds.getNorth(), bounds.getWest(), z);
    const se = TileUtils.lngLatToTile(bounds.getSouth(), bounds.getEast(), z);
    const cols = se.x - nw.x + 1;
    const rows = se.y - nw.y + 1;
    const pane = 'squadratsPane';

    // Filled visited tiles = your territory; gaps stay empty.
    if (visited) {
        let count = 0;
        for (let x = nw.x; x <= se.x && count < MAX_FILLS; x++) {
            for (let y = nw.y; y <= se.y && count < MAX_FILLS; y++) {
                if (!visited.has(`${x},${y}`)) continue;
                const bd = TileUtils.tileToBounds(x, y, z);
                L.rectangle(
                    [
                        [bd.south, bd.west],
                        [bd.north, bd.east],
                    ],
                    { stroke: false, fill: true, fillColor: colors.fill, fillOpacity: 1, interactive: false, pane }
                ).addTo(group);
                count++;
            }
        }
    }

    // Grid lines so unvisited cells are perceptible (drawn as lines, not per-cell
    // rectangles, to stay light). Skip when the grid would be too dense.
    if (cols + rows > MAX_GRID_LINES) return;
    for (let x = nw.x; x <= se.x + 1; x++) {
        const top = TileUtils.tileToLatLng(x, nw.y, z);
        const bottom = TileUtils.tileToLatLng(x, se.y + 1, z);
        L.polyline(
            [
                [top.lat, top.lng],
                [bottom.lat, bottom.lng],
            ],
            { color: colors.grid, weight: 1, interactive: false, pane }
        ).addTo(group);
    }
    for (let y = nw.y; y <= se.y + 1; y++) {
        const left = TileUtils.tileToLatLng(nw.x, y, z);
        const right = TileUtils.tileToLatLng(se.x + 1, y, z);
        L.polyline(
            [
                [left.lat, left.lng],
                [right.lat, right.lng],
            ],
            { color: colors.grid, weight: 1, interactive: false, pane }
        ).addTo(group);
    }
}
