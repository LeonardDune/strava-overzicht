import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// This config is ESM (.mts) so Vite loads it via import() rather than require(),
// which keeps it working on Node versions that cannot require() ESM-only Vite.
// ESM has no __dirname; derive it from import.meta.url.
const clientDir = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(clientDir, '..');

// Backend routes to proxy to Express during `vite dev`.
const backend = 'http://localhost:3000';

export default defineConfig({
    root: clientDir,
    plugins: [react()],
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
