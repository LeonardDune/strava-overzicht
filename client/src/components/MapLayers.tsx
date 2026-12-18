import { useEffect, useRef } from 'react';
import { useMap } from 'react-leaflet';
import L from 'leaflet';
import polyline from '@mapbox/polyline';
import { AreaHeatLayer } from '../lib/areaHeatLayer';
import { getHeatmapStyle, onHeatmapStyleChange } from '../lib/heatmapStyle';
import { colorForType, getJourneyColor, createPopupContent } from '../lib/activity';
import type { LayerKey, LayerVisibility } from '../lib/layers';
import type { Activity } from '../types';

interface Props {
    activities: Activity[];
    visibility: LayerVisibility;
    focusMode?: boolean;
    autoFit?: boolean;
    /** Activity lit up from the list (F22.3). */
    highlightId?: number | null;
    /** Activity picked in the list: zoom to it and open its popup. `seq` repeats a pick. */
    selected?: { id: number; seq: number } | null;
}


type Groups = Record<LayerKey, L.LayerGroup>;

// Readability: route lines stay translucent so the base map (street names,
// places) remains legible underneath.
const ROUTE_OPACITY = 0.6;

/**
 * Imperatively manages all activity overlays (type-based routes, categorised
 * layers, heatmap). Layer visibility is controlled from the side panel via the
 * `visibility` prop rather than Leaflet's default layer control. Kept imperative
 * for performance with ~1000s of polylines.
 */
export default function MapLayers({ activities, visibility, focusMode = false, autoFit = false, highlightId = null, selected = null }: Props) {
    const map = useMap();
    const groupsRef = useRef<Groups | null>(null);
    // Tracks the last activity set we fitted the camera to, so an opacity-only
    // re-render (focus mode) does not recentre the map.
    const prevActivitiesRef = useRef<Activity[] | null>(null);
    const heatRef = useRef<AreaHeatLayer | null>(null);
    // Decoded track per activity, for the list highlight and zoom.
    const tracksRef = useRef(new Map<number, [number, number][]>());
    const highlightRef = useRef<L.Polyline | null>(null);
    const highlightIdRef = useRef<number | null>(null);
    const highlightSetRef = useRef<Activity[] | null>(null);

    // One-time setup of layer groups, the heatmap pane and the heatmap layer.
    useEffect(() => {
        map.createPane('heatmapPane');
        const pane = map.getPane('heatmapPane');
        // Above the route lines (overlayPane, 400) so a switched-on heatmap is
        // never hidden behind them; clicks pass through to the routes.
        if (pane) {
            pane.style.zIndex = '405';
            pane.style.pointerEvents = 'none';
        }

        const groups: Groups = {
            route: L.layerGroup(),
            heatmap: L.layerGroup(),
            home: L.layerGroup(),
            commute: L.layerGroup(),
            normal: L.layerGroup(),
            multiDay: L.layerGroup(),
        };
        groupsRef.current = groups;

        // The heatmap is one canvas layer inside its group, so the panel toggle
        // (group on/off) adds and removes it like any other layer.
        const heat = new AreaHeatLayer('heatmapPane', getHeatmapStyle());
        groups.heatmap.addLayer(heat);
        heatRef.current = heat;
        const offStyle = onHeatmapStyleChange((style) => heat.setStyle(style));

        return () => {
            offStyle();
            Object.values(groups).forEach((g) => {
                g.clearLayers();
                if (map.hasLayer(g)) map.removeLayer(g);
            });
            groupsRef.current = null;
            heatRef.current = null;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [map]);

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
        const heatTracks: [number, number][][] = [];
        const op = focusMode ? 0.18 : ROUTE_OPACITY; // dim routes while planning
        const tracks = new Map<number, [number, number][]>();

        for (const activity of activities) {
            if (!activity.polyline) continue;
            const latLngs = polyline.decode(activity.polyline) as [number, number][];
            boundsPoints.push(...latLngs);
            heatTracks.push(latLngs);
            tracks.set(activity.id, latLngs);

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

        heatRef.current?.setTracks(heatTracks);
        tracksRef.current = tracks;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activities, focusMode]);

    // List highlight (F22.3): one thick line on top of everything else.
    useEffect(() => {
        const id = highlightId ?? selected?.id ?? null;
        // Same line already drawn (e.g. leaving the list after a pick): keep it,
        // so its open popup stays.
        if (id != null && id === highlightIdRef.current && highlightSetRef.current === activities) return;
        highlightRef.current?.remove();
        highlightRef.current = null;
        highlightIdRef.current = null;
        highlightSetRef.current = activities;
        if (id == null) return;
        const latLngs = tracksRef.current.get(id);
        if (!latLngs) return;
        const activity = activities.find((a) => a.id === id);
        const line = L.polyline(latLngs, {
            color: '#fc4c02',
            weight: 6,
            opacity: 0.95,
            className: 'activity-highlight',
        });
        if (activity) line.bindPopup(createPopupContent(activity));
        line.addTo(map);
        line.bringToFront();
        highlightRef.current = line;
        highlightIdRef.current = id;
    }, [highlightId, selected, activities, map]);

    // A pick from the list: fit the route and open its popup.
    useEffect(() => {
        if (!selected) return;
        const latLngs = tracksRef.current.get(selected.id);
        if (!latLngs?.length) return;
        map.fitBounds(latLngs as L.LatLngBoundsExpression, { padding: [60, 60], maxZoom: 15 });
        highlightRef.current?.openPopup(latLngs[Math.floor(latLngs.length / 2)]);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selected?.seq]);

    useEffect(() => () => void highlightRef.current?.remove(), []);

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
    }, [visibility, focusMode, map]);

    return null;
}
