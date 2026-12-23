import { useEffect, useRef } from 'react';
import { MapContainer, TileLayer, useMap } from 'react-leaflet';
import type { MapHandle } from '../lib/mapHandle';
import MapLayers from './MapLayers';
import PlannerLayer from './PlannerLayer';
import SquadratsLayer from './SquadratsLayer';
import MaxSquareLayer from './MaxSquareLayer';
import type { Activity, LatLng, Waypoint, MaxSquareResponse } from '../types';
import type { LayerVisibility } from '../lib/layers';

const DEFAULT_ZOOM = 11;

export interface PlannerMapProps {
    active: boolean;
    points: Waypoint[];
    onAddPoint: (p: LatLng) => void;
    onUpdatePoint: (id: string, p: LatLng) => void;
    routeGeometry: { coordinates: [number, number][] } | null;
    /** Colour of the route on the map (the chosen option's colour). */
    routeColor?: string;
    /** Other route options (F27.6), drawn behind the route; tap one to choose it. */
    alternatives?: { index: number; geometry: { coordinates: [number, number][] }; color: string }[];
    onSelectAlternative?: (index: number) => void;
    /** Changes when the map should fit the route(s) again (a new plan). */
    fitKey?: unknown;
    /** Extra bottom padding (px) when fitting, for a bottom sheet over the map. */
    fitBottom?: number;
    hoverPoint: LatLng | null;
    /** Wind at the start (F28.4), drawn as a badge next to the start pin. */
    wind?: { directionDeg: number; directionLabel: string; bft: number } | null;
    showSquadrats: boolean;
    /** Whether the squadrats grid may be drawn (planner, or Verkennen > Kaart). */
    squadratsActive: boolean;
    visited14: Set<string> | null;
    visited17: Set<string> | null;
    maxSquare: MaxSquareResponse | null;
    showMaxSquare: boolean;
}

export interface MapViewProps {
    activities: Activity[];
    theme: 'light' | 'dark';
    visibility: LayerVisibility;
    autoFit: boolean;
    planner: PlannerMapProps;
    gps: LatLng | null;
    gpsResolved: boolean;
    home: LatLng | null;
    onMapReady: (map: MapHandle) => void;
    /** F22.3: activity lit up from the list, and the one picked there. */
    highlightId?: number | null;
    selectedActivity?: { id: number; seq: number } | null;
}

const TILES = {
    light: {
        url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
        attribution:
            '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    },
    dark: {
        url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
        attribution:
            '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
    },
};

/** Exposes the map instance and applies the initial view once: GPS location if
 * available, else home, at zoom 11. Waits for GPS to resolve before falling
 * back to home so GPS always wins when granted (no double jump). */
function MapController({
    gps,
    gpsResolved,
    home,
    onMapReady,
}: {
    gps: LatLng | null;
    gpsResolved: boolean;
    home: LatLng | null;
    onMapReady: (map: MapHandle) => void;
}) {
    const map = useMap();
    const appliedRef = useRef(false);

    useEffect(() => {
        onMapReady(map);
    }, [map, onMapReady]);

    useEffect(() => {
        if (appliedRef.current) return;
        if (gps) {
            map.setView([gps.lat, gps.lng], DEFAULT_ZOOM);
            appliedRef.current = true;
        } else if (gpsResolved && home) {
            map.setView([home.lat, home.lng], DEFAULT_ZOOM);
            appliedRef.current = true;
        }
    }, [gps, gpsResolved, home, map]);

    return null;
}

export default function MapView({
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
    const tiles = TILES[theme];
    return (
        <div className="map-wrap">
            <MapContainer center={[52.1, 5.1]} zoom={DEFAULT_ZOOM} className="leaflet-map" zoomControl>
                <TileLayer key={theme} url={tiles.url} attribution={tiles.attribution} />
                <MapController gps={gps} gpsResolved={gpsResolved} home={home} onMapReady={onMapReady} />
                <MapLayers
                    activities={activities}
                    visibility={visibility}
                    focusMode={planner.active}
                    autoFit={autoFit}
                    highlightId={highlightId}
                    selected={selectedActivity}
                />
                <SquadratsLayer
                    active={planner.squadratsActive}
                    show={planner.showSquadrats}
                    visited14={planner.visited14}
                    visited17={planner.visited17}
                />
                <MaxSquareLayer active={planner.active} show={planner.showMaxSquare} data={planner.maxSquare} />
                <PlannerLayer
                    active={planner.active}
                    points={planner.points}
                    onAddPoint={planner.onAddPoint}
                    onUpdatePoint={planner.onUpdatePoint}
                    routeGeometry={planner.routeGeometry}
                    routeColor={planner.routeColor}
                    alternatives={planner.alternatives}
                    onSelectAlternative={planner.onSelectAlternative}
                    fitKey={planner.fitKey}
                    fitBottom={planner.fitBottom}
                    hoverPoint={planner.hoverPoint}
                    wind={planner.active ? planner.wind ?? null : null}
                />
            </MapContainer>
        </div>
    );
}
