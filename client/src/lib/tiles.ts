// Typed wrapper around the shared UMD tile module (single source of truth,
// also required by the Node backend). Vite bundles the CommonJS export.
import TileUtilsModule from '../../../shared/tiles.js';

export interface TileXY {
    x: number;
    y: number;
}

export interface LatLng {
    lat: number;
    lng: number;
}

export interface TileBounds {
    north: number;
    south: number;
    east: number;
    west: number;
}

export interface TileUtilsApi {
    lngLatToTile(lat: number, lng: number, z: number): TileXY;
    tileToLatLng(x: number, y: number, z: number): LatLng;
    tileToBounds(x: number, y: number, z: number): TileBounds;
    tileCenter(x: number, y: number, z: number): LatLng;
    tileKey(x: number, y: number): string;
    polylineToTiles(latlngs: [number, number][], z: number): Set<string>;
    polylineToTilesInset(latlngs: [number, number][], z: number, insetM: number): Set<string>;
    visitedTiles(activities: unknown[], z: number, decode?: (encoded: string) => [number, number][]): Set<string>;
}

const TileUtils = TileUtilsModule as unknown as TileUtilsApi;
export default TileUtils;
