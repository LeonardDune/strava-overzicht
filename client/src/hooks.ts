import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { fetchActivities, fetchMe, fetchStats, type StatsParams } from './api/client';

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

export function useStats(params: StatsParams, enabled: boolean) {
    return useQuery({
        queryKey: ['stats', params],
        queryFn: () => fetchStats(params),
        enabled,
        staleTime: 60 * 1000,
    });
}

/** Tracks the user's preferred colour scheme, reacting to system changes. */
export function useTheme(): 'light' | 'dark' {
    const [theme, setTheme] = useState<'light' | 'dark'>(() =>
        window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
    );

    useEffect(() => {
        const mq = window.matchMedia('(prefers-color-scheme: dark)');
        const onChange = (e: MediaQueryListEvent) => setTheme(e.matches ? 'dark' : 'light');
        mq.addEventListener('change', onChange);
        return () => mq.removeEventListener('change', onChange);
    }, []);

    useEffect(() => {
        document.documentElement.dataset.theme = theme;
    }, [theme]);

    return theme;
}
