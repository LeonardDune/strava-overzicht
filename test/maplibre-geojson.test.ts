import { describe, it, expect, vi } from 'vitest';

// The component module imports maplibre-gl (WebGL); only the pure helper is tested.
vi.mock('maplibre-gl', () => ({ Map: class {}, NavigationControl: class {}, Popup: class {}, setWorkerUrl: () => {} }));
vi.mock('maplibre-gl/dist/maplibre-gl-worker.mjs?url', () => ({ default: '' }));
vi.mock('maplibre-gl/dist/maplibre-gl.css', () => ({}));

import polyline from '@mapbox/polyline';
import { activitiesToGeoJson } from '../client/src/components/MapLibreView';
import type { Activity } from '../client/src/types';

describe('MapLibre trial: activities as GeoJSON', () => {
    it('turns encoded polylines into lng/lat lines and skips activities without a route', () => {
        const enc = polyline.encode([
            [52.0, 4.3],
            [52.1, 4.4],
        ]);
        const fc = activitiesToGeoJson([
            { id: 1, type: 'Ride', polyline: enc } as Activity,
            { id: 2, type: 'Run', polyline: null } as Activity,
        ]);
        expect(fc.features).toHaveLength(1);
        expect(fc.features[0].properties).toEqual({ id: 1, color: '#FC4C02' });
        expect(fc.features[0].geometry.coordinates).toEqual([
            [4.3, 52.0],
            [4.4, 52.1],
        ]);
    });
});
