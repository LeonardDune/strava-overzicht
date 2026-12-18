import { defineConfig } from 'vitest/config';

// Backend/shared unit tests live in test/. The client (client/) is built and
// type-checked separately via Vite, so keep Vitest scoped to test/.
export default defineConfig({
    test: {
        include: ['test/**/*.test.{js,ts}'],
        setupFiles: ['test/setup-data-dir.js'],
    },
});
