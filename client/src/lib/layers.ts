import { Route, Flame, House, Briefcase, Waypoints, Mountain, type LucideIcon } from 'lucide-react';

export type LayerKey = 'route' | 'heatmap' | 'home' | 'commute' | 'normal' | 'multiDay';

export interface LayerDef {
    key: LayerKey;
    label: string;
    icon: LucideIcon;
    color: string;
}

export const LAYER_DEFS: LayerDef[] = [
    { key: 'normal', label: 'Overige ritten', icon: Waypoints, color: '#333333' },
    { key: 'home', label: 'Thuisrondjes', icon: House, color: '#9370DB' },
    { key: 'commute', label: 'Woon-werk', icon: Briefcase, color: '#4CAF50' },
    { key: 'multiDay', label: 'Meerdaags', icon: Mountain, color: '#85C1E9' },
    { key: 'route', label: 'Kleur per sport', icon: Route, color: '#FC4C02' },
    { key: 'heatmap', label: 'Heatmap', icon: Flame, color: '#ff4500' },
];

export type LayerVisibility = Record<LayerKey, boolean>;

// Defaults keep the base map readable: the categorised layers together already
// show every activity, so 'route' (same lines, per type) would draw each one
// twice; the heatmap is opt-in.
export const DEFAULT_LAYER_VISIBILITY: LayerVisibility = {
    route: false,
    heatmap: false,
    home: true,
    commute: true,
    normal: true,
    multiDay: true,
};
