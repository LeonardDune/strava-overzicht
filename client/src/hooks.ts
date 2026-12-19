import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchActivityUpdates, fetchSettings, putHome, fetchActivities, fetchDetailProgress, fetchSyncProgress, fetchExploration, fetchMaxSquare, fetchMe, fetchStats, fetchTiles, type StatsParams } from './api/client';
import { detailRefetchInterval } from './lib/detailProgress';
import { SEEN_KEY, shouldShowCard, type RideSummary } from './lib/afterRide';
import type { AthleteSettings, LatLng } from './types';
import {
    PLANNER_OPTIONS_KEY,
    parsePlannerOptions,
    serializePlannerOptions,
    type PlannerOptions,
} from './lib/plannerOptions';

export function useMe() {
    return useQuery({
        queryKey: ['me'],
        queryFn: fetchMe,
        retry: false,
        staleTime: 5 * 60 * 1000,
    });
}

export function useActivities(enabled: boolean) {
    return useQuery({
        queryKey: ['activities'],
        queryFn: fetchActivities,
        enabled,
        staleTime: 5 * 60 * 1000,
    });
}

/** Tracks browser online/offline state (navigator.onLine + online/offline events). */
export function useOnlineStatus(): boolean {
    const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
    useEffect(() => {
        const on = () => setOnline(true);
        const off = () => setOnline(false);
        window.addEventListener('online', on);
        window.addEventListener('offline', off);
        return () => {
            window.removeEventListener('online', on);
            window.removeEventListener('offline', off);
        };
    }, []);
    return online;
}

export interface GeoState {
    location: LatLng | null;
    resolved: boolean; // true once we have a fix or a definitive failure
    error: string | null;
}

/** Current GPS location via the browser Geolocation API. */
export function useGeolocation(): GeoState & { refresh: () => void } {
    const [state, setState] = useState<GeoState>({ location: null, resolved: false, error: null });

    const refresh = useCallback(() => {
        if (!('geolocation' in navigator)) {
            setState({ location: null, resolved: true, error: 'unsupported' });
            return;
        }
        navigator.geolocation.getCurrentPosition(
            (pos) =>
                setState({ location: { lat: pos.coords.latitude, lng: pos.coords.longitude }, resolved: true, error: null }),
            (err) => setState({ location: null, resolved: true, error: err.message }),
            { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 }
        );
    }, []);

    useEffect(() => {
        refresh();
    }, [refresh]);

    return { ...state, refresh };
}

const HOME_KEY = 'home_location';

/** A user's "home" start location, persisted in localStorage (per device). */
/** Settings stored per athlete on the server: home and planner presets (EPIC 24). */
export function useSettings(enabled: boolean) {
    return useQuery({ queryKey: ['settings'], queryFn: fetchSettings, enabled, staleTime: 5 * 60 * 1000 });
}

/**
 * Home location (F24.3). Lives on the server per athlete, so it is the same on
 * every device; localStorage keeps a copy for the first paint and offline. A
 * home set earlier on this device (before the server kept it) is moved to the
 * server once.
 */
export function useHome(enabled = true): { home: LatLng | null; setHome: (p: LatLng) => void; clearHome: () => void } {
    const queryClient = useQueryClient();
    const { data, isSuccess } = useSettings(enabled);
    const [local, setLocal] = useState<LatLng | null>(() => {
        try {
            const raw = localStorage.getItem(HOME_KEY);
            return raw ? (JSON.parse(raw) as LatLng) : null;
        } catch {
            return null;
        }
    });

    const save = useCallback(
        (p: LatLng | null) => {
            try {
                if (p) localStorage.setItem(HOME_KEY, JSON.stringify(p));
                else localStorage.removeItem(HOME_KEY);
            } catch {
                // storage blocked: the server copy still holds
            }
            setLocal(p);
            queryClient.setQueryData<AthleteSettings>(['settings'], (s) => (s ? { ...s, home: p } : s));
            putHome(p)
                .then((s) => {
                    queryClient.setQueryData(['settings'], s);
                    // The max-square growth window is picked relative to home.
                    queryClient.invalidateQueries({ queryKey: ['maxsquare'] });
                })
                .catch(() => {
                    // offline or server error: kept locally, retried on the next change
                });
        },
        [queryClient]
    );

    // Once: move a home that only this device knows to the server; otherwise
    // follow the server (set on another device).
    const migrated = useRef(false);
    useEffect(() => {
        if (!isSuccess || !data || migrated.current) return;
        migrated.current = true;
        if (!data.home && local) save(local);
        else if (data.home && (data.home.lat !== local?.lat || data.home.lng !== local?.lng)) {
            try {
                localStorage.setItem(HOME_KEY, JSON.stringify(data.home));
            } catch {
                /* ignore */
            }
            setLocal(data.home);
        }
    }, [isSuccess, data, local, save]);

    const home = isSuccess && data ? data.home ?? (migrated.current ? null : local) : local;
    return { home, setHome: (p) => save(p), clearHome: () => save(null) };
}

/**
 * The planner's ride choices (sport, sfeer, doelen, streefafstand). Held above
 * the Planner so a tab switch keeps them, and remembered per device.
 */
export function usePlannerOptions(): {
    options: PlannerOptions;
    updateOptions: (patch: Partial<PlannerOptions>) => void;
} {
    const [options, setOptions] = useState<PlannerOptions>(() => {
        try {
            const raw = localStorage.getItem(PLANNER_OPTIONS_KEY);
            return parsePlannerOptions(raw ? JSON.parse(raw) : null);
        } catch {
            return parsePlannerOptions(null);
        }
    });

    useEffect(() => {
        try {
            localStorage.setItem(PLANNER_OPTIONS_KEY, serializePlannerOptions(options));
        } catch {
            // Storage full or blocked (private mode): the choices still hold for this visit.
        }
    }, [options]);

    const updateOptions = useCallback((patch: Partial<PlannerOptions>) => {
        setOptions((o) => ({ ...o, ...patch }));
    }, []);

    return { options, updateOptions };
}

export function useVisitedTiles(enabled: boolean, zoom = 14) {
    return useQuery({
        queryKey: ['tiles', zoom],
        queryFn: () => fetchTiles(zoom),
        enabled,
        staleTime: 5 * 60 * 1000,
    });
}

/**
 * Progress of the full GPS tracks behind accurate tiles (F4.1.7). When more
 * tracks have come in, the tile sets and max square are fetched again.
 */
/** Polls the first-sync progress while the activities are still loading (F23.3). */
export function useSyncProgress(enabled: boolean) {
    return useQuery({
        queryKey: ['syncProgress'],
        queryFn: fetchSyncProgress,
        enabled,
        refetchInterval: enabled ? 1000 : false,
        gcTime: 0,
    });
}

export function useDetailProgress(enabled: boolean) {
    const queryClient = useQueryClient();
    const q = useQuery({
        queryKey: ['detailProgress'],
        queryFn: fetchDetailProgress,
        enabled,
        refetchInterval: (query) => detailRefetchInterval(query.state.data),
    });
    const done = q.data?.done;
    const [seen, setSeen] = useState<number | undefined>(undefined);
    useEffect(() => {
        if (done === undefined) return;
        if (seen !== undefined && done > seen) {
            queryClient.invalidateQueries({ queryKey: ['tiles'] });
            queryClient.invalidateQueries({ queryKey: ['maxsquare'] });
        }
        setSeen(done);
    }, [done, seen, queryClient]);
    return q;
}

/**
 * New rides while the app is open (F24.1b). Strava tells the server through the
 * webhook; the app asks the server every minute (and when it comes back into
 * view) whether anything changed, and then fetches the activities and tiles
 * again. A recent new ride not yet seen on this device gets a card.
 */
export function useActivityUpdates(enabled: boolean, onNewRide: (s: RideSummary) => void) {
    const queryClient = useQueryClient();
    const { data } = useQuery({
        queryKey: ['activityUpdates'],
        queryFn: fetchActivityUpdates,
        enabled,
        refetchInterval: 60 * 1000,
        staleTime: 0,
    });
    const lastVersion = useRef<number | null>(null);
    const notify = useRef(onNewRide);
    notify.current = onNewRide;
    useEffect(() => {
        if (!data) return;
        if (lastVersion.current !== null && data.version > lastVersion.current) {
            for (const key of ['activities', 'tiles', 'maxsquare', 'stats', 'detailProgress']) {
                queryClient.invalidateQueries({ queryKey: [key] });
            }
        }
        lastVersion.current = data.version;
        let seen: string | null = null;
        try {
            seen = localStorage.getItem(SEEN_KEY);
        } catch {
            /* private mode: show it anyway */
        }
        if (shouldShowCard(data.summary, seen, Date.now())) {
            try {
                localStorage.setItem(SEEN_KEY, data.summary.activityId);
            } catch {
                /* ignore */
            }
            notify.current(data.summary);
        }
    }, [data, queryClient]);
}

export function useMaxSquare(enabled: boolean) {
    return useQuery({
        queryKey: ['maxsquare'],
        queryFn: fetchMaxSquare,
        enabled,
        staleTime: 5 * 60 * 1000,
    });
}

/** Exploration scoreboard (EPIC 21). Refetched with the tiles when detailed tracks arrive. */
export function useExploration(enabled: boolean) {
    return useQuery({
        queryKey: ['tiles', 'exploration'],
        queryFn: fetchExploration,
        enabled,
        staleTime: 5 * 60 * 1000,
    });
}

export function useStats(params: StatsParams, enabled: boolean) {
    return useQuery({
        queryKey: ['stats', params],
        queryFn: () => fetchStats(params),
        enabled,
        staleTime: 60 * 1000,
    });
}

interface BeforeInstallPromptEvent extends Event {
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/** Captures the PWA install prompt so we can offer an "Install app" action. */
export function useInstallPrompt(): { canInstall: boolean; promptInstall: () => void } {
    const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);

    useEffect(() => {
        const onPrompt = (e: Event) => {
            e.preventDefault();
            setDeferred(e as BeforeInstallPromptEvent);
        };
        const onInstalled = () => setDeferred(null);
        window.addEventListener('beforeinstallprompt', onPrompt);
        window.addEventListener('appinstalled', onInstalled);
        return () => {
            window.removeEventListener('beforeinstallprompt', onPrompt);
            window.removeEventListener('appinstalled', onInstalled);
        };
    }, []);

    const promptInstall = () => {
        if (!deferred) return;
        deferred.prompt();
        deferred.userChoice.finally(() => setDeferred(null));
    };

    return { canInstall: !!deferred, promptInstall };
}

type Theme = 'light' | 'dark';

/**
 * Colour scheme with a manual override. Defaults to the system preference and
 * follows it until the user toggles; the choice is then remembered.
 */
export function useTheme(): { theme: Theme; toggleTheme: () => void } {
    const [theme, setTheme] = useState<Theme>(() => {
        const stored = localStorage.getItem('theme');
        if (stored === 'light' || stored === 'dark') return stored;
        return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    });

    useEffect(() => {
        // Follow the system only while the user has not chosen explicitly.
        if (localStorage.getItem('theme')) return;
        const mq = window.matchMedia('(prefers-color-scheme: dark)');
        const onChange = (e: MediaQueryListEvent) => setTheme(e.matches ? 'dark' : 'light');
        mq.addEventListener('change', onChange);
        return () => mq.removeEventListener('change', onChange);
    }, []);

    useEffect(() => {
        document.documentElement.dataset.theme = theme;
    }, [theme]);

    const toggleTheme = () =>
        setTheme((prev) => {
            const next = prev === 'dark' ? 'light' : 'dark';
            localStorage.setItem('theme', next);
            return next;
        });

    return { theme, toggleTheme };
}
