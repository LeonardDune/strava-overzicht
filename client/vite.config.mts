import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// This config is ESM (.mts) so Vite loads it via import() rather than require(),
// which keeps it working on Node versions that cannot require() ESM-only Vite.
// ESM has no __dirname; derive it from import.meta.url.
const clientDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(clientDir, '..');

// Backend routes to proxy to Express during `vite dev`.
const backend = 'http://localhost:3000';

// The shared tile module is a hand-written UMD file. In the dev server Vite
// serves source files as native ESM and does NOT run the CommonJS→ESM interop,
// so a `default` import of the UMD file fails ("does not provide an export named
// 'default'"). The UMD IIFE assigns its API to the global (window.TileUtils) in
// a browser; this dev-only plugin appends an ESM `export default` that re-exports
// that value, giving the importer a real default binding. The production build
// handles the same file via Rollup's CommonJS plugin (build.commonjsOptions).
function sharedUmdEsmInterop() {
    return {
        name: 'shared-umd-esm-interop',
        apply: 'serve' as const,
        transform(code: string, id: string) {
            const file = id.replace(/\\/g, '/').split('?')[0];
            if (file.endsWith('/shared/tiles.js')) {
                return { code: `${code}\nexport default globalThis.TileUtils;\n`, map: null };
            }
            return null;
        },
    };
}

export default defineConfig({
    root: clientDir,
    plugins: [
        react(),
        sharedUmdEsmInterop(),
        VitePWA({
            // The updated service worker activates itself and refreshes open tabs;
            // no user prompt needed for this single-user app.
            registerType: 'autoUpdate',
            // Registered from main.tsx (virtual:pwa-register) instead of the
            // injected registerSW.js: only that variant reloads the open page
            // once a new version has taken over, so a deploy is visible on the
            // next visit instead of one visit later.
            injectRegister: false,
            includeAssets: ['icon.svg', 'strava/*.svg'],
            manifest: {
                name: 'Zwerfkaart',
                short_name: 'Zwerfkaart',
                description:
                    'Al je ritten en wandelingen op één kaart, met heatmap, squadrats en routes naar plekken waar je nog niet geweest bent.',
                lang: 'nl',
                start_url: '/',
                scope: '/',
                display: 'standalone',
                background_color: '#ffffff',
                theme_color: '#0F7B83',
                icons: [
                    { src: '/pwa-192.png', sizes: '192x192', type: 'image/png' },
                    { src: '/pwa-512.png', sizes: '512x512', type: 'image/png' },
                    { src: '/pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
                    { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
                ],
            },
            workbox: {
                // A new version takes over right away. Without these the new
                // worker sat in "waiting" for as long as any tab of the app was
                // open, so deploys stayed invisible (the old precached bundle
                // kept being served).
                skipWaiting: true,
                clientsClaim: true,
                // Precache the built app shell (JS/CSS/HTML) so it opens offline.
                globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
                // SPA: unknown navigations fall back to the cached index.html,
                // except API/OAuth routes which must always hit the server.
                navigateFallback: '/index.html',
                navigateFallbackDenylist: [/^\/api/, /^\/activities/, /^\/athlete/, /^\/login/, /^\/redirect/, /^\/healthz/],
                runtimeCaching: [
                    {
                        // Basemap tiles (OpenStreetMap light + CARTO dark): serve from
                        // cache instantly, refresh in the background, cap the store so
                        // it never grows without bound. Makes the map usable offline
                        // for areas you've already looked at.
                        urlPattern: ({ url }) =>
                            /(^|\.)tile\.openstreetmap\.org$/.test(url.hostname) ||
                            /(^|\.)basemaps\.cartocdn\.com$/.test(url.hostname),
                        handler: 'StaleWhileRevalidate',
                        options: {
                            cacheName: 'map-tiles',
                            expiration: { maxEntries: 500, maxAgeSeconds: 60 * 60 * 24 * 30 },
                            cacheableResponse: { statuses: [0, 200] },
                        },
                    },
                ],
            },
        }),
    ],
    build: {
        outDir: path.resolve(projectRoot, 'dist'),
        emptyOutDir: true,
        // The shared tile module is a hand-written UMD file; let the CommonJS
        // plugin interpret its module.exports so Rollup can bundle it.
        commonjsOptions: {
            include: [/shared[\\/]tiles\.js$/, /node_modules/],
            transformMixedEsModules: true,
        },
    },
    server: {
        // Allow importing the shared UMD tile module from ../shared.
        fs: { allow: [projectRoot] },
        proxy: {
            '/activities': backend,
            '/athlete': backend,
            '/login': backend,
            '/redirect': backend,
            '/api': backend,
        },
    },
});
