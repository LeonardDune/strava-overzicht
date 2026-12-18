// Pure GeoJSON builders for the MapLibre map (EPIC 23). Kept free of MapLibre
// imports so they can be unit-tested; the map component only feeds them in.
import polyline from '@mapbox/polyline';
import TileUtils from './tiles';
import { colorForType, getJourneyColor } from './activity';
import type { LayerKey, LayerVisibility } from './layers';
import type { Activity, MaxSquareResponse } from '../types';

type Pos = [number, number]; // [lng, lat]

export interface ActivityProps {
    id: number;
    /** Category layer the line belongs to (home/commute/normal/multiDay). */
    layer: Exclude<LayerKey, 'route' | 'heatmap'>;
    /** Colour in the category layers. */
    color: string;
    /** Colour in "Routes (per type)". */
    typeColor: string;
    width: number;
}

export interface LineFeature<P> {
    type: 'Feature';
    properties: P;
    geometry: { type: 'LineString'; coordinates: Pos[] };
}

export interface PolygonFeature<P> {
    type: 'Feature';
    properties: P;
    geometry: { type: 'Polygon'; coordinates: Pos[][] };
}

export interface Collection<F> {
    type: 'FeatureCollection';
    features: F[];
}

/** Same categorisation and styling as the Leaflet layers (MapLayers.tsx). */
export function activityProps(a: Activity): ActivityProps {
    const typeColor = colorForType(a.type);
    if (a.activity_category === 'Thuisrondje') return { id: a.id, layer: 'home', color: '#9370DB', typeColor, width: 1.5 };
    if (a.activity_category === 'Woon-werkverkeer') return { id: a.id, layer: 'commute', color: '#4CAF50', typeColor, width: 2 };
    if (a.activity_category === 'Meerdaagse tocht' && a.journey_id) {
        return { id: a.id, layer: 'multiDay', color: getJourneyColor(a.journey_id), typeColor, width: 4 };
    }
    return { id: a.id, layer: 'normal', color: typeColor, typeColor, width: 2 };
}

/** One line per activity, plus the decoded tracks ([lat, lng]) for bounds and the heatmap. */
export function activitiesToGeoJson(activities: Activity[]): {
    fc: Collection<LineFeature<ActivityProps>>;
    tracks: Map<number, [number, number][]>;
} {
    const features: LineFeature<ActivityProps>[] = [];
    const tracks = new Map<number, [number, number][]>();
    for (const a of activities) {
        if (!a.polyline) continue;
        const latLngs = polyline.decode(a.polyline) as [number, number][];
        if (latLngs.length < 2) continue;
        tracks.set(a.id, latLngs);
        features.push({
            type: 'Feature',
            properties: activityProps(a),
            geometry: { type: 'LineString', coordinates: latLngs.map(([lat, lng]) => [lng, lat] as Pos) },
        });
    }
    return { fc: { type: 'FeatureCollection', features }, tracks };
}

/** The category layers that are switched on, for a MapLibre `in` filter. */
export function visibleCategories(v: LayerVisibility): string[] {
    return (['home', 'commute', 'normal', 'multiDay'] as const).filter((k) => v[k]);
}

/** [[west, south], [east, north]] of [lat, lng] points, or null when empty. */
export function boundsOfLatLngs(points: Iterable<[number, number]>): [Pos, Pos] | null {
    let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
    for (const [lat, lng] of points) {
        if (lng < w) w = lng;
        if (lng > e) e = lng;
        if (lat < s) s = lat;
        if (lat > n) n = lat;
    }
    return Number.isFinite(w) ? [[w, s], [e, n]] : null;
}

// --- Squadrats grid -------------------------------------------------------

/** MapLibre zoom (512 px tiles) is one lower than Leaflet's for the same view. */
export const SQ14_MIN_ZOOM = 10; // Leaflet 11
export const SQ17_MIN_ZOOM = 13; // Leaflet 14
const MAX_GRID_LINES = 240;
const MAX_FILLS = 5000;

export interface View {
    west: number;
    south: number;
    east: number;
    north: number;
    zoom: number;
}

export interface SquareProps {
    level: 14 | 17;
}

function tileRing(x: number, y: number, z: number): Pos[] {
    const b = TileUtils.tileToBounds(x, y, z);
    return [
        [b.west, b.north],
        [b.east, b.north],
        [b.east, b.south],
        [b.west, b.south],
        [b.west, b.north],
    ];
}

function squadratsLevel(
    view: View,
    z: 14 | 17,
    visited: Set<string> | null,
    fills: PolygonFeature<SquareProps>[],
    lines: LineFeature<SquareProps>[]
) {
    const nw = TileUtils.lngLatToTile(view.north, view.west, z);
    const se = TileUtils.lngLatToTile(view.south, view.east, z);
    if (visited) {
        let count = 0;
        for (let x = nw.x; x <= se.x && count < MAX_FILLS; x++) {
            for (let y = nw.y; y <= se.y && count < MAX_FILLS; y++) {
                if (!visited.has(`${x},${y}`)) continue;
                fills.push({ type: 'Feature', properties: { level: z }, geometry: { type: 'Polygon', coordinates: [tileRing(x, y, z)] } });
                count++;
            }
        }
    }
    if (se.x - nw.x + se.y - nw.y + 2 > MAX_GRID_LINES) return;
    for (let x = nw.x; x <= se.x + 1; x++) {
        const top = TileUtils.tileToLatLng(x, nw.y, z);
        const bottom = TileUtils.tileToLatLng(x, se.y + 1, z);
        lines.push({ type: 'Feature', properties: { level: z }, geometry: { type: 'LineString', coordinates: [[top.lng, top.lat], [bottom.lng, bottom.lat]] } });
    }
    for (let y = nw.y; y <= se.y + 1; y++) {
        const left = TileUtils.tileToLatLng(nw.x, y, z);
        const right = TileUtils.tileToLatLng(se.x + 1, y, z);
        lines.push({ type: 'Feature', properties: { level: z }, geometry: { type: 'LineString', coordinates: [[left.lng, left.lat], [right.lng, right.lat]] } });
    }
}

/** Visited tiles (fills) and the grid (lines) in view, as on squadrats.com. */
export function squadratsGeoJson(view: View, visited14: Set<string> | null, visited17: Set<string> | null) {
    const fills: PolygonFeature<SquareProps>[] = [];
    const lines: LineFeature<SquareProps>[] = [];
    if (view.zoom >= SQ14_MIN_ZOOM) squadratsLevel(view, 14, visited14, fills, lines);
    if (view.zoom >= SQ17_MIN_ZOOM) squadratsLevel(view, 17, visited17, fills, lines);
    return {
        fills: { type: 'FeatureCollection' as const, features: fills },
        lines: { type: 'FeatureCollection' as const, features: lines },
    };
}

// --- Max square -----------------------------------------------------------

export function maxSquareGeoJson(data: MaxSquareResponse | null) {
    const outline: LineFeature<Record<string, never>>[] = [];
    const needed: PolygonFeature<Record<string, never>>[] = [];
    if (data?.square.size && data.square.bounds) {
        const b = data.square.bounds;
        outline.push({
            type: 'Feature',
            properties: {},
            geometry: { type: 'LineString', coordinates: [[b.west, b.north], [b.east, b.north], [b.east, b.south], [b.west, b.south], [b.west, b.north]] },
        });
    }
    for (const t of data?.needed ?? []) {
        needed.push({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [tileRing(t.x, t.y, 14)] } });
    }
    return {
        outline: { type: 'FeatureCollection' as const, features: outline },
        needed: { type: 'FeatureCollection' as const, features: needed },
    };
}

// --- Planned route arrows -------------------------------------------------

function bearing(a: Pos, b: Pos): number {
    const φ1 = (a[1] * Math.PI) / 180;
    const φ2 = (b[1] * Math.PI) / 180;
    const Δλ = ((b[0] - a[0]) * Math.PI) / 180;
    const y = Math.sin(Δλ) * Math.cos(φ2);
    const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
    return (Math.atan2(y, x) * 180) / Math.PI;
}

function meters(a: Pos, b: Pos): number {
    const R = 6371e3;
    const φ1 = (a[1] * Math.PI) / 180;
    const φ2 = (b[1] * Math.PI) / 180;
    const dφ = φ2 - φ1;
    const dλ = ((b[0] - a[0]) * Math.PI) / 180;
    const h = Math.sin(dφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(dλ / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
}

/** `count` evenly spaced points along a [lng, lat] line, each with its heading in degrees. */
export function routeArrows(coords: Pos[], count = 10): { pos: Pos; deg: number }[] {
    const segs = coords.slice(1).map((p, i) => meters(coords[i], p));
    const total = segs.reduce((s, d) => s + d, 0);
    const out: { pos: Pos; deg: number }[] = [];
    if (total <= 0) return out;
    for (let k = 1; k <= count; k++) {
        const target = (total * k) / (count + 1);
        let acc = 0;
        let i = 0;
        while (i < segs.length && acc + segs[i] < target) acc += segs[i++];
        if (i >= segs.length) break;
        const a = coords[i];
        const b = coords[i + 1];
        const t = segs[i] > 0 ? (target - acc) / segs[i] : 0;
        out.push({ pos: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], deg: bearing(a, b) });
    }
    return out;
}
