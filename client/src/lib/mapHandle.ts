// The bit of a map the app itself drives (recentre, search, set home, fit a
// saved route). Leaflet's Map satisfies it as is; the MapLibre map gets a small
// adapter, so App.tsx does not care which engine is showing.
// Zoom levels are Leaflet's (256 px tiles); the adapter converts.
export interface MapHandle {
    setView(center: [number, number], zoom: number): unknown;
    getCenter(): { lat: number; lng: number };
    getZoom(): number;
    fitBounds(latLngs: [number, number][], options?: { padding?: [number, number] }): unknown;
}
