import { useEffect, useRef } from 'react';
import { useMap } from 'react-leaflet';
import L from 'leaflet';
import polyline from '@mapbox/polyline';
import TileUtils from '../lib/tiles';
import { heatmapTileZoom, getHeatmapColor } from '../lib/heatmap';
import { colorForType, getJourneyColor, createPopupContent } from '../lib/activity';
import type { LayerKey, LayerVisibility } from '../lib/layers';
import type { Activity } from '../types';

interface Props {
    activities: Activity[];
    visibility: LayerVisibility;
    focusMode?: boolean;
    autoFit?: boolean;
}

type Groups = Record<LayerKey, L.LayerGroup>;

// Readability: routes and heatmap cells stay translucent so the base map
// (street names, places) remains legible underneath.
const ROUTE_OPACITY = 0.6;
const HEATMAP_FILL_OPACITY = 0.3;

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
 * layers, heatmap). Layer visibility is controlled from the side panel via the
 * `visibility` prop rather than Leaflet's default layer control. Kept imperative
 * for performance with ~1000s of polylines.
 */
export default function MapLayers({ activities, visibility, focusMode = false, autoFit = false }: Props) {
    const map = useMap();
    const groupsRef = useRef<Groups | null>(null);
    const tooltipRef = useRef<HTMLDivElement | null>(null);
    // The long-lived zoomend handler must always see the current activities,
    // not the set captured when it was first registered (stale-closure bug).
    const activitiesRef = useRef(activities);
    activitiesRef.current = activities;
    // Tracks the last activity set we fitted the camera to, so an opacity-only
    // re-render (focus mode) does not recentre the map.
    const prevActivitiesRef = useRef<Activity[] | null>(null);
    // Tile counts per tile zoom for the current activity set (decoding every
    // polyline on each pan would be too slow).
    const heatCacheRef = useRef<{ activities: Activity[]; byZoom: Map<number, Record<string, number>> } | null>(null);
    const heatRendererRef = useRef<L.Renderer | null>(null);

    // One-time setup of layer groups, panes, tooltip and heatmap redraw-on-zoom.
    useEffect(() => {
        map.createPane('heatmapPane');
        const pane = map.getPane('heatmapPane');
        if (pane) pane.style.zIndex = '390';
        // Canvas instead of one SVG element per cell: thousands of cells stay smooth.
        heatRendererRef.current = L.canvas({ pane: 'heatmapPane' });

        const groups: Groups = {
            route: L.layerGroup(),
            heatmap: L.layerGroup(),
            home: L.layerGroup(),
            commute: L.layerGroup(),
            normal: L.layerGroup(),
            multiDay: L.layerGroup(),
        };
        groupsRef.current = groups;

        const tooltip = document.createElement('div');
        tooltip.className = 'heatmap-tooltip';
        tooltip.style.display = 'none';
        document.body.appendChild(tooltip);
        tooltipRef.current = tooltip;

        const redraw = () => renderHeatmap();
        map.on('moveend', redraw);

        return () => {
            map.off('moveend', redraw);
            Object.values(groups).forEach((g) => {
                g.clearLayers();
                if (map.hasLayer(g)) map.removeLayer(g);
            });
            tooltip.remove();
            groupsRef.current = null;
            tooltipRef.current = null;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [map]);

    function renderHeatmap() {
        const groups = groupsRef.current;
        const tooltip = tooltipRef.current;
        if (!groups || !tooltip) return;
        groups.heatmap.clearLayers();
        // Nothing to draw while the layer is hidden; it redraws on the next move.
        if (!map.hasLayer(groups.heatmap)) return;
        const zoom = heatmapTileZoom(map.getZoom());
        const current = activitiesRef.current;
        if (!heatCacheRef.current || heatCacheRef.current.activities !== current) {
            heatCacheRef.current = { activities: current, byZoom: new Map() };
        }
        let tileCounts = heatCacheRef.current.byZoom.get(zoom);
        if (!tileCounts) {
            tileCounts = calculateHeatmapData(current, zoom);
            heatCacheRef.current.byZoom.set(zoom, tileCounts);
        }
        const counts = Object.values(tileCounts);
        if (counts.length === 0) return;
        let maxCount = 0;
        for (const c of counts) if (c > maxCount) maxCount = c;
        if (maxCount === 0) return;

        // Only the cells in (and just around) the viewport.
        const view = map.getBounds().pad(0.25);
        const nwView = TileUtils.lngLatToTile(view.getNorth(), view.getWest(), zoom);
        const seView = TileUtils.lngLatToTile(view.getSouth(), view.getEast(), zoom);

        for (const tileKey in tileCounts) {
            const [x, y] = tileKey.split(',').map(Number);
            if (x < nwView.x || x > seView.x || y < nwView.y || y > seView.y) continue;
            const count = tileCounts[tileKey];
            const nw = TileUtils.tileToLatLng(x, y, zoom);
            const se = TileUtils.tileToLatLng(x + 1, y + 1, zoom);
            const color = getHeatmapColor(count, maxCount);
            const rect = L.rectangle(
                [
                    [nw.lat, nw.lng],
                    [se.lat, se.lng],
                ],
                {
                    color,
                    weight: 0,
                    fillOpacity: HEATMAP_FILL_OPACITY,
                    fillColor: color,
                    pane: 'heatmapPane',
                    renderer: heatRendererRef.current ?? undefined,
                }
            );
            groups.heatmap.addLayer(rect);

            rect.on('mouseover', (e: L.LeafletMouseEvent) => {
                tooltip.style.display = 'block';
                tooltip.innerHTML = `Bezoeken: <b>${count}</b>`;
                tooltip.style.left = e.originalEvent.clientX + 10 + 'px';
                tooltip.style.top = e.originalEvent.clientY + 10 + 'px';
            });
            rect.on('mousemove', (e: L.LeafletMouseEvent) => {
                tooltip.style.left = e.originalEvent.clientX + 10 + 'px';
                tooltip.style.top = e.originalEvent.clientY + 10 + 'px';
            });
            rect.on('mouseout', () => {
                tooltip.style.display = 'none';
            });
        }
    }

    // Re-render all overlays whenever the filtered activity set changes.
    useEffect(() => {
        const groups = groupsRef.current;
        if (!groups) return;

        groups.route.clearLayers();
        groups.home.clearLayers();
        groups.commute.clearLayers();
        groups.normal.clearLayers();
        groups.multiDay.clearLayers();

        const boundsPoints: [number, number][] = [];
        const op = focusMode ? 0.18 : ROUTE_OPACITY; // dim routes while planning

        for (const activity of activities) {
            if (!activity.polyline) continue;
            const latLngs = polyline.decode(activity.polyline) as [number, number][];
            boundsPoints.push(...latLngs);

            const typeColor = colorForType(activity.type);
            L.polyline(latLngs, { color: typeColor, weight: 2, opacity: op })
                .bindPopup(createPopupContent(activity))
                .addTo(groups.route);

            let color = typeColor;
            let weight = 2;
            let dashArray: string | undefined;
            let target: L.LayerGroup = groups.normal;

            if (activity.activity_category === 'Thuisrondje') {
                color = '#9370DB';
                weight = 1;
                dashArray = '5, 5';
                target = groups.home;
            } else if (activity.activity_category === 'Woon-werkverkeer') {
                color = '#4CAF50';
                weight = 2;
                target = groups.commute;
            } else if (activity.activity_category === 'Meerdaagse tocht' && activity.journey_id) {
                color = getJourneyColor(activity.journey_id);
                weight = 4;
                target = groups.multiDay;
            }

            L.polyline(latLngs, { color, weight, dashArray, opacity: op })
                .bindPopup(createPopupContent(activity))
                .addTo(target);
        }

        // Fit the camera to the filtered activities only when a filter is active
        // (autoFit) and the set actually changed. The default (unfiltered) view is
        // owned by the initial GPS/home centring, so we don't fight it here — and
        // an opacity-only re-render (focusMode) never moves the camera.
        if (autoFit && prevActivitiesRef.current !== activities && boundsPoints.length > 0) {
            map.fitBounds(boundsPoints as L.LatLngBoundsExpression, { padding: [60, 60] });
        }
        prevActivitiesRef.current = activities;

        renderHeatmap();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activities, focusMode]);

    // Toggle layer-group membership on the map based on panel visibility.
    // Focus mode (planner active) force-hides the heatmap without touching the
    // user's own layer toggles.
    useEffect(() => {
        const groups = groupsRef.current;
        if (!groups) return;
        (Object.keys(groups) as LayerKey[]).forEach((key) => {
            const group = groups[key];
            const visible = key === 'heatmap' && focusMode ? false : visibility[key];
            if (visible) {
                if (!map.hasLayer(group)) map.addLayer(group);
            } else if (map.hasLayer(group)) {
                map.removeLayer(group);
            }
        });
        renderHeatmap();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [visibility, focusMode, map]);

    return null;
}
