import { useEffect, useMemo, useRef } from 'react';
import { Map as MlMap, NavigationControl, Popup, setWorkerUrl, type GeoJSONSource, type LngLatBoundsLike } from 'maplibre-gl';
// MapLibre 6 ships its worker as a separate file; let Vite emit it and point MapLibre at it.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import polyline from '@mapbox/polyline';
import { colorForType, createPopupContent } from '../lib/activity';
import type { Activity, LatLng } from '../types';

/**
 * Trial of the new map (F23.1): MapLibre GL with vector tiles from OpenFreeMap
 * (free, no key) and relief shading from the public AWS terrain tiles. Shown
 * instead of the Leaflet map in Verkennen when switched on; the planner keeps
 * the Leaflet map for now.
 */

const STYLES = {
    light: 'https://tiles.openfreemap.org/styles/liberty',
    dark: 'https://tiles.openfreemap.org/styles/dark',
};
setWorkerUrl(workerUrl);

const DEM_TILES = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';

interface Props {
    activities: Activity[];
    theme: 'light' | 'dark';
    autoFit: boolean;
    center: LatLng | null;
    highlightId?: number | null;
    selected?: { id: number; seq: number } | null;
}

type Feature = {
    type: 'Feature';
    properties: { id: number; color: string };
    geometry: { type: 'LineString'; coordinates: [number, number][] };
};

export function activitiesToGeoJson(activities: Activity[]) {
    const features: Feature[] = [];
    for (const a of activities) {
        if (!a.polyline) continue;
        const coords = (polyline.decode(a.polyline) as [number, number][]).map(([lat, lng]) => [lng, lat] as [number, number]);
        if (coords.length < 2) continue;
        features.push({
            type: 'Feature',
            properties: { id: a.id, color: colorForType(a.type) },
            geometry: { type: 'LineString', coordinates: coords },
        });
    }
    return { type: 'FeatureCollection' as const, features };
}

function boundsOf(fc: ReturnType<typeof activitiesToGeoJson>): LngLatBoundsLike | null {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const f of fc.features) {
        for (const [x, y] of f.geometry.coordinates) {
            if (x < minX) minX = x;
            if (y < minY) minY = y;
            if (x > maxX) maxX = x;
            if (y > maxY) maxY = y;
        }
    }
    return Number.isFinite(minX) ? [[minX, minY], [maxX, maxY]] : null;
}

export default function MapLibreView({ activities, theme, autoFit, center, highlightId = null, selected = null }: Props) {
    const boxRef = useRef<HTMLDivElement | null>(null);
    const mapRef = useRef<MlMap | null>(null);
    const data = useMemo(() => activitiesToGeoJson(activities), [activities]);
    const dataRef = useRef(data);
    dataRef.current = data;
    const activitiesRef = useRef(activities);
    activitiesRef.current = activities;
    const highlightRef = useRef<number | null>(null);
    highlightRef.current = highlightId ?? selected?.id ?? null;

    // Sources and layers are part of the style, so they go back on after every style load (theme switch).
    function addOverlays(map: MlMap) {
        if (!map.getSource('dem')) {
            map.addSource('dem', { type: 'raster-dem', tiles: [DEM_TILES], tileSize: 256, encoding: 'terrarium', maxzoom: 14 });
        }
        const firstSymbol = map.getStyle().layers?.find((l) => l.type === 'symbol')?.id;
        if (!map.getLayer('relief')) {
            map.addLayer(
                {
                    id: 'relief',
                    type: 'hillshade',
                    source: 'dem',
                    paint: { 'hillshade-exaggeration': 0.35, 'hillshade-shadow-color': theme === 'dark' ? '#000000' : '#5a5a5a' },
                },
                firstSymbol
            );
        }
        if (!map.getSource('activities')) map.addSource('activities', { type: 'geojson', data: dataRef.current });
        if (!map.getLayer('activities')) {
            map.addLayer({
                id: 'activities',
                type: 'line',
                source: 'activities',
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: {
                    'line-color': ['get', 'color'],
                    'line-width': ['interpolate', ['linear'], ['zoom'], 8, 1.2, 14, 2.5],
                    'line-opacity': 0.65,
                },
            });
        }
        if (!map.getLayer('activity-highlight')) {
            map.addLayer({
                id: 'activity-highlight',
                type: 'line',
                source: 'activities',
                filter: ['==', ['get', 'id'], highlightRef.current ?? -1],
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: { 'line-color': '#fc4c02', 'line-width': 6, 'line-opacity': 0.95 },
            });
        }
    }

    // Create the map once.
    useEffect(() => {
        if (!boxRef.current) return;
        const map = new MlMap({
            container: boxRef.current,
            style: STYLES[theme],
            center: center ? [center.lng, center.lat] : [5.1, 52.1],
            zoom: center ? 11 : 7,
            attributionControl: { compact: true },
        });
        map.addControl(new NavigationControl({ showCompass: true, visualizePitch: true }), 'top-left');
        map.on('style.load', () => addOverlays(map));
        map.on('click', 'activities', (e) => {
            const id = e.features?.[0]?.properties?.id;
            const a = activitiesRef.current.find((x) => x.id === id);
            if (a) new Popup({ maxWidth: '300px' }).setLngLat(e.lngLat).setHTML(createPopupContent(a)).addTo(map);
        });
        map.on('mouseenter', 'activities', () => (map.getCanvas().style.cursor = 'pointer'));
        map.on('mouseleave', 'activities', () => (map.getCanvas().style.cursor = ''));
        mapRef.current = map;
        return () => {
            map.remove();
            mapRef.current = null;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Theme: swap the base style; overlays are re-added on style.load.
    const firstTheme = useRef(theme);
    useEffect(() => {
        if (theme === firstTheme.current) return;
        firstTheme.current = theme;
        mapRef.current?.setStyle(STYLES[theme]);
    }, [theme]);

    const fitted = useRef(false);
    // New filter result: update the lines and, when filtered, fit to them.
    useEffect(() => {
        const map = mapRef.current;
        if (!map) return;
        const src = map.getSource('activities') as GeoJSONSource | undefined;
        src?.setData(data);
        // Fit when filtered, and once at the start when there is no home or GPS to centre on.
        const firstFit = !center && !fitted.current && data.features.length > 0;
        if (firstFit) fitted.current = true;
        if (autoFit || firstFit) {
            const b = boundsOf(data);
            if (b) map.fitBounds(b, { padding: 60, maxZoom: 14, duration: 600 });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [data]);

    useEffect(() => {
        const map = mapRef.current;
        if (map?.getLayer('activity-highlight')) {
            map.setFilter('activity-highlight', ['==', ['get', 'id'], highlightId ?? selected?.id ?? -1]);
        }
    }, [highlightId, selected]);

    useEffect(() => {
        const map = mapRef.current;
        if (!map || !selected) return;
        const f = data.features.find((x) => x.properties.id === selected.id);
        if (!f) return;
        const b = boundsOf({ type: 'FeatureCollection', features: [f] });
        if (b) map.fitBounds(b, { padding: 60, maxZoom: 15, duration: 600 });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selected?.seq]);

    return (
        <div className="map-wrap">
            <div ref={boxRef} className="maplibre-map" />
        </div>
    );
}
