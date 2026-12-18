import { describe, it, expect } from 'vitest';
import NodeCache from 'node-cache';
import { athleteKey, invalidateAthlete } from '../server/utils/athleteCache.js';

describe('athlete-scoped cache', () => {
    it('invalidates one athlete without touching another', () => {
        const cache = new NodeCache();
        cache.set(athleteKey(1, 'tiles_14'), 'a');
        cache.set(athleteKey(1, 'tiles_17'), 'b');
        cache.set(athleteKey(12, 'tiles_14'), 'c'); // prefix "1" must not match "12:"
        invalidateAthlete(cache, 1);
        expect(cache.keys()).toEqual([athleteKey(12, 'tiles_14')]);
        invalidateAthlete(cache);
        expect(cache.keys()).toEqual([]);
    });
});
