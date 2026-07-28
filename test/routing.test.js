import { describe, it, expect } from 'vitest';
import { isPointNotFound, routingErrorMessage } from '../server/services/routing.js';

const pointNotFound = { response: { data: { error: { code: 2010, message: 'Could not find routable point...' } } } };
const noRoute = { response: { data: { error: { code: 2009 } } } };
const tooLong = { response: { data: { error: { code: 2004 } } } };
const other = new Error('network down');

describe('routing error helpers', () => {
    it('detects ORS point-not-found (code 2010)', () => {
        expect(isPointNotFound(pointNotFound)).toBe(true);
        expect(isPointNotFound(noRoute)).toBe(false);
        expect(isPointNotFound(other)).toBe(false);
        expect(isPointNotFound(undefined)).toBeFalsy();
    });

    it('produces friendly Dutch messages per case', () => {
        expect(routingErrorMessage(pointNotFound)).toMatch(/begaanbare weg/);
        expect(routingErrorMessage(noRoute)).toMatch(/geen route/i);
        expect(routingErrorMessage(tooLong)).toMatch(/te lang/i);
        expect(routingErrorMessage(other)).toMatch(/mislukt/i);
    });
});
