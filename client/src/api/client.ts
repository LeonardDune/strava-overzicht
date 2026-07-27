import type { Activity, Athlete, StatsResponse, StatsInterval, TilesResponse } from '../types';

async function getJson<T>(url: string): Promise<T> {
    const res = await fetch(url);
    if (!res.ok) {
        throw new Error(`Request failed (${res.status}): ${res.statusText}`);
    }
    return res.json() as Promise<T>;
}

export function fetchActivities(token: string): Promise<Activity[]> {
    return getJson<Activity[]>(`/activities?token=${encodeURIComponent(token)}`);
}

export function fetchAthlete(token: string): Promise<Athlete> {
    return getJson<Athlete>(`/athlete?token=${encodeURIComponent(token)}`);
}

export interface StatsParams {
    token: string;
    interval: StatsInterval;
    type: string;
    year: string;
    rolling?: boolean;
    compare?: boolean;
}

export function fetchStats(params: StatsParams): Promise<StatsResponse> {
    const q = new URLSearchParams({
        token: params.token,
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
