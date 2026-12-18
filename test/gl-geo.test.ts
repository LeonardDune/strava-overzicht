import { describe, it, expect } from 'vitest';
import polyline from '@mapbox/polyline';
import {
    activitiesToGeoJson,
    activityProps,
    boundsOfLatLngs,
    maxSquareGeoJson,
    routeArrows,
    squadratsGeoJson,
    visibleCategories,
    SQ14_MIN_ZOOM,
    SQ17_MIN_ZOOM,
} from '../client/src/lib/glGeo';
import TileUtils from '../client/src/lib/tiles';
import { DEFAULT_LAYER_VISIBILITY } from '../client/src/lib/layers';
import type { Activity, MaxSquareResponse } from '../client/src/types';

const enc = polyline.encode([
    [52.0, 4.3],
    [52.1, 4.4],
]);

describe('MapLibre map: activities', () => {
    it('turns encoded polylines into lng/lat lines, keeps the tracks and skips activities without a route', () => {
        const { fc, tracks } = activitiesToGeoJson([
            { id: 1, type: 'Ride', polyline: enc } as Activity,
            { id: 2, type: 'Run', polyline: null } as Activity,
        ]);
        expect(fc.features).toHaveLength(1);
        expect(fc.features[0].properties).toMatchObject({ id: 1, layer: 'normal', typeColor: '#FC4C02' });
        expect(fc.features[0].geometry.coordinates).toEqual([
            [4.3, 52.0],
            [4.4, 52.1],
        ]);
        expect(tracks.get(1)).toEqual([
            [52.0, 4.3],
            [52.1, 4.4],
        ]);
    });

    it('puts each activity in the same category layer as the Leaflet map', () => {
        expect(activityProps({ id: 1, type: 'Ride', activity_category: 'Thuisrondje' } as Activity)).toMatchObject({ layer: 'home', color: '#9370DB' });
        expect(activityProps({ id: 2, type: 'Ride', activity_category: 'Woon-werkverkeer' } as Activity)).toMatchObject({ layer: 'commute', color: '#4CAF50' });
        expect(activityProps({ id: 3, type: 'Ride', activity_category: 'Meerdaagse tocht', journey_id: 'j1' } as Activity)).toMatchObject({ layer: 'multiDay', width: 4 });
        // A multi-day category without a journey falls back to a normal line.
        expect(activityProps({ id: 4, type: 'Ride', activity_category: 'Meerdaagse tocht' } as Activity)).toMatchObject({ layer: 'normal' });
    });

    it('lists the category layers that are switched on', () => {
        expect(visibleCategories(DEFAULT_LAYER_VISIBILITY)).toEqual(['home', 'commute', 'normal', 'multiDay']);
        expect(visibleCategories({ ...DEFAULT_LAYER_VISIBILITY, home: false, normal: false })).toEqual(['commute', 'multiDay']);
    });

    it('computes bounds as [[west, south], [east, north]]', () => {
        expect(boundsOfLatLngs([[52, 4.3], [52.2, 4.1]])).toEqual([[4.1, 52], [4.3, 52.2]]);
        expect(boundsOfLatLngs([])).toBeNull();
    });
});

describe('MapLibre map: squadrats grid', () => {
    const t = TileUtils.lngLatToTile(52.0, 4.3, 14);
    const b = TileUtils.tileToBounds(t.x, t.y, 14);
    const view = { west: b.west - 0.01, east: b.east + 0.01, north: b.north + 0.01, south: b.south - 0.01 };

    it('fills visited z14 tiles and draws the grid from zoom 10', () => {
        const g = squadratsGeoJson({ ...view, zoom: SQ14_MIN_ZOOM }, new Set([`${t.x},${t.y}`]), null);
        expect(g.fills.features).toHaveLength(1);
        expect(g.fills.features[0].properties.level).toBe(14);
        expect(g.lines.features.length).toBeGreaterThan(0);
        expect(g.lines.features.every((f) => f.properties.level === 14)).toBe(true);
    });

    it('draws nothing when zoomed out, and z17 only from zoom 13', () => {
        expect(squadratsGeoJson({ ...view, zoom: SQ14_MIN_ZOOM - 1 }, new Set([`${t.x},${t.y}`]), null).fills.features).toHaveLength(0);
        const g = squadratsGeoJson({ ...view, zoom: SQ17_MIN_ZOOM }, null, null);
        expect(g.lines.features.some((f) => f.properties.level === 17)).toBe(true);
    });
});

describe('MapLibre map: max square and route arrows', () => {
    it('outlines the square and fills the tiles needed to grow it', () => {
        const data = {
            zoom: 14,
            square: { size: 2, bounds: { north: 52.1, south: 52.0, east: 4.4, west: 4.3 } },
            nextSize: 3,
            window: null,
            needed: [{ key: `${t0.x},${t0.y}`, x: t0.x, y: t0.y, lat: 52, lng: 4.3 }],
        } as unknown as MaxSquareResponse;
        const g = maxSquareGeoJson(data);
        expect(g.outline.features).toHaveLength(1);
        expect(g.needed.features).toHaveLength(1);
        expect(maxSquareGeoJson(null).outline.features).toHaveLength(0);
    });

    it('spreads arrows along the route, pointing the way it goes', () => {
        const arrows = routeArrows([
            [4.3, 52.0],
            [4.3, 52.1],
        ], 3);
        expect(arrows).toHaveLength(3);
        expect(arrows[1].pos[1]).toBeCloseTo(52.05, 3);
        expect(arrows[0].deg).toBeCloseTo(0, 1); // due north
    });
});

const t0 = TileUtils.lngLatToTile(52.0, 4.3, 14);
