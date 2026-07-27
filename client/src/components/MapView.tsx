import { MapContainer, TileLayer } from 'react-leaflet';
import MapLayers from './MapLayers';
import PlannerLayer from './PlannerLayer';
import type { Activity, LatLng } from '../types';
import type { LayerVisibility } from '../lib/layers';

export interface PlannerMapProps {
    active: boolean;
    start: LatLng | null;
    onSetStart: (p: LatLng) => void;
    routeGeometry: { coordinates: [number, number][] } | null;
    visited: Set<string> | null;
    showUnvisited: boolean;
}

interface Props {
    activities: Activity[];
    theme: 'light' | 'dark';
    visibility: LayerVisibility;
    planner: PlannerMapProps;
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

export default function MapView({ activities, theme, visibility, planner }: Props) {
    const tiles = TILES[theme];
    return (
        <div className="map-wrap">
            <MapContainer center={[52.09, 5.11]} zoom={8} className="leaflet-map" zoomControl>
                <TileLayer key={theme} url={tiles.url} attribution={tiles.attribution} />
                <MapLayers activities={activities} visibility={visibility} />
                <PlannerLayer
                    active={planner.active}
                    start={planner.start}
                    onSetStart={planner.onSetStart}
                    routeGeometry={planner.routeGeometry}
                    visited={planner.visited}
                    showUnvisited={planner.showUnvisited}
                />
            </MapContainer>
        </div>
    );
}
