import { MapContainer, TileLayer } from 'react-leaflet';
import MapLayers from './MapLayers';
import type { Activity } from '../types';

interface Props {
    activities: Activity[];
    theme: 'light' | 'dark';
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

export default function MapView({ activities, theme }: Props) {
    const tiles = TILES[theme];
    return (
        <div className="map-wrap">
            <MapContainer center={[51.505, -0.09]} zoom={13} className="leaflet-map">
                <TileLayer key={theme} url={tiles.url} attribution={tiles.attribution} />
                <MapLayers activities={activities} />
            </MapContainer>
        </div>
    );
}
