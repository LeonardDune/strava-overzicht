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

// iOS Web Share assigns the shared item's type from the File's MIME. With the
// specific `application/gpx+xml`, iOS often maps it to a generic/text type and
// the share sheet drops GPX-import apps (Komoot, Strava, …), leaving only AirDrop
// and Messages. A generic `application/octet-stream` makes iOS fall back to the
// `.gpx` filename extension for the type, which is what surfaces those apps — the
// same reason a *downloaded* .gpx opens straight into them.
function gpxFile(gpx: string, filename = 'squadrats-route.gpx', type = 'application/octet-stream'): File {
    return new File([gpx], filename, { type });
}

/** Whether the browser can share a GPX file via the Web Share API (mobile, HTTPS). */
export function canShareGpx(): boolean {
    if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return false;
    // Probe with a REAL, non-empty .gpx: iOS Safari reports canShare=false for a
    // 0-byte file, which was hiding the Deel button entirely. If canShare isn't
    // implemented but share is, offer it anyway (we fall back to a download when
    // the actual share throws).
    if (typeof navigator.canShare === 'function') {
        try {
            return navigator.canShare({ files: [gpxFile('<gpx version="1.1"></gpx>', 'route.gpx')] });
        } catch {
            return false;
        }
    }
    return true;
}

/**
 * Share the GPX via the native share sheet (send to Komoot, Garmin Connect,
 * messaging, …). Returns false when sharing isn't available so the caller can
 * fall back to a download. Cancelling the sheet is not an error.
 */
export async function shareGpx(gpx: string, name = 'Squadrats route', filename = 'squadrats-route.gpx'): Promise<boolean> {
    // Give the file a route-named .gpx filename (some apps match on it), and share
    // ONLY the file — no title/text. Adding text makes Android's chooser surface
    // messaging/text targets and hide file-import targets (Komoot, OsmAnd, Drive…).
    const safe = name.replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 60) || 'squadrats-route';
    const file = gpxFile(gpx, filename === 'squadrats-route.gpx' ? `${safe}.gpx` : filename);
    if (typeof navigator.share !== 'function') return false;
    // Only block when the engine can feature-detect files AND says no; if canShare
    // is absent, try anyway and let the catch fall back to a download.
    if (typeof navigator.canShare === 'function' && !navigator.canShare({ files: [file] })) return false;
    try {
        await navigator.share({ files: [file] });
    } catch (err) {
        if ((err as Error)?.name === 'AbortError') return true; // user cancelled
        throw err;
    }
    return true;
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
