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
 * polylineToTiles marks every tile the LINE crosses, not only tiles that hold a
 * vertex: a planned route or a simplified summary polyline has few vertices on
 * a long straight road, and counting only vertices missed tiles in between
 * (above all z17). Segments longer than MAX_FILL_M are treated as a gap (GPS
 * pause, tunnel, train) and are not filled.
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

    // Segments longer than this are a gap in the recording, not a ridden line.
    var MAX_FILL_M = 3000;

    /** Fractional tile coordinates (web mercator) of a lat/lng at zoom z. */
    function fracTile(lat, lng, z) {
        var n = Math.pow(2, z);
        var latRad = lat * Math.PI / 180;
        return {
            fx: (lng + 180) / 360 * n,
            fy: (1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2 * n,
        };
    }

    function approxMeters(a, b) {
        var la = ((a[0] + b[0]) / 2) * Math.PI / 180;
        var dx = (b[1] - a[1]) * Math.cos(la) * 111320;
        var dy = (b[0] - a[0]) * 110540;
        return Math.sqrt(dx * dx + dy * dy);
    }

    /**
     * Adds every tile a straight (mercator) segment passes through to `out`
     * (grid traversal, Amanatides & Woo). Exact for the segment, also when it
     * only clips the corner of a tile.
     */
    function addSegmentTiles(a, b, z, out) {
        var p = fracTile(a[0], a[1], z);
        var q = fracTile(b[0], b[1], z);
        var x = Math.floor(p.fx);
        var y = Math.floor(p.fy);
        var xEnd = Math.floor(q.fx);
        var yEnd = Math.floor(q.fy);
        out.add(tileKey(x, y));
        var dx = q.fx - p.fx;
        var dy = q.fy - p.fy;
        var stepX = dx > 0 ? 1 : -1;
        var stepY = dy > 0 ? 1 : -1;
        var tDeltaX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
        var tDeltaY = dy !== 0 ? Math.abs(1 / dy) : Infinity;
        var tMaxX = dx !== 0 ? (dx > 0 ? (x + 1 - p.fx) : (p.fx - x)) * tDeltaX : Infinity;
        var tMaxY = dy !== 0 ? (dy > 0 ? (y + 1 - p.fy) : (p.fy - y)) * tDeltaY : Infinity;
        var guard = Math.abs(xEnd - x) + Math.abs(yEnd - y) + 2;
        while ((x !== xEnd || y !== yEnd) && guard-- > 0) {
            if (tMaxX < tMaxY) {
                x += stepX;
                tMaxX += tDeltaX;
            } else {
                y += stepY;
                tMaxY += tDeltaY;
            }
            out.add(tileKey(x, y));
        }
    }

    /**
     * Set of tile keys touched by a single decoded polyline: every tile the line
     * passes through, including tiles between two vertices. A segment longer
     * than MAX_FILL_M counts only its end points (a gap in the recording).
     * @param {Array<Array<number>>} latlngs - [[lat, lng], ...]
     * @returns {Set<string>}
     */
    function polylineToTiles(latlngs, z) {
        var tiles = new Set();
        for (var i = 0; i < latlngs.length; i++) {
            var t = lngLatToTile(latlngs[i][0], latlngs[i][1], z);
            tiles.add(tileKey(t.x, t.y));
            if (i > 0 && approxMeters(latlngs[i - 1], latlngs[i]) <= MAX_FILL_M) {
                addSegmentTiles(latlngs[i - 1], latlngs[i], z, tiles);
            }
        }
        return tiles;
    }

    /**
     * Tiles a planned line reaches at least `insetM` metres deep. A route that
     * only grazes a tile edge is no safe catch: GPS noise often keeps the real
     * track outside it. The line is sampled every ~10 m; a sample counts for its
     * tile only when it lies `insetM` or more from every edge of that tile.
     * @param {Array<Array<number>>} latlngs - [[lat, lng], ...]
     * @param {number} z
     * @param {number} insetM
     * @returns {Set<string>}
     */
    function polylineToTilesInset(latlngs, z, insetM) {
        var tiles = new Set();
        if (!latlngs.length) return tiles;
        var n = Math.pow(2, z);
        // Tile edge length in metres at this latitude (mercator: same in x and y).
        var tileM = 40075016.686 * Math.cos(latlngs[0][0] * Math.PI / 180) / n;
        var inset = Math.min(Math.max(insetM || 0, 0) / tileM, 0.49);
        function consider(lat, lng) {
            var f = fracTile(lat, lng, z);
            var x = Math.floor(f.fx);
            var y = Math.floor(f.fy);
            var u = f.fx - x;
            var v = f.fy - y;
            if (u >= inset && u <= 1 - inset && v >= inset && v <= 1 - inset) tiles.add(tileKey(x, y));
        }
        consider(latlngs[0][0], latlngs[0][1]);
        for (var i = 1; i < latlngs.length; i++) {
            var a = latlngs[i - 1];
            var b = latlngs[i];
            var steps = Math.max(1, Math.ceil(approxMeters(a, b) / 10));
            for (var k = 1; k <= steps; k++) {
                var f = k / steps;
                consider(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f);
            }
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
        polylineToTilesInset,
        getEncodedPolyline,
        visitedTiles,
        visitFrequency,
    };
}));
