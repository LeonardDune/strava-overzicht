import type {
    Activity,
    Athlete,
    StatsResponse,
    StatsInterval,
    TilesResponse,
    DetailProgress,
    ExplorationResponse,
    PlanRequest,
    PlanResponse,
    SavedRoute,
    SaveRouteRequest,
    MaxSquareResponse,
    GeocodeResult,
    LatLng,
    ElevationResponse,
    RouteGeometry,
    AthleteSettings,
    PlannerPreset,
} from '../types';
import type { ActivityUpdates } from '../lib/afterRide';

async function getJson<T>(url: string): Promise<T> {
    const res = await fetch(url);
    if (!res.ok) {
        throw new Error(`Request failed (${res.status}): ${res.statusText}`);
    }
    return res.json() as Promise<T>;
}

export interface MeResponse {
    authenticated: boolean;
    athlete?: Athlete;
}

/** Auth state. Returns { authenticated: false } on 401 rather than throwing. */
export async function fetchMe(): Promise<MeResponse> {
    const res = await fetch('/api/me');
    if (res.status === 401) return { authenticated: false };
    if (!res.ok) throw new Error(`Request failed (${res.status}): ${res.statusText}`);
    return res.json() as Promise<MeResponse>;
}

export async function logout(): Promise<void> {
    await fetch('/api/logout', { method: 'POST' });
}

// Auth travels via the httpOnly session cookie (same-origin fetch sends it).
export function fetchActivities(): Promise<Activity[]> {
    return getJson<Activity[]>('/activities');
}

export function fetchAthlete(): Promise<Athlete> {
    return getJson<Athlete>('/athlete');
}

export interface StatsParams {
    interval: StatsInterval;
    type: string;
    year: string;
    rolling?: boolean;
    compare?: boolean;
}

export function fetchStats(params: StatsParams): Promise<StatsResponse> {
    const q = new URLSearchParams({
        interval: params.interval,
        type: params.type,
        year: params.year,
    });
    if (params.rolling) q.set('rolling', 'true');
    if (params.compare) q.set('compare', 'true');
    return getJson<StatsResponse>(`/api/stats/distance?${q.toString()}`);
}

export function fetchTiles(zoom = 14): Promise<TilesResponse> {
    return getJson<TilesResponse>(`/api/tiles?zoom=${zoom}`);
}

export function fetchExploration(): Promise<ExplorationResponse> {
    return getJson<ExplorationResponse>('/api/stats/exploration');
}

export interface SyncProgress {
    active: boolean;
    fetched: number;
    expected: number | null;
}

/** Progress of a running first sync (F23.3). */
export function fetchSyncProgress(): Promise<SyncProgress> {
    return getJson<SyncProgress>('/api/sync-progress');
}

/** Last change that came in via the Strava webhook, with the card after the last new ride (F24.1b). */
export function fetchActivityUpdates(): Promise<ActivityUpdates> {
    return getJson<ActivityUpdates>('/api/activity-updates');
}

export function fetchDetailProgress(): Promise<DetailProgress> {
    return getJson<DetailProgress>('/api/tiles/detail-status');
}

export function fetchMaxSquare(): Promise<MaxSquareResponse> {
    return getJson<MaxSquareResponse>('/api/maxsquare');
}

export async function postPlan(req: PlanRequest): Promise<PlanResponse> {
    const res = await fetch('/api/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // Ask for diagnostics too: they get embedded in the downloaded GPX so a
        // planned route can be inspected after the fact.
        body: JSON.stringify({ ...req, debug: true }),
    });
    if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Routeplanning mislukt (${res.status}).`);
    }
    return res.json() as Promise<PlanResponse>;
}

/** Place search for the planner search bar, biased toward `near` (map centre). */
export async function fetchGeocode(q: string, near: LatLng | null, signal?: AbortSignal): Promise<GeocodeResult[]> {
    const params = new URLSearchParams({ q });
    if (near) {
        params.set('lat', near.lat.toFixed(3));
        params.set('lng', near.lng.toFixed(3));
    }
    const res = await fetch(`/api/geocode?${params.toString()}`, { signal });
    if (!res.ok) {
        const b = await res.json().catch(() => ({}));
        throw new Error(b.error || `Zoeken mislukt (${res.status}).`);
    }
    const { results } = (await res.json()) as { results: GeocodeResult[] };
    return results;
}

/** Elevation profile for a route geometry (planned or saved). */
export async function fetchElevation(geometry: RouteGeometry): Promise<ElevationResponse> {
    return sendJson<ElevationResponse>('/api/plan/elevation', 'POST', { coordinates: geometry.coordinates });
}

async function sendJson<T>(url: string, method: string, body?: unknown): Promise<T> {
    const res = await fetch(url, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
        const b = await res.json().catch(() => ({}));
        throw new Error(b.error || `Verzoek mislukt (${res.status}).`);
    }
    return res.json() as Promise<T>;
}

export async function fetchSavedRoutes(): Promise<SavedRoute[]> {
    const { routes } = await getJson<{ routes: SavedRoute[] }>('/api/routes');
    return routes;
}

export async function saveRoute(req: SaveRouteRequest): Promise<SavedRoute> {
    const { route } = await sendJson<{ route: SavedRoute }>('/api/routes', 'POST', req);
    return route;
}

export async function fetchSavedRoute(id: string): Promise<SavedRoute> {
    const { route } = await getJson<{ route: SavedRoute }>(`/api/routes/${id}`);
    return route;
}

export async function renameSavedRoute(id: string, name: string): Promise<SavedRoute> {
    const { route } = await sendJson<{ route: SavedRoute }>(`/api/routes/${id}`, 'PATCH', { name });
    return route;
}

export async function deleteSavedRoute(id: string): Promise<void> {
    await sendJson<{ ok: boolean }>(`/api/routes/${id}`, 'DELETE');
}

// --- per-athlete settings (EPIC 24) ---
export function fetchSettings(): Promise<AthleteSettings> {
    return getJson<AthleteSettings>('/api/settings');
}

export function putHome(home: LatLng | null): Promise<AthleteSettings> {
    return sendJson<AthleteSettings>('/api/settings/home', 'PUT', home ? home : { home: null });
}

export async function createPreset(p: Omit<PlannerPreset, 'id'>): Promise<PlannerPreset> {
    return (await sendJson<{ preset: PlannerPreset }>('/api/settings/presets', 'POST', p)).preset;
}

export async function updatePreset(
    id: string,
    patch: Partial<Omit<PlannerPreset, 'id'>>
): Promise<PlannerPreset> {
    return (await sendJson<{ preset: PlannerPreset }>(`/api/settings/presets/${encodeURIComponent(id)}`, 'PUT', patch)).preset;
}

export async function removePreset(id: string): Promise<void> {
    const res = await fetch(`/api/settings/presets/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (!res.ok && res.status !== 404) throw new Error(`Verzoek mislukt (${res.status}).`);
}
