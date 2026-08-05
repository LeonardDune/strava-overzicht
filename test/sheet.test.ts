import { describe, it, expect } from 'vitest';
import { stepSnap, cycleSnap, SNAPS, type Snap } from '../client/src/lib/sheet';

describe('bottom-sheet snap logic', () => {
    it('has the stands ordered shallow → deep', () => {
        expect(SNAPS).toEqual<Snap[]>(['peek', 'half', 'full']);
    });

    it('stepSnap opens one stand at a time (dir=1)', () => {
        expect(stepSnap('peek', 1)).toBe('half');
        expect(stepSnap('half', 1)).toBe('full');
    });

    it('stepSnap closes one stand at a time (dir=-1)', () => {
        expect(stepSnap('full', -1)).toBe('half');
        expect(stepSnap('half', -1)).toBe('peek');
    });

    it('stepSnap clamps at the ends instead of wrapping', () => {
        expect(stepSnap('full', 1)).toBe('full');
        expect(stepSnap('peek', -1)).toBe('peek');
    });

    it('cycleSnap advances and wraps full → peek', () => {
        expect(cycleSnap('peek')).toBe('half');
        expect(cycleSnap('half')).toBe('full');
        expect(cycleSnap('full')).toBe('peek');
    });
});
