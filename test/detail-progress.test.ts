import { describe, it, expect } from 'vitest';
import { detailProgressLabel, detailProgressTitle, detailRefetchInterval } from '../client/src/lib/detailProgress';

describe('accurate-tiles progress text (F4.1.7)', () => {
    it('shows a short label only while tracks are still coming in', () => {
        expect(detailProgressLabel({ total: 1200, done: 340 })).toBe('tegels 28%');
        expect(detailProgressLabel({ total: 1200, done: 1200 })).toBeNull();
        expect(detailProgressLabel({ total: 0, done: 0 })).toBeNull();
        expect(detailProgressLabel(undefined)).toBeNull();
    });

    it('says where it stands in the title', () => {
        expect(detailProgressTitle({ total: 1200, done: 340 })).toContain('340 van 1200');
        expect(detailProgressTitle({ total: 5, done: 5 })).toBe('Nauwkeurige tegels: alle 5 activiteiten');
        expect(detailProgressTitle({ total: 0, done: 0 })).toBeNull();
    });

    it('polls only while incomplete', () => {
        expect(detailRefetchInterval({ total: 10, done: 3 })).toBe(120000);
        expect(detailRefetchInterval({ total: 10, done: 10 })).toBe(false);
        expect(detailRefetchInterval(undefined)).toBe(false);
    });
});
