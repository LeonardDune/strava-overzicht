import { useEffect, useRef } from 'react';
import { useMap } from 'react-leaflet';
import L from 'leaflet';
import polyline from '@mapbox/polyline';
import TileUtils from '../lib/tiles';
import { colorForType, getJourneyColor, createPopupContent } from '../lib/activity';
import type { Activity } from '../types';

interface Props {
    activities: Activity[];
}

function getHeatmapColor(count: number, maxCount: number): string {
    const ratio = Math.min(count / maxCount, 1);
    if (ratio > 0.8) return '#ff0000';
    if (ratio > 0.6) return '#ff4500';
    if (ratio > 0.4) return '#ff7f50';
    if (ratio > 0.2) return '#ffa500';
    return '#ffff00';
}

function calculateHeatmapData(activities: Activity[], zoom: number): Record<string, number> {
    const tileCounts: Record<string, number> = {};
    for (const activity of activities) {
        if (!activity.polyline) continue;
        const decoded = polyline.decode(activity.polyline);
        const uniqueTiles = TileUtils.polylineToTiles(decoded, zoom);
        uniqueTiles.forEach((key) => {
            tileCounts[key] = (tileCounts[key] || 0) + 1;
        });
    }
    return tileCounts;
}

/**
 * Imperatively manages all activity overlays (type-based routes, categorised
 * layers, heatmap) plus the layer control, mirroring the original vanilla
 * implementation. Kept imperative for performance with ~1000s of polylines.
 */
export default function MapLayers({ activities }: Props) {
    const map = useMap();
    const layersRef = useRef<{
        route: L.LayerGroup;
        heatmap: L.LayerGroup;
        home: L.LayerGroup;
        commute: L.LayerGroup;
        normal: L.LayerGroup;
        multiDay: L.LayerGroup;
        control: L.Control.Layers;
        tooltip: HTMLDivElement;
    } | null>(null);

    // One-time setup of layer groups, control and heatmap redraw-on-zoom.
    useEffect(() => {
        map.createPane('heatmapPane');
        const pane = map.getPane('heatmapPane');
        if (pane) pane.style.zIndex = '390';

        const route = L.layerGroup().addTo(map);
        const heatmap = L.layerGroup().addTo(map);
        const home = L.layerGroup().addTo(map);
        const commute = L.layerGroup().addTo(map);
        const normal = L.layerGroup().addTo(map);
        const multiDay = L.layerGroup().addTo(map);

        const control = L.control
            .layers(
                undefined,
                {
                    "<i class='fa-solid fa-route'></i> Routes (Type-based)": route,
                    "<i class='fa-solid fa-fire'></i> Heatmap": heatmap,
                    "<i class='fa-solid fa-house'></i> Home-based Circular": home,
                    "<i class='fa-solid fa-briefcase'></i> Commute Activities": commute,
                    "<i class='fa-solid fa-road'></i> Normal Activities": normal,
                    "<i class='fa-solid fa-mountain'></i> Multi-day Journeys": multiDay,
                },
                { collapsed: false }
            )
            .addTo(map);

        const tooltip = document.createElement('div');
        tooltip.className = 'heatmap-tooltip';
        tooltip.style.display = 'none';
        document.body.appendChild(tooltip);

        layersRef.current = { route, heatmap, home, commute, normal, multiDay, control, tooltip };

        const redraw = () => renderHeatmap();
        map.on('zoomend', redraw);

        return () => {
            map.off('zoomend', redraw);
            [route, heatmap, home, commute, normal, multiDay].forEach((g) => {
                g.clearLayers();
                map.removeLayer(g);
            });
            control.remove();
            tooltip.remove();
            layersRef.current = null;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [map]);

    function renderHeatmap() {
        const refs = layersRef.current;
        if (!refs) return;
        refs.heatmap.clearLayers();
        const zoom = map.getZoom();
        const tileCounts = calculateHeatmapData(activities, zoom);
        const counts = Object.values(tileCounts);
        if (counts.length === 0) return;
        const maxCount = Math.max(...counts);
        if (maxCount === 0) return;

        for (const tileKey in tileCounts) {
            const [x, y] = tileKey.split(',').map(Number);
            const count = tileCounts[tileKey];
            const nw = TileUtils.tileToLatLng(x, y, zoom);
            const se = TileUtils.tileToLatLng(x + 1, y + 1, zoom);
            const color = getHeatmapColor(count, maxCount);
            const rect = L.rectangle(
                [
                    [nw.lat, nw.lng],
                    [se.lat, se.lng],
                ],
                { color, weight: 0, fillOpacity: 0.5, fillColor: color, pane: 'heatmapPane' }
            );
            refs.heatmap.addLayer(rect);

            rect.on('mouseover', (e: L.LeafletMouseEvent) => {
                refs.tooltip.style.display = 'block';
                refs.tooltip.innerHTML = `Visits: <b>${count}</b>`;
                refs.tooltip.style.left = e.originalEvent.clientX + 10 + 'px';
                refs.tooltip.style.top = e.originalEvent.clientY + 10 + 'px';
            });
            rect.on('mousemove', (e: L.LeafletMouseEvent) => {
                refs.tooltip.style.left = e.originalEvent.clientX + 10 + 'px';
                refs.tooltip.style.top = e.originalEvent.clientY + 10 + 'px';
            });
            rect.on('mouseout', () => {
                refs.tooltip.style.display = 'none';
            });
        }
    }

    // Re-render all overlays whenever the filtered activity set changes.
    useEffect(() => {
        const refs = layersRef.current;
        if (!refs) return;

        refs.route.clearLayers();
        refs.home.clearLayers();
        refs.commute.clearLayers();
        refs.normal.clearLayers();
        refs.multiDay.clearLayers();

        const boundsPoints: [number, number][] = [];

        for (const activity of activities) {
            if (!activity.polyline) continue;
            const latLngs = polyline.decode(activity.polyline) as [number, number][];
            boundsPoints.push(...latLngs);

            const typeColor = colorForType(activity.type);
            L.polyline(latLngs, { color: typeColor, weight: 2 })
                .bindPopup(createPopupContent(activity))
                .addTo(refs.route);

            let color = typeColor;
            let weight = 2;
            let dashArray: string | undefined;
            let target: L.LayerGroup = refs.normal;

            if (activity.activity_category === 'Thuisrondje') {
                color = '#9370DB';
                weight = 1;
                dashArray = '5, 5';
                target = refs.home;
            } else if (activity.activity_category === 'Woon-werkverkeer') {
                color = '#4CAF50';
                weight = 2;
                target = refs.commute;
            } else if (activity.activity_category === 'Meerdaagse tocht' && activity.journey_id) {
                color = getJourneyColor(activity.journey_id);
                weight = 4;
                target = refs.multiDay;
            }

            L.polyline(latLngs, { color, weight, dashArray })
                .bindPopup(createPopupContent(activity))
                .addTo(target);
        }

        if (boundsPoints.length > 0) {
            map.fitBounds(boundsPoints as L.LatLngBoundsExpression, { padding: [50, 50] });
        } else {
            map.setView([51.505, -0.09], 5);
        }

        renderHeatmap();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activities]);

    return null;
}
