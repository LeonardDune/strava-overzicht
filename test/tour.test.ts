import { describe, it, expect } from 'vitest';
import { nearestNeighbourOrder, twoOpt, orderTour, weaveTiles, type Pt } from '../client/src/lib/tour';

// Total path length of start→…→end (open path), in scaled degrees.
function pathLen(start: Pt, pts: Pt[]): number {
    const kLng = Math.cos((start.lat * Math.PI) / 180);
    let sum = 0;
    let cur = start;
    for (const p of pts) {
        const dx = (p.lng - cur.lng) * kLng;
        const dy = p.lat - cur.lat;
        sum += Math.hypot(dx, dy);
        cur = p;
    }
    return sum;
}

describe('orderTour (grow-square tile ordering)', () => {
    const start: Pt = { lat: 52.0, lng: 4.4 };

    it('returns [] for no tiles and keeps a single tile', () => {
        expect(orderTour(start, [])).toEqual([]);
        expect(orderTour(start, [{ lat: 52.01, lng: 4.41 }])).toEqual([{ lat: 52.01, lng: 4.41 }]);
    });

    it('does not lose or duplicate any tile', () => {
        const tiles: Pt[] = [];
        for (let i = 0; i < 12; i++) tiles.push({ lat: 52 + (i % 4) * 0.01, lng: 4.4 + Math.floor(i / 4) * 0.01 });
        const ordered = orderTour(start, tiles);
        expect(ordered).toHaveLength(tiles.length);
        // same multiset of points
        const key = (p: Pt) => `${p.lat},${p.lng}`;
        expect(new Set(ordered.map(key))).toEqual(new Set(tiles.map(key)));
    });

    it('caps to maxPoints', () => {
        const tiles: Pt[] = [];
        for (let i = 0; i < 60; i++) tiles.push({ lat: 52 + i * 0.001, lng: 4.4 });
        expect(orderTour(start, tiles, 46)).toHaveLength(46);
    });

    it('2-opt uncrosses a zig-zag: the ordered path is no longer than nearest-neighbour', () => {
        // A grid of tiles where greedy NN is known to zig-zag.
        const tiles: Pt[] = [];
        for (let r = 0; r < 4; r++) {
            for (let c = 0; c < 4; c++) tiles.push({ lat: 52 + r * 0.02, lng: 4.4 + c * 0.02 });
        }
        const kLng = Math.cos((start.lat * Math.PI) / 180);
        const nn = nearestNeighbourOrder(start, tiles, kLng);
        const opt = orderTour(start, tiles);
        expect(pathLen(start, opt)).toBeLessThanOrEqual(pathLen(start, nn) + 1e-9);
    });

    it('weaveTiles keeps the placed points as start/end and inserts tiles between them', () => {
        const A: Pt = { lat: 52.0, lng: 4.4 };
        const B: Pt = { lat: 52.0, lng: 4.5 };
        const tiles: Pt[] = [
            { lat: 52.001, lng: 4.44 },
            { lat: 52.001, lng: 4.42 },
            { lat: 52.001, lng: 4.46 },
        ];
        const seq = weaveTiles([A, B], tiles, 48);
        expect(seq[0]).toEqual(A); // start honoured
        expect(seq[seq.length - 1]).toEqual(B); // end honoured
        expect(seq).toHaveLength(2 + tiles.length); // nothing lost
        const key = (p: Pt) => `${p.lat},${p.lng}`;
        for (const t of tiles) expect(seq.map(key)).toContain(key(t));
    });

    it('weaveTiles honours placed vias in their given order', () => {
        const anchors: Pt[] = [
            { lat: 52.0, lng: 4.4 },
            { lat: 52.05, lng: 4.45 },
            { lat: 52.0, lng: 4.5 },
        ];
        const tiles: Pt[] = [{ lat: 52.02, lng: 4.42 }];
        const seq = weaveTiles(anchors, tiles, 48);
        // the three anchors keep their relative order
        const idx = anchors.map((a) => seq.findIndex((p) => p.lat === a.lat && p.lng === a.lng));
        expect(idx[0]).toBeLessThan(idx[1]);
        expect(idx[1]).toBeLessThan(idx[2]);
    });

    it('weaveTiles caps the total length', () => {
        const anchors: Pt[] = [{ lat: 52.0, lng: 4.4 }, { lat: 52.0, lng: 4.5 }];
        const tiles: Pt[] = [];
        for (let i = 0; i < 60; i++) tiles.push({ lat: 52.001 * (1 + i * 1e-4), lng: 4.4 + i * 0.001 });
        expect(weaveTiles(anchors, tiles, 48)).toHaveLength(48);
    });

    it('weaveTiles with a single anchor orders the tiles after it', () => {
        const A: Pt = { lat: 52.0, lng: 4.4 };
        const tiles: Pt[] = [{ lat: 52.02, lng: 4.4 }, { lat: 52.01, lng: 4.4 }];
        const seq = weaveTiles([A], tiles, 48);
        expect(seq[0]).toEqual(A);
        expect(seq).toHaveLength(3);
    });

    it('twoOpt straightens a deliberately tangled order', () => {
        const kLng = Math.cos((start.lat * Math.PI) / 180);
        // Points on a line but handed to us out of order → a tangled path.
        const line: Pt[] = [0, 1, 2, 3, 4, 5].map((i) => ({ lat: 52 + i * 0.01, lng: 4.4 }));
        const tangled = [start, line[0], line[3], line[1], line[4], line[2], line[5]];
        const before = pathLen(start, tangled.slice(1));
        const after = pathLen(start, twoOpt(tangled.slice(), kLng).slice(1));
        expect(after).toBeLessThan(before);
        // The optimal order along a straight line is monotonic → length == span.
        expect(after).toBeCloseTo(0.05, 6);
    });
});
