import { describe, it, expect } from 'vitest';
import { isPointNotFound, routingErrorMessage } from '../server/services/routing/index.js';

// ORS-shaped errors (error.code).
const orsPointNotFound = { response: { data: { error: { code: 2010, message: 'Could not find routable point...' } } } };
const orsNoRoute = { response: { data: { error: { code: 2009 } } } };
const orsTooLong = { response: { data: { error: { code: 2004 } } } };

// Valhalla-shaped errors (error_code).
const valPointNotFound = { response: { data: { error_code: 171, error: 'No suitable edges near location' } } };
const valNoRoute = { response: { data: { error_code: 170, error: 'unconnected regions' } } };
const valTooLong = { response: { data: { error_code: 154, error: 'exceeds max distance' } } };

const other = new Error('network down');

describe('routing error helpers (engine-agnostic)', () => {
    it('detects point-not-found for ORS (2010) and Valhalla (171)', () => {
        expect(isPointNotFound(orsPointNotFound)).toBe(true);
        expect(isPointNotFound(valPointNotFound)).toBe(true);
        expect(isPointNotFound(orsNoRoute)).toBe(false);
        expect(isPointNotFound(valNoRoute)).toBe(false);
        expect(isPointNotFound(other)).toBe(false);
        expect(isPointNotFound(undefined)).toBeFalsy();
    });

    it('produces friendly Dutch messages per case for ORS', () => {
        expect(routingErrorMessage(orsPointNotFound)).toMatch(/begaanbare weg/);
        expect(routingErrorMessage(orsNoRoute)).toMatch(/geen route/i);
        expect(routingErrorMessage(orsTooLong)).toMatch(/te lang/i);
        expect(routingErrorMessage(other)).toMatch(/mislukt/i);
    });

    it('produces friendly Dutch messages per case for Valhalla', () => {
        expect(routingErrorMessage(valPointNotFound)).toMatch(/begaanbare weg/);
        expect(routingErrorMessage(valNoRoute)).toMatch(/geen route/i);
        expect(routingErrorMessage(valTooLong)).toMatch(/te lang/i);
    });
});
