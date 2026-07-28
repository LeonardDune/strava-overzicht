import { describe, it, expect } from 'vitest';
import {
    createSession,
    getSession,
    updateSession,
    deleteSession,
    isExpired,
} from '../server/services/session.js';

describe('session store', () => {
    const tokens = { access_token: 'a1', refresh_token: 'r1', expires_at: 2000000000 };

    it('creates, reads, updates and deletes a session', () => {
        const id = createSession(tokens);
        expect(typeof id).toBe('string');
        expect(getSession(id)).toEqual(tokens);

        updateSession(id, { access_token: 'a2', expires_at: 2100000000 });
        expect(getSession(id)).toEqual({ access_token: 'a2', refresh_token: 'r1', expires_at: 2100000000 });

        deleteSession(id);
        expect(getSession(id)).toBeUndefined();
    });

    it('returns undefined for a missing or empty id', () => {
        expect(getSession(undefined)).toBeUndefined();
        expect(getSession('does-not-exist')).toBeUndefined();
    });
});

describe('isExpired', () => {
    const now = 1_000_000;

    it('is true when past or within the buffer', () => {
        expect(isExpired(now - 10, now)).toBe(true); // already past
        expect(isExpired(now + 30, now, 60)).toBe(true); // inside 60s buffer
    });

    it('is false when comfortably in the future', () => {
        expect(isExpired(now + 3600, now, 60)).toBe(false);
    });

    it('treats a missing expiry as expired', () => {
        expect(isExpired(undefined, now)).toBe(true);
        expect(isExpired(0, now)).toBe(true);
    });
});
