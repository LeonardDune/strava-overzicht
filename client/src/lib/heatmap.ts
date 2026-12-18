// Heatmap scale for the activity map (see MapLayers).

// Heatmap cells are this many zoom levels finer than the map (2 → ~64 px
// cells), so they read as a texture instead of screen-filling blocks.
const HEATMAP_ZOOM_OFFSET = 2;
const HEATMAP_MAX_TILE_ZOOM = 16;

export function heatmapTileZoom(mapZoom: number): number {
    return Math.min(Math.round(mapZoom) + HEATMAP_ZOOM_OFFSET, HEATMAP_MAX_TILE_ZOOM);
}

export function getHeatmapColor(count: number, maxCount: number): string {
    const ratio = Math.min(count / maxCount, 1);
    if (ratio > 0.8) return '#b30000';
    if (ratio > 0.6) return '#e34a33';
    if (ratio > 0.4) return '#fc8d59';
    if (ratio > 0.2) return '#fdbb84';
    return '#fdd49e';
}
