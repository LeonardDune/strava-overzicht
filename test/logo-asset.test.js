import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

// The app bar and login screen import client/src/assets/logo.svg (hashed by the
// build, never stale); the PWA manifest and favicon use client/public/icon.svg.
// Both must stay the same picture.
describe('logo', () => {
    it('in-app logo matches the PWA icon', () => {
        const root = path.resolve(__dirname, '..');
        const a = readFileSync(path.join(root, 'client/src/assets/logo.svg'), 'utf8');
        const b = readFileSync(path.join(root, 'client/public/icon.svg'), 'utf8');
        expect(a).toBe(b);
    });
});
