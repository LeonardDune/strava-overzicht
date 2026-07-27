import type {
    Activity,
    Athlete,
    StatsResponse,
    StatsInterval,
    TilesResponse,
    PlanRequest,
    PlanResponse,
} from '../types';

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

export async function postPlan(req: PlanRequest): Promise<PlanResponse> {
    const res = await fetch('/api/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(req),
    });
    if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Routeplanning mislukt (${res.status}).`);
    }
    return res.json() as Promise<PlanResponse>;
}
