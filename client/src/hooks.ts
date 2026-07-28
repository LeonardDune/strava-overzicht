import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { fetchActivities, fetchMe, fetchStats, fetchTiles, type StatsParams } from './api/client';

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

export function useVisitedTiles(enabled: boolean, zoom = 14) {
    return useQuery({
        queryKey: ['tiles', zoom],
        queryFn: () => fetchTiles(zoom),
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
