/** Escape text for safe inclusion in an XML element. */
function xmlEscape(s: string): string {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Builds a GPX 1.1 track from route coordinates ([lng, lat] order, as GeoJSON).
 * An optional `desc` is written into the track's `<desc>` (used to carry planner
 * diagnostics so a downloaded route can be inspected afterwards).
 */
export function routeToGpx(coordinates: [number, number][], name = 'Squadrats route', desc?: string): string {
    const points = coordinates
        .map(([lng, lat]) => `      <trkpt lat="${lat.toFixed(6)}" lon="${lng.toFixed(6)}"></trkpt>`)
        .join('\n');
    const descTag = desc ? `\n    <desc>${xmlEscape(desc)}</desc>` : '';
    return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Strava Activity Map" xmlns="http://www.topografix.com/GPX/1/1">
  <trk>
    <name>${name}</name>${descTag}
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
