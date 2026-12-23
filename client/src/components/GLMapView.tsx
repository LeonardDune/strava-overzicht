import { useEffect, useMemo, useRef } from 'react';
import { Map as MlMap, Marker, NavigationControl, Popup, setWorkerUrl, type GeoJSONSource, type FilterSpecification } from 'maplibre-gl';
// MapLibre 6 ships its worker as a separate file; let Vite emit it and point MapLibre at it.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { createPopupContent } from '../lib/activity';
import { activitiesToGeoJson, boundsOfLatLngs, maxSquareGeoJson, routeArrows, squadratsGeoJson, visibleCategories } from '../lib/glGeo';
import { AREA_HEAT_Z, buildAreaDensity, renderAreaHeat } from '../lib/areaHeatLayer';
import type { MapHandle } from '../lib/mapHandle';
import type { MapViewProps } from './MapView';
import { windBadgeHtml } from '../lib/wind';

/**
 * The map (EPIC 23): MapLibre GL with vector tiles from OpenFreeMap (free, no
 * key) and relief shading from the public terrain tiles. Same props as the
 * Leaflet MapView, which stays as a fallback: activity layers per category,
 * the area heatmap, the squadrats grid, max square and the planner.
 */

const STYLES = {
    light: 'https://tiles.openfreemap.org/styles/liberty',
    dark: 'https://tiles.openfreemap.org/styles/dark',
};
setWorkerUrl(workerUrl);

const DEM_TILES = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const PLAN = '#ff2d95';
const ROUTE_OPACITY = 0.6;
const FOCUS_OPACITY = 0.18;
/** Leaflet zoom z shows the same as MapLibre zoom z - 1. */
const DEFAULT_ZOOM = 10;

const EMPTY = { type: 'FeatureCollection' as const, features: [] };
const ACTIVITY_LAYERS = ['act-route', 'act-cat', 'act-home'];
const PLAN_LAYERS = ['plan-alt-casing', 'plan-alt-line', 'plan-alt-hit', 'plan-casing', 'plan-line'];

function handleFor(map: MlMap): MapHandle {
    return {
        setView: ([lat, lng], zoom) => map.easeTo({ center: [lng, lat], zoom: zoom - 1, duration: 500 }),
        getCenter: () => {
            const c = map.getCenter();
            return { lat: c.lat, lng: c.lng };
        },
        getZoom: () => map.getZoom() + 1,
        fitBounds: (latLngs, options) => {
            const b = boundsOfLatLngs(latLngs);
            if (b) map.fitBounds(b, { padding: options?.padding?.[0] ?? 40, duration: 500 });
        },
    };
}

function pinElement(label: string, color: string): HTMLElement {
    const el = document.createElement('div');
    el.className = 'wp-pin';
    el.style.background = color;
    el.textContent = label;
    return el;
}

function arrowElement(deg: number, color: string): HTMLElement {
    const el = document.createElement('div');
    el.className = 'route-arrow';
    el.innerHTML = `<svg width="18" height="18" viewBox="0 0 16 16" style="transform:rotate(${deg}deg)"><path d="M8 1 L13 13 L8 10 L3 13 Z" fill="${color}" stroke="#fff" stroke-width="1.5"/></svg>`;
    return el;
}

export default function GLMapView({
    activities,
    theme,
    visibility,
    autoFit,
    planner,
    gps,
    gpsResolved,
    home,
    onMapReady,
    highlightId = null,
    selectedActivity = null,
}: MapViewProps) {
    const boxRef = useRef<HTMLDivElement | null>(null);
    const heatCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const mapRef = useRef<MlMap | null>(null);

    const { fc, tracks } = useMemo(() => activitiesToGeoJson(activities), [activities]);
    const heat = useMemo(() => buildAreaDensity([...tracks.values()]), [tracks]);

    // Latest values for map event handlers and style reloads.
    const latest = useRef({ fc, activities, visibility, planner, highlightId, selectedActivity, heat });
    latest.current = { fc, activities, visibility, planner, highlightId, selectedActivity, heat };

    const highlightFilter = (): FilterSpecification => ['==', ['get', 'id'], latest.current.highlightId ?? latest.current.selectedActivity?.id ?? -1];

    // --- layer state helpers ------------------------------------------------

    function applyActivityStyle(map: MlMap) {
        const { visibility: v, planner: p } = latest.current;
        if (!map.getLayer('act-cat')) return;
        const op = p.active ? FOCUS_OPACITY : ROUTE_OPACITY;
        const cats = visibleCategories(v).filter((c) => c !== 'home');
        map.setFilter('act-cat', ['in', ['get', 'layer'], ['literal', cats]]);
        map.setLayoutProperty('act-home', 'visibility', v.home ? 'visible' : 'none');
        map.setLayoutProperty('act-route', 'visibility', v.route ? 'visible' : 'none');
        for (const id of ACTIVITY_LAYERS) map.setPaintProperty(id, 'line-opacity', op);
    }

    function updateSquadrats(map: MlMap) {
        const p = latest.current.planner;
        const src = map.getSource('sq-fills') as GeoJSONSource | undefined;
        const lines = map.getSource('sq-lines') as GeoJSONSource | undefined;
        if (!src || !lines) return;
        if (!p.squadratsActive || !p.showSquadrats) {
            src.setData(EMPTY);
            lines.setData(EMPTY);
            return;
        }
        const b = map.getBounds();
        const g = squadratsGeoJson({ west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth(), zoom: map.getZoom() }, p.visited14, p.visited17);
        src.setData(g.fills);
        lines.setData(g.lines);
    }

    function updateMaxSquare(map: MlMap) {
        const p = latest.current.planner;
        const g = maxSquareGeoJson(p.active && p.showMaxSquare ? p.maxSquare : null);
        (map.getSource('ms-outline') as GeoJSONSource | undefined)?.setData(g.outline);
        (map.getSource('ms-needed') as GeoJSONSource | undefined)?.setData(g.needed);
    }

    function drawHeat(map: MlMap) {
        const canvas = heatCanvasRef.current;
        if (!canvas) return;
        const { visibility: v, planner: p, heat: h } = latest.current;
        const show = v.heatmap && !p.active;
        canvas.style.display = show ? 'block' : 'none';
        if (!show) return;
        const w = map.getContainer().clientWidth;
        const hgt = map.getContainer().clientHeight;
        if (canvas.width !== w || canvas.height !== hgt) {
            canvas.width = w;
            canvas.height = hgt;
        }
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        // Screen pixel → fractional z16 tile. MapLibre world size is 512·2^zoom px.
        const tl = map.unproject([0, 0]);
        const n = Math.pow(2, AREA_HEAT_Z);
        const fx0 = ((tl.lng + 180) / 360) * n;
        const latRad = (tl.lat * Math.PI) / 180;
        const fy0 = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
        const scale = n / (512 * Math.pow(2, map.getZoom()));
        renderAreaHeat(ctx, getSmallCanvas(), w, hgt, fx0, fy0, scale, h.density, h.globalMax);
    }
    const smallRef = useRef<HTMLCanvasElement | null>(null);
    function getSmallCanvas() {
        if (!smallRef.current) smallRef.current = document.createElement('canvas');
        return smallRef.current;
    }

    // Sources and layers are part of the style, so they go back on after every style load (theme switch).
    function addOverlays(map: MlMap) {
        const dark = map.getStyle().name?.toLowerCase().includes('dark');
        if (!map.getSource('dem')) {
            map.addSource('dem', { type: 'raster-dem', tiles: [DEM_TILES], tileSize: 256, encoding: 'terrarium', maxzoom: 14 });
        }
        const firstSymbol = map.getStyle().layers?.find((l) => l.type === 'symbol')?.id;
        map.addLayer(
            {
                id: 'relief',
                type: 'hillshade',
                source: 'dem',
                paint: { 'hillshade-exaggeration': 0.35, 'hillshade-shadow-color': dark ? '#000000' : '#5a5a5a' },
            },
            firstSymbol
        );

        // Squadrats and max square sit under the activity lines, above the base map.
        for (const id of ['sq-fills', 'sq-lines', 'ms-outline', 'ms-needed']) map.addSource(id, { type: 'geojson', data: EMPTY });
        map.addLayer({
            id: 'sq-fills',
            type: 'fill',
            source: 'sq-fills',
            paint: { 'fill-color': ['match', ['get', 'level'], 17, 'rgba(13,148,136,0.30)', 'rgba(99,102,241,0.22)'] },
        });
        map.addLayer({
            id: 'sq-lines',
            type: 'line',
            source: 'sq-lines',
            paint: { 'line-color': ['match', ['get', 'level'], 17, 'rgba(13,148,136,0.45)', 'rgba(99,102,241,0.40)'], 'line-width': 1 },
        });
        map.addLayer({ id: 'ms-needed', type: 'fill', source: 'ms-needed', paint: { 'fill-color': '#f59e0b', 'fill-opacity': 0.3, 'fill-outline-color': '#f59e0b' } });
        map.addLayer({ id: 'ms-outline', type: 'line', source: 'ms-outline', paint: { 'line-color': '#fc4c02', 'line-width': 2 } });

        map.addSource('activities', { type: 'geojson', data: latest.current.fc });
        const lineLayout = { 'line-cap': 'round' as const, 'line-join': 'round' as const };
        map.addLayer({
            id: 'act-route',
            type: 'line',
            source: 'activities',
            layout: lineLayout,
            paint: { 'line-color': ['get', 'typeColor'], 'line-width': 2, 'line-opacity': ROUTE_OPACITY },
        });
        map.addLayer({
            id: 'act-cat',
            type: 'line',
            source: 'activities',
            layout: lineLayout,
            paint: { 'line-color': ['get', 'color'], 'line-width': ['get', 'width'], 'line-opacity': ROUTE_OPACITY },
        });
        map.addLayer({
            id: 'act-home',
            type: 'line',
            source: 'activities',
            filter: ['==', ['get', 'layer'], 'home'],
            paint: { 'line-color': ['get', 'color'], 'line-width': ['get', 'width'], 'line-opacity': ROUTE_OPACITY, 'line-dasharray': [3, 3] },
        });
        map.addLayer({
            id: 'act-highlight',
            type: 'line',
            source: 'activities',
            filter: highlightFilter(),
            layout: lineLayout,
            paint: { 'line-color': '#fc4c02', 'line-width': 6, 'line-opacity': 0.95 },
        });

        // Other route options (F27.6) sit below the chosen route; a wide invisible
        // line makes each easy to tap.
        map.addSource('plan-alts', { type: 'geojson', data: EMPTY });
        map.addLayer({ id: 'plan-alt-casing', type: 'line', source: 'plan-alts', layout: lineLayout, paint: { 'line-color': '#ffffff', 'line-width': 7, 'line-opacity': 0.8 } });
        map.addLayer({ id: 'plan-alt-line', type: 'line', source: 'plan-alts', layout: lineLayout, paint: { 'line-color': ['get', 'color'], 'line-width': 4, 'line-opacity': 0.6 } });
        map.addLayer({ id: 'plan-alt-hit', type: 'line', source: 'plan-alts', layout: lineLayout, paint: { 'line-color': '#000000', 'line-width': 18, 'line-opacity': 0 } });
        map.addSource('plan-route', { type: 'geojson', data: EMPTY });
        map.addLayer({ id: 'plan-casing', type: 'line', source: 'plan-route', layout: lineLayout, paint: { 'line-color': '#ffffff', 'line-width': 8, 'line-opacity': 0.9 } });
        map.addLayer({ id: 'plan-line', type: 'line', source: 'plan-route', layout: lineLayout, paint: { 'line-color': PLAN, 'line-width': 5 } });

        applyActivityStyle(map);
        updateSquadrats(map);
        updateMaxSquare(map);
        setPlanRoute(map);
        for (const id of PLAN_LAYERS) map.setLayoutProperty(id, 'visibility', latest.current.planner.active ? 'visible' : 'none');
    }

    function setPlanRoute(map: MlMap) {
        const { routeGeometry: geom, routeColor, alternatives = [] } = latest.current.planner;
        const src = map.getSource('plan-route') as GeoJSONSource | undefined;
        src?.setData(geom ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: geom.coordinates } } : EMPTY);
        if (map.getLayer('plan-line')) map.setPaintProperty('plan-line', 'line-color', routeColor ?? PLAN);
        (map.getSource('plan-alts') as GeoJSONSource | undefined)?.setData({
            type: 'FeatureCollection',
            features: geom
                ? alternatives.map((a) => ({
                      type: 'Feature' as const,
                      properties: { index: a.index, color: a.color },
                      geometry: { type: 'LineString' as const, coordinates: a.geometry.coordinates },
                  }))
                : [],
        });
    }

    // --- create the map once ------------------------------------------------
    useEffect(() => {
        if (!boxRef.current) return;
        const map = new MlMap({
            container: boxRef.current,
            style: STYLES[theme],
            center: [5.1, 52.1],
            zoom: DEFAULT_ZOOM,
            attributionControl: { compact: true },
            dragRotate: false,
            pitchWithRotate: false,
        });
        map.touchZoomRotate.disableRotation();
        map.addControl(new NavigationControl({ showCompass: false }), 'top-left');
        map.on('style.load', () => addOverlays(map));
        // The heatmap canvas sits right above the map canvas: below pins, popups and controls.
        const heatCanvas = document.createElement('canvas');
        heatCanvas.className = 'gl-heat-canvas';
        heatCanvas.setAttribute('aria-hidden', 'true');
        map.getCanvasContainer().appendChild(heatCanvas);
        heatCanvasRef.current = heatCanvas;

        const openPopup = (e: { lngLat: { lng: number; lat: number }; features?: { properties: Record<string, unknown> }[] }) => {
            if (latest.current.planner.active) return;
            const id = e.features?.[0]?.properties?.id;
            const a = latest.current.activities.find((x) => x.id === id);
            if (a) new Popup({ maxWidth: '300px' }).setLngLat(e.lngLat).setHTML(createPopupContent(a)).addTo(map);
        };
        for (const id of [...ACTIVITY_LAYERS, 'act-highlight']) {
            map.on('click', id, openPopup);
            map.on('mouseenter', id, () => {
                if (!latest.current.planner.active) map.getCanvas().style.cursor = 'pointer';
            });
            map.on('mouseleave', id, () => (map.getCanvas().style.cursor = ''));
        }
        map.on('click', (e) => {
            const p = latest.current.planner;
            if (!p.active) return;
            // A tap on another route option chooses it instead of adding a point.
            const alt = map.getLayer('plan-alt-hit') ? map.queryRenderedFeatures(e.point, { layers: ['plan-alt-hit'] })[0] : undefined;
            if (alt && p.onSelectAlternative) {
                p.onSelectAlternative(Number(alt.properties?.index));
                return;
            }
            p.onAddPoint({ lat: e.lngLat.lat, lng: e.lngLat.lng });
        });
        map.on('mouseenter', 'plan-alt-hit', () => (map.getCanvas().style.cursor = 'pointer'));
        map.on('mouseleave', 'plan-alt-hit', () => (map.getCanvas().style.cursor = ''));

        let frame = 0;
        const scheduleHeat = () => {
            if (frame) return;
            frame = requestAnimationFrame(() => {
                frame = 0;
                drawHeat(map);
            });
        };
        map.on('move', scheduleHeat);
        map.on('resize', scheduleHeat);
        map.on('moveend', () => updateSquadrats(map));

        mapRef.current = map;
        onMapReady(handleFor(map));
        return () => {
            cancelAnimationFrame(frame);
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
        mapRef.current?.setStyle(STYLES[theme], { diff: false });
    }, [theme]);

    // Initial view: GPS when granted, else home once GPS has answered.
    const placed = useRef(false);
    useEffect(() => {
        const map = mapRef.current;
        if (!map || placed.current) return;
        const c = gps ?? (gpsResolved ? home : null);
        if (!c) return;
        map.jumpTo({ center: [c.lng, c.lat], zoom: DEFAULT_ZOOM });
        placed.current = true;
    }, [gps, gpsResolved, home]);

    // New filter result: update the lines and the heatmap; when filtered, fit to them.
    useEffect(() => {
        const map = mapRef.current;
        if (!map) return;
        (map.getSource('activities') as GeoJSONSource | undefined)?.setData(fc);
        drawHeat(map);
        if (autoFit) {
            const b = boundsOfLatLngs([...tracks.values()].flat());
            if (b) map.fitBounds(b, { padding: 60, maxZoom: 14, duration: 600 });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [fc]);

    // Layer switches and focus mode (planner).
    useEffect(() => {
        const map = mapRef.current;
        if (!map) return;
        applyActivityStyle(map);
        drawHeat(map);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [visibility, planner.active]);

    useEffect(() => {
        const map = mapRef.current;
        if (map) updateSquadrats(map);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [planner.squadratsActive, planner.showSquadrats, planner.visited14, planner.visited17]);

    useEffect(() => {
        const map = mapRef.current;
        if (map) updateMaxSquare(map);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [planner.active, planner.showMaxSquare, planner.maxSquare]);

    // List highlight and pick (F22.3).
    useEffect(() => {
        const map = mapRef.current;
        if (map?.getLayer('act-highlight')) map.setFilter('act-highlight', highlightFilter());
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [highlightId, selectedActivity]);

    useEffect(() => {
        const map = mapRef.current;
        if (!map || !selectedActivity) return;
        const t = tracks.get(selectedActivity.id);
        const b = t && boundsOfLatLngs(t);
        if (!b || !t) return;
        map.fitBounds(b, { padding: 60, maxZoom: 14, duration: 600 });
        const a = activities.find((x) => x.id === selectedActivity.id);
        const mid = t[Math.floor(t.length / 2)];
        if (a) new Popup({ maxWidth: '300px' }).setLngLat([mid[1], mid[0]]).setHTML(createPopupContent(a)).addTo(map);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selectedActivity?.seq]);

    // --- planner: waypoints, route, arrows, elevation hover -------------------
    const pointMarkers = useRef<Marker[]>([]);
    useEffect(() => {
        const map = mapRef.current;
        if (!map) return;
        pointMarkers.current.forEach((m) => m.remove());
        const last = planner.points.length - 1;
        pointMarkers.current = planner.points.map((p, i) => {
            const isStart = i === 0;
            const isEnd = i === last && planner.points.length > 1;
            const el = pinElement(isStart ? 'S' : isEnd ? 'E' : String(i), isStart ? '#16a34a' : isEnd ? '#dc2626' : '#475569');
            // A click on a pin must not also add a new point underneath it.
            el.addEventListener('click', (ev) => ev.stopPropagation());
            const m = new Marker({ element: el, draggable: true }).setLngLat([p.lng, p.lat]).addTo(map);
            m.on('dragend', () => {
                const ll = m.getLngLat();
                latest.current.planner.onUpdatePoint(p.id, { lat: ll.lat, lng: ll.lng });
            });
            return m;
        });
    }, [planner.points]);

    const arrowMarkers = useRef<Marker[]>([]);
    useEffect(() => {
        const map = mapRef.current;
        if (!map) return;
        setPlanRoute(map);
        arrowMarkers.current.forEach((m) => m.remove());
        arrowMarkers.current = [];
        const coords = planner.routeGeometry?.coordinates;
        if (!coords?.length) return;
        const color = planner.routeColor ?? PLAN;
        arrowMarkers.current = routeArrows(coords).map(({ pos, deg }) => new Marker({ element: arrowElement(deg, color) }).setLngLat(pos).addTo(map));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [planner.routeGeometry, planner.routeColor, planner.alternatives]);

    // Fit the route and its options on a new plan (not when an option is picked).
    const lastFit = useRef<unknown>(undefined);
    useEffect(() => {
        const map = mapRef.current;
        const geom = planner.routeGeometry;
        if (!map || !geom) return;
        const key = planner.fitKey ?? geom;
        if (lastFit.current === key) return;
        lastFit.current = key;
        const all = [geom, ...(planner.alternatives ?? []).map((a) => a.geometry)].flatMap((g) =>
            g.coordinates.map(([lng, lat]) => [lat, lng] as [number, number])
        );
        const b = boundsOfLatLngs(all);
        if (b) map.fitBounds(b, { padding: { top: 60, left: 60, right: 60, bottom: planner.fitBottom ?? 60 }, duration: 500 });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [planner.routeGeometry, planner.fitKey]);

    const hoverMarker = useRef<Marker | null>(null);
    useEffect(() => {
        const map = mapRef.current;
        const hp = planner.hoverPoint;
        if (!map) return;
        if (!hp) {
            hoverMarker.current?.remove();
            hoverMarker.current = null;
            return;
        }
        if (!hoverMarker.current) {
            const el = document.createElement('div');
            el.className = 'elevation-hover';
            hoverMarker.current = new Marker({ element: el }).setLngLat([hp.lng, hp.lat]).addTo(map);
        } else {
            hoverMarker.current.setLngLat([hp.lng, hp.lat]);
        }
    }, [planner.hoverPoint]);

    // Wind badge up-right of the start pin (F28.4).
    const windStart = planner.points[0];
    useEffect(() => {
        const map = mapRef.current;
        const w = planner.wind;
        if (!map || !w || !windStart || !planner.active) return;
        const el = document.createElement('div');
        el.innerHTML = windBadgeHtml(w.directionDeg, w.bft, w.directionLabel);
        const m = new Marker({ element: el, offset: [34, -32] }).setLngLat([windStart.lng, windStart.lat]).addTo(map);
        return () => {
            m.remove();
        };
    }, [planner.wind, planner.active, windStart?.lat, windStart?.lng]);

    // Waypoint pins and arrows only make sense in the planner.
    useEffect(() => {
        const display = planner.active ? '' : 'none';
        [...pointMarkers.current, ...arrowMarkers.current].forEach((m) => (m.getElement().style.display = display));
        const map = mapRef.current;
        if (map?.getLayer('plan-line')) {
            for (const id of PLAN_LAYERS) map.setLayoutProperty(id, 'visibility', planner.active ? 'visible' : 'none');
        }
    }, [planner.active, planner.points, planner.routeGeometry]);

    return (
        <div className="map-wrap">
            <div ref={boxRef} className="maplibre-map" />
        </div>
    );
}
