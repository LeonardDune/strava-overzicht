import React from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClient } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { get, set, del } from 'idb-keyval';
import 'leaflet/dist/leaflet.css';
import './styles.css';
import { registerSW } from 'virtual:pwa-register';
import App from './App';

// Service worker: after a deploy the new version installs, takes over and the
// page reloads itself. Also look for a new version whenever the app comes back
// to the foreground (an installed app can stay open for days).
registerSW({
    immediate: true,
    onRegisteredSW(_url, registration) {
        if (!registration) return;
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') registration.update().catch(() => {});
        });
    },
});

// Keep fetched data around long enough to survive a reload and serve the app
// offline. gcTime must be >= the persister maxAge or queries get dropped before
// they can be restored.
const MONTH = 1000 * 60 * 60 * 24 * 30;

const queryClient = new QueryClient({
    defaultOptions: {
        queries: {
            gcTime: MONTH,
            staleTime: 5 * 60 * 1000,
            retry: false,
            refetchOnWindowFocus: false,
        },
    },
});

// Persist the whole query cache (activities, athlete, tiles, stats) to IndexedDB
// so the app opens instantly and works offline with the last-synced data.
const persister = createAsyncStoragePersister({
    key: 'strava-overzicht-query-cache',
    throttleTime: 1000,
    storage: {
        getItem: (k) => get<string>(k).then((v) => v ?? null),
        setItem: (k, v) => set(k, v),
        removeItem: (k) => del(k),
    },
});

ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
        <PersistQueryClientProvider
            client={queryClient}
            persistOptions={{ persister, maxAge: MONTH, buster: 'v1' }}
        >
            <App />
        </PersistQueryClientProvider>
    </React.StrictMode>
);
