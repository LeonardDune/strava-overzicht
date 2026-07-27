import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

// Backend routes to proxy to Express during `vite dev`.
const backend = 'http://localhost:3000';

export default defineConfig({
    root: __dirname,
    plugins: [react()],
    build: {
        outDir: path.resolve(__dirname, '..', 'dist'),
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
        fs: { allow: [path.resolve(__dirname, '..')] },
        proxy: {
            '/activities': backend,
            '/athlete': backend,
            '/login': backend,
            '/redirect': backend,
            '/api': backend,
        },
    },
});
