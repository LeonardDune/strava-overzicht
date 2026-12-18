import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// A missing "}" makes the browser swallow every rule after it (it happened
// once after a merge: the toast styles were lost). Cheap guard.
describe('styles.css', () => {
    it('has balanced braces', () => {
        const css = readFileSync(fileURLToPath(new URL('../client/src/styles.css', import.meta.url)), 'utf8')
            .replace(/\/\*[\s\S]*?\*\//g, '');
        let depth = 0;
        for (const ch of css) {
            if (ch === '{') depth++;
            if (ch === '}') depth--;
            expect(depth).toBeGreaterThanOrEqual(0);
        }
        expect(depth).toBe(0);
    });
});
