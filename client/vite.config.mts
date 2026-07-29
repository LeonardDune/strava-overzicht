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
    plugins: [react(), sharedUmdEsmInterop()],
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
