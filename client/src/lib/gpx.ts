/** Builds a GPX 1.1 track from route coordinates ([lng, lat] order, as GeoJSON). */
export function routeToGpx(coordinates: [number, number][], name = 'Squadrats route'): string {
    const points = coordinates
        .map(([lng, lat]) => `      <trkpt lat="${lat.toFixed(6)}" lon="${lng.toFixed(6)}"></trkpt>`)
        .join('\n');
    return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Strava Activity Map" xmlns="http://www.topografix.com/GPX/1/1">
  <trk>
    <name>${name}</name>
    <trkseg>
${points}
    </trkseg>
  </trk>
</gpx>`;
}

/** Triggers a download of the GPX content in the browser. */
export function downloadGpx(gpx: string, filename = 'squadrats-route.gpx'): void {
    const blob = new Blob([gpx], { type: 'application/gpx+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
}
