/**
 * Shared slippy-map tile utilities.
 *
 * Single source of truth for the tile math used by both the browser (heatmap,
 * planner) and the Node backend (visited-tile set). Written as a UMD module so
 * the same file works as a CommonJS require() in Node and as a global
 * (window.TileUtils) via <script> in the browser — no bundler required.
 *
 * Tiles follow the standard OSM "slippy map" scheme, the same grid Squadrats
 * uses: zoom 14 = "squadrats", zoom 17 = "squadratinhos".
 *
 * NOTE: polylineToTiles marks tiles that contain a polyline *vertex*. For dense
 * summary polylines this is a good approximation; it can miss a tile that a long
 * straight segment crosses without a vertex inside it. Good enough for the
 * heatmap and a first planner; revisit with segment-tile rasterisation if needed.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.TileUtils = factory();
    }
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /**
     * Converts a lat/lng to its tile x/y at a given zoom.
     * @returns {{x: number, y: number}}
     */
    function lngLatToTile(lat, lng, z) {
        const n = Math.pow(2, z);
        const x = Math.floor((lng + 180) / 360 * n);
        const latRad = lat * Math.PI / 180;
        const y = Math.floor(
            (1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2 * n
        );
        return { x, y };
    }

    /**
     * Returns the north-west (top-left) corner of a tile.
     * @returns {{lat: number, lng: number}}
     */
    function tileToLatLng(x, y, z) {
        const n = Math.pow(2, z);
        const lng = x / n * 360 - 180;
        const k = Math.PI - 2 * Math.PI * y / n;
        const lat = 180 / Math.PI * Math.atan(0.5 * (Math.exp(k) - Math.exp(-k)));
        return { lat, lng };
    }

    /**
     * Returns the geographic bounds of a tile.
     * @returns {{north: number, south: number, east: number, west: number}}
     */
    function tileToBounds(x, y, z) {
        const nw = tileToLatLng(x, y, z);
        const se = tileToLatLng(x + 1, y + 1, z);
        return { north: nw.lat, west: nw.lng, south: se.lat, east: se.lng };
    }

    /**
     * Returns the centre of a tile.
     * @returns {{lat: number, lng: number}}
     */
    function tileCenter(x, y, z) {
        return tileToLatLng(x + 0.5, y + 0.5, z);
    }

    /** Canonical key for a tile. */
    function tileKey(x, y) {
        return `${x},${y}`;
    }

    /**
     * Set of tile keys touched by a single decoded polyline.
     * @param {Array<Array<number>>} latlngs - [[lat, lng], ...]
     * @returns {Set<string>}
     */
    function polylineToTiles(latlngs, z) {
        const tiles = new Set();
        for (let i = 0; i < latlngs.length; i++) {
            const { x, y } = lngLatToTile(latlngs[i][0], latlngs[i][1], z);
            tiles.add(tileKey(x, y));
        }
        return tiles;
    }

    /** Reads an encoded polyline from either the client or raw-Strava shape. */
    function getEncodedPolyline(activity) {
        if (!activity) return null;
        if (activity.polyline) return activity.polyline;
        // Full-resolution track when the server has fetched it (F4.1.7), else the simplified one.
        if (activity.map && activity.map.polyline) return activity.map.polyline;
        if (activity.map && activity.map.summary_polyline) return activity.map.summary_polyline;
        return null;
    }

    /**
     * Union of all tiles visited across a list of activities.
     * @param {Array<Object>} activities
     * @param {number} z
     * @param {Function} [decode] - encoded polyline -> [[lat, lng], ...].
     *   Defaults to the global `polyline.decode` when available (browser).
     * @returns {Set<string>}
     */
    function visitedTiles(activities, z, decode) {
        const decodeFn = decode
            || (typeof polyline !== 'undefined' ? polyline.decode : null);
        if (typeof decodeFn !== 'function') {
            throw new Error('visitedTiles: a polyline decode function is required');
        }
        const all = new Set();
        for (let i = 0; i < activities.length; i++) {
            const encoded = getEncodedPolyline(activities[i]);
            if (!encoded) continue;
            const latlngs = decodeFn(encoded);
            const tiles = polylineToTiles(latlngs, z);
            tiles.forEach((key) => all.add(key));
        }
        return all;
    }

    /**
     * How often each tile was visited: the number of activities that pass
     * through it (counted once per activity). Drives "prefer roads you've
     * rarely/never ridden" — low count = fresh terrain.
     * @param {Array<Object>} activities
     * @param {number} z
     * @param {Function} [decode]
     * @returns {Map<string, number>} tile key -> visit count
     */
    function visitFrequency(activities, z, decode) {
        const decodeFn = decode
            || (typeof polyline !== 'undefined' ? polyline.decode : null);
        if (typeof decodeFn !== 'function') {
            throw new Error('visitFrequency: a polyline decode function is required');
        }
        const freq = new Map();
        for (let i = 0; i < activities.length; i++) {
            const encoded = getEncodedPolyline(activities[i]);
            if (!encoded) continue;
            const latlngs = decodeFn(encoded);
            const tiles = polylineToTiles(latlngs, z); // Set: each tile once per activity
            tiles.forEach((key) => freq.set(key, (freq.get(key) || 0) + 1));
        }
        return freq;
    }

    return {
        lngLatToTile,
        tileToLatLng,
        tileToBounds,
        tileCenter,
        tileKey,
        polylineToTiles,
        getEncodedPolyline,
        visitedTiles,
        visitFrequency,
    };
}));
