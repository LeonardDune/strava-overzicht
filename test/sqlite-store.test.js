import { describe, it, expect, beforeAll } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

// One fresh DATA_DIR with old JSON stores in it, set before the stores load.
let dir, db, sessions, routes;
beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sqlite-store-'));
    process.env.DATA_DIR = dir;
    fs.writeFileSync(
        path.join(dir, 'sessions.json'),
        JSON.stringify({ oud1: { access_token: 'a', refresh_token: 'r', expires_at: 1, athlete_id: 7 } })
    );
    fs.writeFileSync(
        path.join(dir, 'routes.json'),
        JSON.stringify({ 7: { r1: { id: 'r1', name: 'Oude rit', createdAt: 1000, waypoints: [] } } })
    );
    db = await import('../server/services/db.js');
    sessions = await import('../server/services/session.js');
    routes = await import('../server/services/routes.js');
});

describe('SQLite stores (P6.5)', () => {
    it('imports the old JSON stores and keeps the files', () => {
        expect(sessions.getSession('oud1')).toMatchObject({ access_token: 'a', athlete_id: 7 });
        expect(routes.listRoutes(7).map((r) => r.name)).toEqual(['Oude rit']);
        expect(fs.existsSync(path.join(dir, 'sessions.json'))).toBe(true);
        expect(fs.existsSync(path.join(dir, 'routes.json'))).toBe(true);
        expect(fs.existsSync(path.join(dir, 'app.db'))).toBe(true);
    });

    it('never imports again, so deleted data stays deleted after a restart', () => {
        sessions.deleteSession('oud1');
        routes.deleteRoute(7, 'r1');
        db.closeDb();
        expect(sessions.getSession('oud1')).toBeUndefined();
        expect(routes.listRoutes(7)).toEqual([]);
    });

    it('keeps data across a restart', () => {
        const id = sessions.createSession({ access_token: 'x', refresh_token: 'y', expires_at: 2 });
        const r = routes.saveRoute(8, { name: 'Blijft' });
        db.closeDb();
        expect(sessions.getSession(id)).toEqual({ access_token: 'x', refresh_token: 'y', expires_at: 2 });
        expect(routes.getRoute(8, r.id).name).toBe('Blijft');
    });

    it('caps saved routes per user at 200, dropping the oldest', () => {
        for (let i = 0; i < 202; i++) routes.saveRoute(9, { name: `r${i}` });
        const names = routes.listRoutes(9).map((r) => r.name);
        expect(names).toHaveLength(200);
        expect(names[0]).toBe('r201');
        expect(names).not.toContain('r0');
        expect(names).not.toContain('r1');
    });

    it('does not let one user touch another user\'s route', () => {
        const r = routes.saveRoute(10, { name: 'van 10' });
        expect(routes.renameRoute(11, r.id, 'kaap')).toBeNull();
        expect(routes.deleteRoute(11, r.id)).toBe(false);
        expect(routes.getRoute(10, r.id).name).toBe('van 10');
    });
});
