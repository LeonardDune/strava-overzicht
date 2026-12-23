const express = require('express');
const path = require('path');
const polyline = require('@mapbox/polyline');
const routing = require('../services/routing');
const { readActivitiesWithDetail } = require('../services/strava');
const {
    destPoint,
    bearingBetween,
    headingsAlong,
    ringLoopPoints,
    countSharpReversals,
    detourCount,
    haversineMeters,
    unriddenShare,
    candidateCost,
    angleDiff,
    rankLoopOrientations,
    distinctOrientations,
    runLimited,
} = require('../utils/planner');
const { hotTileRects } = require('../utils/hotTiles');
const { tileSamples, bestEntry, corridorTiles, insertAlongRoute } = require('../utils/tileTargets');
const { downsampleLine, buildProfile } = require('../utils/elevation');
const { routeCells, pickDistinctOptions, routeDirection } = require('../utils/routeOptions');
const weather = require('../services/weather/openmeteo');
const { windOnRoute, windSummary, windFactor } = require('../utils/wind');
const { visitedTiles, visitFrequency, polylineToTiles, polylineToTilesInset, lngLatToTile, tileKey } = require(path.join(__dirname, '..', '..', 'shared', 'tiles'));

const router = express.Router();

const Z = 14; // squadrats
const MAX_COORDS = 50; // keep within routing-engine per-request location limits
const MAX_TARGET_KM = 400;
const TARGET_BAND = 0.05; // hit the requested distance within ±5%
const MAX_ROUTING_CALLS = 32; // budget for all sweeps together (2 directions/sides + 1 avoid-variant, samples + refinement)
// "Drukste wegen" exclusion budget per request. Defaults match Valhalla's own
// service_limits (max_exclude_polygons_length / _vertices); raise both together
// when the Valhalla config allows more.
const EXCLUDE_PERIMETER_M = Number(process.env.ROUTE_EXCLUDE_PERIMETER_M) || 10000;
const EXCLUDE_VERTICES = Number(process.env.ROUTE_EXCLUDE_VERTICES) || 100;
const ROUTE_CONCURRENCY = 4; // routing calls in flight at once (keeps a self-hosted engine and ORS limits happy)
const PICKUP_MAX_M = 900; // squadrats within this distance of a loop are worth a detour check
const PICKUP_BASES = 2; // loops we try to enrich with tile pickups (1 locate + 1 route each)
const ZF = 17; // fine grid for "ongereden wegen" (squadratinhos, ~190 m)
// Snap limits (metres). User waypoints stay tight (reach roughly there); the
// generated loop points snap generously to *some* road — the engine's costing
// keeps a bike off roads it may not use, so a generous snap is safe.
const WP_SNAP_M = 1000;
const RING_SNAP_M = 1500;
const HEADING_TOL = 55; // how strictly the router honours each point's travel heading (degrees)
const ARC_DEG = 300; // angular span of the generated loop (a near-full circle)

// A planned route must reach this far into a tile before we count it as caught:
// a line that only grazes an edge often stays outside it on the real GPS track.
const TILE_INSET_M = 30;
const REVERSE_TOP = 2; // with wind: best round trips also routed the other way round (F28.3)
const DEPART_MAX_AHEAD_MS = 3 * 24 * 3600e3; // the forecast covers today and the next two days

/**
 * Departure time for the wind (F28.4): an ISO string or ms; missing, invalid
 * or in the past means now.
 */
function parseDepartAt(v, now = Date.now()) {
    const t = typeof v === 'number' ? v : typeof v === 'string' ? Date.parse(v) : NaN;
    if (!Number.isFinite(t) || t < now) return now;
    return Math.min(t, now + DEPART_MAX_AHEAD_MS);
}

/** Unvisited z14 tile keys the route geometry reaches at least TILE_INSET_M deep. */
function newTilesOnRoute(geometry, visited) {
    const latlngs = geometry.coordinates.map(([lng, lat]) => [lat, lng]);
    const onRoute = polylineToTilesInset(latlngs, Z, TILE_INSET_M);
    return [...onRoute].filter((k) => !visited.has(k));
}

/**
 * POST /api/plan
 * Body: {
 *   points: [{lat,lng}, ...]   // ordered: start, vias..., end (>= 2)
 *   mode, roundTrip:boolean,
 *   squadrats:boolean,         // bias the loop's tiles toward unvisited squadrats
 *   preferNewRoads:boolean,    // bias the loop onto roads in never-visited tiles
 *   targetKm:number,           // aimed total distance (loop hits it within ±5%)
 *   vibe:string                // "sfeer" costing preset (natuur/vlak/klimmen/vlot); optional
 * }
 */
const VIBES = new Set(['natuur', 'vlak', 'klimmen', 'vlot']);

router.post('/', async (req, res) => {
    const { points: inPoints, mode, roundTrip, squadrats, targetKm, preferNewRoads } = req.body || {};
    let points = inPoints;
    // Unknown/absent vibe → no override (undefined), so old clients keep working.
    const vibe = VIBES.has(req.body?.vibe) ? req.body.vibe : undefined;
    // Meewind (EPIC 28): weigh the wind forecast at the departure time.
    const wantWind = req.body?.wind === true;
    const departMs = parseDepartAt(req.body?.departAt);

    // A round trip with a target distance needs only a start; everything else
    // needs a begin and an end.
    const singleOk = !!roundTrip && Number(targetKm) > 0;
    if (!Array.isArray(points) || points.length < (singleOk ? 1 : 2)) {
        return res.status(400).json({
            error: roundTrip ? 'Kies een startpunt en een streefafstand.' : 'Kies minstens een begin- en eindpunt.',
        });
    }
    if (points.some((p) => !p || typeof p.lat !== 'number' || typeof p.lng !== 'number')) {
        return res.status(400).json({ error: 'Ongeldig punt (lat/lng ontbreekt).' });
    }
    if (!routing.supportsMode(mode)) {
        return res.status(400).json({ error: `Modus '${mode}' wordt niet ondersteund (zwemmen kan niet worden gepland).` });
    }
    const targetM = Math.min(Math.max(Number(targetKm) || 0, 0), MAX_TARGET_KM) * 1000;

    if (!routing.isConfigured()) {
        return res.status(503).json({
            error: 'Routeplanning is niet geconfigureerd: stel VALHALLA_URL of ORS_API_KEY in en herstart de server.',
        });
    }

    const warnings = [];

    try {
        // Tile targets (e.g. "max square vergroten"): a point that carries `tile`
        // ("x,y" at z14) only needs to TOUCH that tile. Replace its centre by the
        // road point inside the tile that adds the least between its neighbours;
        // two passes, so neighbouring tile targets settle on each other. A tile
        // with no road inside is dropped with a warning.
        let resolvedPoints = null;
        const tileOf = (p) => (typeof p.tile === 'string' && /^\d+,\d+$/.test(p.tile) ? p.tile.split(',').map(Number) : null);
        if (points.some(tileOf) && routing.supportsLocate()) {
            const idx = points.map((p, i) => (tileOf(p) ? i : -1)).filter((i) => i >= 0);
            const samplesPer = idx.map((i) => {
                const [x, y] = tileOf(points[i]);
                return tileSamples(x, y, Z, 60, 3);
            });
            let snapped = [];
            try {
                snapped = await routing.locate(samplesPer.flat(), mode, { radiusMeters: 200, vibe });
            } catch {
                snapped = samplesPer.flat().map(() => null);
            }
            const cur = points.map((p) => [p.lng, p.lat]);
            const entries = new Map();
            for (let pass = 0; pass < 2; pass++) {
                let off = 0;
                idx.forEach((i, j) => {
                    const [x, y] = tileOf(points[i]);
                    const sl = snapped.slice(off, off + samplesPer[j].length);
                    off += samplesPer[j].length;
                    const prev = i > 0 ? cur[i - 1] : null;
                    const next = i < cur.length - 1 ? cur[i + 1] : roundTrip ? cur[0] : null;
                    const e = bestEntry(sl, x, y, Z, prev, next, 30);
                    entries.set(i, e);
                    if (e) cur[i] = e;
                });
            }
            const dropped = idx.filter((i) => !entries.get(i));
            resolvedPoints = points.map((p, i) => {
                if (!tileOf(p)) return { lat: p.lat, lng: p.lng };
                const e = entries.get(i);
                return e ? { lat: e[1], lng: e[0] } : null;
            });
            points = resolvedPoints.filter(Boolean);
            if (dropped.length) {
                warnings.push(
                    `${dropped.length === 1 ? '1 tegel heeft' : `${dropped.length} tegels hebben`} geen berijdbare weg binnen de tegel en ${dropped.length === 1 ? 'is' : 'zijn'} overgeslagen.`
                );
            }
            if (points.length < (singleOk ? 1 : 2)) {
                return res.status(422).json({ error: 'Te weinig bereikbare punten over: de gekozen tegels hebben geen berijdbare weg.', warnings });
            }
        }

        // Ordered waypoints, optionally closing the loop back to start.
        const waypoints = points.map((p) => [p.lng, p.lat]);
        if (roundTrip) waypoints.push([points[0].lng, points[0].lat]);

        // Wind forecast at the start (F28.1). A failing forecast never blocks
        // planning: the route is then planned without wind, with a warning.
        const loadWind = async () => {
            if (!wantWind) return null;
            if (!weather.isEnabled()) {
                warnings.push('Meewind staat uit op deze server (WIND=off); de route is zonder wind gepland.');
                return null;
            }
            try {
                return await weather.getWindForecast(points[0].lat, points[0].lng);
            } catch (err) {
                console.warn('[wind] forecast failed:', err.message);
                warnings.push('De windverwachting is nu niet op te halen; de route is zonder wind gepland.');
                return null;
            }
        };
        const [activities, forecast] = await Promise.all([readActivitiesWithDetail(req.athleteId), loadWind()]);
        const wind = forecast ? windSummary(forecast, departMs) : null;
        if (wind?.outOfRange) warnings.push('De vertrektijd valt buiten de windverwachting; de dichtstbijzijnde verwachting is gebruikt.');
        const windOf = (coords) => (forecast ? windOnRoute(coords, forecast, { departMs, mode }) : null);
        const visited = visitedTiles(activities, Z, polyline.decode);
        // For "prefer roads you've rarely ridden": how often each tile was ridden
        // (z14 for the avgVisitFreq stat, z17 to aim and score at road scale).
        const freq = preferNewRoads ? visitFrequency(activities, Z, polyline.decode) : null;
        const freqF = preferNewRoads ? visitFrequency(activities, ZF, polyline.decode) : null;

        // Base route through the user's waypoints (returns to start if roundTrip).
        // Generous snap radius so a click near — but not exactly on — a road still
        // routes (Komoot-style) instead of failing.
        // A lone start (round trip) has no base route: the circle below is the route.
        let base = null;
        try {
            if (points.length >= 2) base = await routing.getRoute(waypoints, mode, { radiusMeters: WP_SNAP_M, vibe });
        } catch (err) {
            if (routing.isPointNotFound(err)) {
                return res.status(422).json({ error: routing.routingErrorMessage(err) });
            }
            throw err;
        }
        let route = base;
        let insertedCount = 0;
        let branch = 'base'; // which strategy produced the final route (for debug)
        const band = targetM * TARGET_BAND;

        // Aim helper: higher score = more desirable terrain. Squadrats (or no goal
        // at all) aims at unvisited z14 tiles; "ongereden wegen" aims at z17 tiles
        // you never rode and away from the ones you ride all the time.
        const aimSquadrats = squadrats || !preferNewRoads;
        const scoreAt = ([lng, lat]) => {
            let sc = 0;
            if (aimSquadrats) {
                const { x, y } = lngLatToTile(lat, lng, Z);
                if (!visited.has(tileKey(x, y))) sc += 1;
            }
            if (freqF) {
                const { x, y } = lngLatToTile(lat, lng, ZF);
                const n = freqF.get(tileKey(x, y)) || 0;
                sc += n === 0 ? 1 : -Math.min(n, 10) / 10;
            }
            return sc;
        };
        const visitedF = freqF ? new Set(freqF.keys()) : null;

        // Route a loop/path through the given control points, giving each
        // INTERMEDIATE point its travel heading (bearing to the next point) plus a
        // `through` type, so the engine can't arrive-and-reverse there — that
        // per-point heading is what keeps the line free of out-and-back spurs. If
        // the heading constraint makes a leg unroutable, retry the same points once
        // without headings rather than failing outright.
        let lastRouteErr = null; // most recent routing failure, for diagnostics
        let avoidFails = 0; // avoid-variant shapes the engine could not route at all
        const noteErr = (e) => {
            lastRouteErr = {
                message: (e && e.message) || String(e),
                code: e?.response?.data?.error_code ?? null,
                valhalla: e?.response?.data?.error ?? null,
            };
        };
        const routeVia = async (coords, extra = {}) => {
            const headings = headingsAlong(coords);
            try {
                return await routing.getRoute(coords, mode, {
                    radiusMeters: RING_SNAP_M,
                    headings,
                    headingTolerance: HEADING_TOL,
                    throughVias: true,
                    vibe,
                    ...extra,
                });
            } catch (e1) {
                // Any failure (a generated point in an awkward spot, or the engine
                // rejecting the heading hint): retry once WITHOUT headings; if that
                // also fails, skip this shape so the sweep moves on rather than
                // failing the whole request.
                noteErr(e1);
                try {
                    return await routing.getRoute(coords, mode, { radiusMeters: RING_SNAP_M, vibe, ...extra });
                } catch (e2) {
                    noteErr(e2);
                    if (extra.excludePolygons) avoidFails++;
                    return null;
                }
            }
        };

        // Every routed candidate lands here and is judged at the end on distance,
        // smoothness and the chosen goals (new squadrats, unridden length).
        const cands = []; // { route, dist, err, rev, newTiles, newShare }
        const goals = {
            targetM,
            band: TARGET_BAND,
            squadrats: !!squadrats,
            preferNewRoads: !!preferNewRoads,
            wind: !!wind,
            windFactor: wind ? windFactor(wind.bft) : 0,
        };
        const addCand = (rt) => {
            if (!rt) return null;
            const coords = rt.geometry.coordinates;
            cands.push({
                route: rt,
                dist: rt.distanceMeters,
                err: Math.abs(rt.distanceMeters - targetM),
                // Roughness = detour blobs (out-and-back needles AND rectangular
                // combs), which is what the eye reads as an "uitstulping".
                rev: detourCount(coords),
                newTiles: squadrats ? newTilesOnRoute(rt.geometry, visited).length : 0,
                newShare: visitedF ? unriddenShare(coords, visitedF, ZF, lngLatToTile) : 0,
                avoidHot: !!rt._avoidHot,
                pickup: rt._pickup || 0,
                windEffort: forecast ? windOf(coords)?.effort ?? null : null,
                reversed: !!rt._reversed,
            });
            return rt.distanceMeters;
        };
        const pickBest = () => {
            if (!cands.length) return null;
            return cands.reduce((a, b) => (candidateCost(b, goals) < candidateCost(a, goals) ? b : a));
        };

        // Monotonic 1-D search on a shape parameter `p` (loop radius, or bulge
        // size) whose routed length grows with `p`: route a few sizes spread
        // geometrically (in parallel), then bisect toward the target. All results
        // go into `cands`; the final pick happens once every sweep is done.
        const sweep = async (buildAt, pMin, pMax, calls, seeds = [], samplesN = 6) => {
            const ps = [...seeds];
            for (let i = 0; i < samplesN; i++) ps.push(pMin * Math.pow(pMax / pMin, i / (samplesN - 1)));
            const tasks = [];
            for (const p of ps) {
                if (calls.n >= MAX_ROUTING_CALLS) break;
                calls.n++;
                tasks.push(async () => ({ p, d: addCand(await buildAt(p)) }));
            }
            const samples = (await runLimited(tasks, ROUTE_CONCURRENCY)).filter((x) => x.d != null);
            let below = null;
            let above = null;
            for (const sm of samples) {
                if (sm.d <= targetM && (!below || sm.d > below.d)) below = sm;
                if (sm.d >= targetM && (!above || sm.d < above.d)) above = sm;
            }
            if (below && above) {
                let a = below.p;
                let b = above.p;
                for (let i = 0; i < 4 && calls.n < MAX_ROUTING_CALLS; i++) {
                    const mid = Math.sqrt(a * b);
                    calls.n++;
                    const d = addCand(await buildAt(mid));
                    if (d == null) break;
                    if (Math.abs(d - targetM) <= targetM * TARGET_BAND * 0.4) break; // close enough
                    if (d < targetM) a = mid;
                    else b = mid;
                }
            }
        };

        // Squadrats "aantikken": take the best loop(s), find unvisited tiles close
        // to them, and route a variant through the cheapest road point INSIDE
        // each tile (not its centre), as many as the distance slack allows. The
        // variants join the candidates; a pickup that costs a spur loses to the
        // clean loop unless it catches enough tiles to be worth it.
        const pickupTiles = async () => {
            if (!squadrats || !routing.supportsLocate() || !cands.length) return;
            const ranked = cands
                .filter((c) => c.route._coords)
                .sort((a, b) => candidateCost(a, goals) - candidateCost(b, goals));
            if (!ranked.length) return;
            // The best loop if it leaves room, plus the best loops that are a bit
            // short: those have the distance budget to pick up tiles.
            const roomy = (c) => c.dist < targetM * (1 + TARGET_BAND * 0.6) - 500;
            const bases = [];
            if (roomy(ranked[0])) bases.push(ranked[0]);
            for (const c of ranked) {
                if (bases.length >= PICKUP_BASES) break;
                if (!bases.includes(c) && c.dist >= targetM * 0.8 && c.dist <= targetM * 0.98) bases.push(c);
            }
            await Promise.all(
                bases.slice(0, PICKUP_BASES).map(async (base) => {
                    const coords = base.route.geometry.coordinates;
                    const slack = targetM * (1 + TARGET_BAND * 0.6) - base.dist;
                    if (slack <= 0) return;
                    const caught = new Set(newTilesOnRoute(base.route.geometry, visited));
                    const tiles = corridorTiles(coords, visited, caught, Z, PICKUP_MAX_M, 16);
                    if (!tiles.length) return;
                    const samplesPer = tiles.map((t) => tileSamples(t.x, t.y, Z, 60, 3));
                    let snapped;
                    try {
                        snapped = await routing.locate(samplesPer.flat(), mode, { radiusMeters: 200, vibe });
                    } catch {
                        return;
                    }
                    let off = 0;
                    const options = [];
                    tiles.forEach((t, j) => {
                        const sl = snapped.slice(off, off + samplesPer[j].length);
                        off += samplesPer[j].length;
                        const rp = coords[t.index];
                        const entry = bestEntry(sl, t.x, t.y, Z, rp, rp, 30);
                        if (!entry) return;
                        // Out and back to the entry, with a road-detour factor.
                        const extra = 2.6 * haversineMeters([rp[1], rp[0]], [entry[1], entry[0]]);
                        options.push({ pt: entry, index: t.index, extra });
                    });
                    options.sort((a, b) => a.extra - b.extra);
                    const picked = [];
                    let used = 0;
                    for (const o of options) {
                        if (used + o.extra > slack) continue;
                        if (base.route._coords.length + picked.length + 1 > MAX_COORDS) break;
                        picked.push(o);
                        used += o.extra;
                    }
                    if (!picked.length) return;
                    const controls = insertAlongRoute(base.route._coords, picked, coords);
                    calls.n++;
                    const rt = await routeVia(controls, base.route._avoidHot ? avoid : undefined);
                    if (!rt) return;
                    rt._coords = controls;
                    rt._inserted = (base.route._inserted || 0) + picked.length;
                    rt._avoidHot = base.route._avoidHot;
                    rt._pickup = picked.length;
                    addCand(rt);
                })
            );
        };

        // Meewind on a round trip (F28.3): the same loop the other way round
        // meets the wind in another order (headwind first, tailwind home), and
        // one-way streets can make it a slightly different route. Route the
        // best loops reversed as extra candidates; the cost decides.
        let reversedCands = 0;
        const addReversed = async () => {
            if (!wind || !roundTrip || !cands.length) return;
            const ranked = cands
                .filter((c) => c.route._coords && !c.route._reversed)
                .sort((a, b) => candidateCost(a, goals) - candidateCost(b, goals))
                .slice(0, REVERSE_TOP);
            await Promise.all(
                ranked.map(async (c) => {
                    const rev = [...c.route._coords].reverse();
                    calls.n++;
                    const rt = await routeVia(rev, c.route._avoidHot ? avoid : undefined);
                    if (!rt) return;
                    rt._coords = rev;
                    rt._inserted = c.route._inserted;
                    rt._avoidHot = c.route._avoidHot;
                    rt._pickup = c.route._pickup;
                    rt._reversed = true;
                    addCand(rt);
                    reversedCands++;
                })
            );
        };

        const calls = { n: 0 };
        // Distinct user anchors (a round trip where begin ≈ eind collapses to one).
        // For a round trip, points that all lie close to the start (within 3% of
        // the target, at least 500 m) are one spot: "begin en eind bij huis". Bows
        // around such a tiny leg go to opposite sides of it and draw a figure
        // eight through the start, not a loop; the circle is the real round trip.
        const nearStartM = Math.max(500, targetM * 0.03);
        const allNearStart =
            roundTrip && targetM > 0 && points.every((p) => haversineMeters([points[0].lat, points[0].lng], [p.lat, p.lng]) <= nearStartM);
        const anchors = [];
        for (const p of allNearStart ? [points[0]] : points) {
            if (!anchors.some((q) => haversineMeters([q[1], q[0]], [p.lat, p.lng]) < 100)) {
                anchors.push([p.lng, p.lat]);
            }
        }
        const start = { lat: anchors[0][1], lng: anchors[0][0] };

        // "Drukste wegen": with "ongereden wegen" on, one extra sweep routes with
        // your most-ridden z17 tiles excluded, so the engine has to leave your
        // usual roads. It only adds candidates; if it fails or is worse it loses.
        let hot = { rings: [], tiles: 0, perimeterM: 0 };
        if (targetM > 0 && freqF) {
            const lats = anchors.map((a) => a[1]);
            const lngs = anchors.map((a) => a[0]);
            const padM = Math.max(targetM / 3, 3000);
            const padLat = padM / 110540;
            const padLng = padM / (111320 * Math.cos((start.lat * Math.PI) / 180));
            hot = hotTileRects(freqF, {
                z: ZF,
                bbox: {
                    west: Math.min(...lngs) - padLng,
                    east: Math.max(...lngs) + padLng,
                    south: Math.min(...lats) - padLat,
                    north: Math.max(...lats) + padLat,
                },
                keepClear: anchors,
                perimeterBudgetM: EXCLUDE_PERIMETER_M,
                vertexBudget: EXCLUDE_VERTICES,
            });
        }
        const avoid = hot.rings.length ? { excludePolygons: hot.rings } : null;

        if (targetM > 0 && roundTrip && anchors.length === 1) {
            // === Round trip from a single spot: a CIRCLE loop. The circle is offset
            // from the start (so the start lies ON it — no radial spokes), oriented
            // toward the most desirable, routable direction. ===
            branch = 'roundtrip-circle';
            const R0 = targetM / (2 * Math.PI);

            // Orientation: score each candidate circle on ALL the terrain it would
            // ride (not one point per bearing), and penalise directions whose road
            // probes fail to snap (sea, unroutable). The two best directions that
            // differ by at least 60° are both swept; the goals decide at the end.
            let blocked = null;
            if (routing.supportsLocate()) {
                const SN = 24;
                const probeB = [];
                const probe = [];
                for (let i = 0; i < SN; i++) {
                    probeB.push((360 * i) / SN);
                    probe.push(destPoint(start, (360 * i) / SN, R0));
                }
                let snapped;
                try {
                    snapped = await routing.locate(probe, mode, { radiusMeters: RING_SNAP_M, vibe });
                } catch {
                    snapped = probe.map(() => ({}));
                }
                blocked = (o) => {
                    let n = 0;
                    let bad = 0;
                    probeB.forEach((b, i) => {
                        if (angleDiff(b, o) <= 75) {
                            n++;
                            if (!snapped[i]) bad++;
                        }
                    });
                    return n ? (3 * bad) / n : 0;
                };
            }
            const ranked = rankLoopOrientations(start, R0, scoreAt, { blocked });
            const orients = distinctOrientations(ranked, 2, 60).map((r) => r.bearing);

            const K = Math.max(6, Math.min(12, MAX_COORDS - 2, Math.round(targetM / 9000)));
            const buildFor = (orient, extra) => async (R) => {
                const c = destPoint(start, orient, R);
                const center = { lat: c[1], lng: c[0] };
                const A0 = (orient + 180) % 360; // the start's bearing as seen from the centre
                const pts = ringLoopPoints(center, R, K, ARC_DEG, A0);
                pts[0] = [start.lng, start.lat]; // pin the first point exactly on the start
                const coords = [...pts, [start.lng, start.lat]]; // close the loop
                const rt = await routeVia(coords, extra);
                if (rt) {
                    rt._coords = coords;
                    rt._inserted = K;
                    rt._avoidHot = !!extra;
                }
                return rt;
            };
            await Promise.all([
                ...orients.map((o) => sweep(buildFor(o), R0 * 0.45, R0 * 1.15, calls)),
                ...(avoid ? [sweep(buildFor(orients[0], avoid), R0 * 0.45, R0 * 1.15, calls, [], 4)] : []),
            ]);
            await pickupTiles();
            await addReversed();
            const best = pickBest();
            if (best) {
                route = best.route;
                insertedCount = K;
                if (best.err > band) {
                    warnings.push(
                        `Kon de streefafstand niet binnen 5% halen: ~${Math.round(route.distanceMeters / 1000)} km bij streef ${Math.round(targetM / 1000)} km. Er is in die richting mogelijk te weinig berijdbaar wegennet; probeer een andere streefafstand of een ander startpunt.`
                    );
                }
            }
        } else if (targetM > 0 && anchors.length >= 2 && (roundTrip || squadrats || preferNewRoads)) {
            // === Through the user's waypoints, but longer: INFLATE each leg with a
            // bulge point pushed PERPENDICULAR to that leg (to the same travel-relative
            // side on every leg), each carrying its travel heading so the leg curves
            // out and back without a spur. Because "left of travel" flips geographically
            // when a round trip's return leg reverses direction, the outbound and return
            // legs bulge to opposite sides → a real open loop, not a retrace. One-way
            // multi-leg routes just get a consistent one-sided bow. ===
            branch = roundTrip ? 'roundtrip-inflate' : 'oneway-inflate';
            const seq = roundTrip ? [...anchors, anchors[0]] : anchors;

            // Precompute each leg's start, midpoint, travel bearing and length.
            const legs = [];
            for (let i = 0; i < seq.length - 1; i++) {
                const A = seq[i];
                const B = seq[i + 1];
                legs.push({
                    A,
                    B,
                    mid: { lat: (A[1] + B[1]) / 2, lng: (A[0] + B[0]) / 2 },
                    bearing: bearingBetween(A, B),
                    lenM: haversineMeters([A[1], A[0]], [B[1], B[0]]),
                });
            }
            // The smallest bulge gives a near-tight loop through the user's waypoints;
            // every candidate is routed WITH headings (routeVia), so the route passes
            // THROUGH each waypoint in the loop direction and can't dart out-and-back
            // there — that is what kills the per-waypoint spurs. Larger bulges add
            // distance toward the target.
            // Fine low end (the bare loop is often well under target, so most of the
            // useful bulges are small). The ceiling scales with how much distance we
            // must ADD (target − bare loop), not with the target itself: too low and a
            // big gap never reaches the target; too high and a deep bulge snaps to
            // far-off roads and blows past the engine's max path length (a 154 error).
            const bMin = 400;
            const gap = Math.max(targetM - base.distanceMeters, 0);
            const bMax = Math.min(Math.max(1.3 * gap, 4000), 35000);
            // Bows go to ONE travel-relative side (−90° left or +90° right) on all
            // legs. Probe both sides of the first leg at the LARGEST bulge we'd use:
            // a side that runs into the sea at loop scale is dropped. Every routable
            // side is swept; the goals pick the winner from the routed candidates.
            const probeM = Math.min(bMax, 30000);
            const L0 = legs[0];
            const leftPt = destPoint(L0.mid, (L0.bearing - 90 + 360) % 360, probeM);
            const rightPt = destPoint(L0.mid, (L0.bearing + 90) % 360, probeM);
            let snap = [null, null];
            if (routing.supportsLocate()) {
                try {
                    snap = await routing.locate([leftPt, rightPt], mode, { radiusMeters: RING_SNAP_M, vibe });
                } catch {
                    snap = [null, null];
                }
            }
            let sides = [
                { sign: -90, ok: !routing.supportsLocate() || !!snap[0], score: scoreAt(leftPt) },
                { sign: 90, ok: !routing.supportsLocate() || !!snap[1], score: scoreAt(rightPt) },
            ].filter((sd) => sd.ok);
            if (!sides.length) sides = [{ sign: -90 }, { sign: 90 }];
            sides.sort((a, b) => (b.score || 0) - (a.score || 0));

            // Each leg becomes a smooth half-sine BOW of points on the chosen side
            // (zero offset at the ends, max in the middle), not one sharp apex — so
            // the leg curves out and back gently. The number of bow points scales with
            // the leg length (~one every 4 km, capped), so a long leg gets a
            // fine-grained bow instead of a coarse one the router jogs across; short
            // legs stay simple. Headings keep every point spur-free.
            // FEW bow points, far apart (~one per 8 km, capped), so the router has room
            // to follow natural roads between them instead of combing a dense grid.
            const bowCount = (lenM) => Math.max(2, Math.min(5, Math.round(lenM / 5000)));
            const buildFor = (sign, extra) => async (bulge) => {
                // The bare loop through the user's points (no bows). Points are marked
                // `through`, so the router can't U-turn at them, and — being far apart —
                // it follows natural roads between them without a comb of spurs. This is
                // the smoothest option and the true floor on distance.
                if (bulge < 50) {
                    const rt = await routeVia(seq, extra);
                    if (rt) {
                        rt._coords = seq;
                        rt._inserted = 0;
                        rt._avoidHot = !!extra;
                    }
                    return rt;
                }
                // Build the raw bow points per leg, then SNAP them all to the nearest
                // real road (one locate call). A point that snaps nowhere (in water /
                // unroutable terrain — the cause of Valhalla "No path" 442 errors here)
                // is dropped. This keeps every inserted point on a genuine road, like
                // the single-start ring does.
                const rawPerLeg = legs.map((leg) => {
                    const perp = (leg.bearing + sign + 360) % 360;
                    const M = bowCount(leg.lenM);
                    const arr = [];
                    for (let j = 1; j <= M; j++) {
                        const f = j / (M + 1);
                        const off = bulge * Math.sin(Math.PI * f); // 0 at ends, max mid-bow
                        const on = destPoint({ lat: leg.A[1], lng: leg.A[0] }, leg.bearing, f * leg.lenM);
                        arr.push(destPoint({ lat: on[1], lng: on[0] }, perp, off));
                    }
                    return arr;
                });
                const flat = rawPerLeg.flat();
                let snapped = flat.map(() => null);
                if (routing.supportsLocate() && flat.length) {
                    try {
                        snapped = await routing.locate(flat, mode, { radiusMeters: RING_SNAP_M, vibe });
                    } catch {
                        snapped = flat.map(() => null);
                    }
                }
                const coords = [seq[0]];
                let k = 0;
                for (let li = 0; li < legs.length; li++) {
                    for (let j = 0; j < rawPerLeg[li].length; j++) {
                        const s = snapped[k++];
                        // Fall back to the raw point only when locate is unavailable at all.
                        if (s) coords.push([s.lng, s.lat]);
                        else if (!routing.supportsLocate()) coords.push(rawPerLeg[li][j]);
                    }
                    coords.push(legs[li].B);
                }
                const rt = await routeVia(coords, extra);
                if (rt) {
                    rt._coords = coords;
                    rt._inserted = coords.length - seq.length;
                    rt._avoidHot = !!extra;
                }
                return rt;
            };
            // Seed the search with the bare loop (bulge 0) so the smoothest, tightest
            // option is always a candidate — then sweep larger bulges to reach the target.
            // The bare loop is side-independent: seed it once, in the first sweep.
            await Promise.all([
                ...sides.map((sd, i) => sweep(buildFor(sd.sign), bMin, bMax, calls, i === 0 ? [0] : [])),
                // Avoid-variant on the best side, bare loop included.
                ...(avoid ? [sweep(buildFor(sides[0].sign, avoid), bMin, bMax, calls, [0], 4)] : []),
            ]);
            await pickupTiles();
            await addReversed();
            const best = pickBest();
            if (best) {
                route = best.route;
                insertedCount = best.route._inserted ?? 0;
                if (best.err > band) {
                    const gotKm = Math.round(route.distanceMeters / 1000);
                    const tgtKm = Math.round(targetM / 1000);
                    // "Points force a longer loop" only holds when the BARE loop through
                    // the points already exceeds the target — judge that on the bare-loop
                    // distance, not on a bowed candidate that overshot for other reasons.
                    const bareKm = Math.round(base.distanceMeters / 1000);
                    warnings.push(
                        base.distanceMeters > targetM * (1 + TARGET_BAND)
                            ? `De kortste lus door je punten is al ~${bareKm} km — langer dan je streefafstand van ${tgtKm} km. Zet de tussenpunten dichter bij elkaar of verhoog de streefafstand.`
                            : `Kon in deze omgeving geen vloeiende lus van ${tgtKm} km rond je punten leggen (te veel water/te weinig wegennet om netjes te verlengen); dit is ~${gotKm} km. Probeer een andere streefafstand of iets andere punten.`
                    );
                }
            }
        }

        // A growth branch ran but couldn't build any loop that routes (e.g. every
        // generated point in that direction ran into water/unconnected roads). Fall
        // back to the base route through the points and say so, rather than erroring.
        if (!route) {
            return res.status(422).json({
                error: `Kon vanaf dit punt geen rondrit van ~${Math.round(targetM / 1000)} km bouwen die overal berijdbaar is. Probeer een iets ander startpunt of een andere streefafstand.`,
                warnings,
            });
        }
        if (targetM > 0 && branch !== 'base' && route === base) {
            warnings.push(
                `Kon in deze omgeving geen lus van ~${Math.round(targetM / 1000)} km bouwen die overal berijdbaar is (mogelijk te veel water of te weinig wegennet in de buurt). Dit is de basisroute door je punten; probeer een ander startpunt of een andere streefafstand.`
            );
        }

        const newTiles = newTilesOnRoute(route.geometry, visited);
        const chosen = cands.find((c) => c.route === route) || null;

        // Newness of the final route: the average times you've ridden the tiles it
        // crosses (lower = fresher terrain). Only when preferNewRoads was requested.
        let avgVisitFreq = null;
        if (freq) {
            const routeTiles = polylineToTiles(
                route.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
                Z
            );
            let sum = 0;
            routeTiles.forEach((k) => {
                sum += freq.get(k) || 0;
            });
            avgVisitFreq = routeTiles.size ? Math.round((sum / routeTiles.size) * 10) / 10 : 0;
        }

        // Route options (F27.6): the chosen route plus the best candidates that
        // are clearly different routes, each with its own scores. Only when the
        // planner built candidates (a distance goal); a plain A→B has one route.
        const optionRoutes = [route];
        if (chosen && cands.length > 1) {
            const ranked = [...cands].sort((a, b) => candidateCost(a, goals) - candidateCost(b, goals));
            // The chosen route always leads, whatever its rank.
            const ordered = [chosen, ...ranked.filter((c) => c !== chosen)];
            const cellCache = new Map();
            const cellsOf = (c) => {
                if (!cellCache.has(c)) cellCache.set(c, routeCells(c.route.geometry.coordinates));
                return cellCache.get(c);
            };
            // An alternative must be about as good on distance: within the band
            // (doubled) when the chosen route hits it, else no further off than
            // the chosen route plus one band.
            const maxErr = chosen.err <= band ? 2 * band : chosen.err + band;
            const picked = pickDistinctOptions(ordered, cellsOf, { accept: (c) => c.err <= maxErr });
            optionRoutes.splice(0, 1, ...picked.map((c) => c.route));
        }
        const options = await describeOptions(optionRoutes, {
            visited,
            visitedF: visitedF || (optionRoutes.length > 1 ? visitedTiles(activities, ZF, polyline.decode) : null),
            targetM,
            windOf,
        });

        res.json({
            route: { geometry: route.geometry, distanceMeters: route.distanceMeters },
            options,
            newTiles,
            stats: {
                distanceKm: Math.round((route.distanceMeters / 1000) * 10) / 10,
                newTileCount: newTiles.length,
                waypointCount: points.length,
                insertedCount,
                engine: route.engine || null,
                ...(avgVisitFreq != null ? { avgVisitFreq } : {}),
            },
            warnings,
            // Wind at the start at departure, for the summary and arrow (F28.4).
            // Open-Meteo data is CC BY 4.0: the client shows the source.
            ...(wind ? { wind: { ...wind, departAt: new Date(departMs).toISOString(), source: 'Open-Meteo' } } : {}),
            // Where tile targets ended up (null = tile skipped), so the client can
            // move its markers onto the real entry points.
            ...(resolvedPoints ? { resolvedPoints } : {}),
            // Diagnostics (opt-in via `debug:true`) so we can see, from a real run,
            // which strategy ran and how far off the target it landed — without
            // exposing anything or guessing.
            ...(req.body?.debug
                ? {
                      debug: {
                          branch,
                          roundTrip: !!roundTrip,
                          squadrats: !!squadrats,
                          preferNewRoads: !!preferNewRoads,
                          targetKm: Math.round((targetM / 1000) * 10) / 10,
                          achievedKm: Math.round((route.distanceMeters / 1000) * 10) / 10,
                          overshootPct: targetM
                              ? Math.round(((route.distanceMeters - targetM) / targetM) * 1000) / 10
                              : null,
                          baseKm: base ? Math.round((base.distanceMeters / 1000) * 10) / 10 : 0,
                          insertedCount,
                          reversals120: countSharpReversals(route.geometry.coordinates, { stepM: 120, turnDeg: 120 }),
                          reversals150: countSharpReversals(route.geometry.coordinates, { stepM: 120, turnDeg: 150 }),
                          detours: detourCount(route.geometry.coordinates),
                          lastRouteErr,
                          routingCalls: calls.n,
                          candidates: cands.length,
                          candidatesInBand: cands.filter((c) => c.err <= band).length,
                          pickupCandidates: cands.filter((c) => c.pickup > 0).length,
                          hotTilesExcluded: hot.tiles,
                          avoidVariantFailures: avoidFails,
                          reversedCandidates: reversedCands,
                          mergedNearStart: allNearStart && points.length > 1,
                          hotPerimeterM: hot.perimeterM,
                          ...(chosen
                              ? {
                                    chosenNewTiles: chosen.newTiles,
                                    chosenNewSharePct: Math.round(chosen.newShare * 100),
                                    chosenAvoidsHotRoads: chosen.avoidHot,
                                    chosenPickupTiles: chosen.pickup,
                                    chosenReversed: chosen.reversed,
                                    chosenWindEffortPct: chosen.windEffort == null ? null : Math.round(chosen.windEffort * 100),
                                }
                              : {}),
                      },
                  }
                : {}),
        });
    } catch (err) {
        const detail = err.response ? JSON.stringify(err.response.data) : err.message;
        console.error('Error in /api/plan:', detail);
        const status = routing.isPointNotFound(err) ? 422 : 502;
        res.status(status).json({ error: routing.routingErrorMessage(err), detail });
    }
});

const OPTION_ELEVATION_TIMEOUT_MS = 8000;

/** Climb/descent of a route, or null when no engine answers in time. */
async function routeClimb(coords) {
    try {
        const sampled = downsampleLine(coords);
        const { heights } = await Promise.race([
            routing.getElevation(sampled),
            new Promise((_, reject) => setTimeout(() => reject(new Error('elevation timeout')), OPTION_ELEVATION_TIMEOUT_MS)),
        ]);
        const profile = buildProfile(sampled, heights);
        return profile ? { ascentM: profile.stats.ascentM, descentM: profile.stats.descentM } : null;
    } catch {
        return null;
    }
}

/**
 * Scores per route option (F27.6), so the user can compare them on their
 * preferences: distance vs target, new squadrats, share of never-ridden road,
 * detour blobs ("uitstulpingen") and climbing. Elevation is fetched for all
 * options in parallel; a missing engine just leaves ascentM out.
 */
async function describeOptions(routes, { visited, visitedF, targetM, windOf = () => null }) {
    const climbs = routes.length > 1 ? await Promise.all(routes.map((r) => routeClimb(r.geometry.coordinates))) : [null];
    return routes.map((r, i) => {
        const coords = r.geometry.coordinates;
        const newTiles = newTilesOnRoute(r.geometry, visited);
        const w = windOf(coords);
        return {
            geometry: r.geometry,
            distanceMeters: r.distanceMeters,
            newTiles,
            direction: routeDirection(coords),
            stats: {
                distanceKm: Math.round((r.distanceMeters / 1000) * 10) / 10,
                newTileCount: newTiles.length,
                ...(targetM > 0 ? { deviationPct: Math.round(((r.distanceMeters - targetM) / targetM) * 1000) / 10 } : {}),
                ...(visitedF ? { unriddenPct: Math.round(unriddenShare(coords, visitedF, ZF, lngLatToTile) * 100) } : {}),
                detours: detourCount(coords),
                ...(climbs[i] || {}),
                // Meewind (F28.2): km head/tail/crosswind and extra effort in %.
                ...(w ? { wind: { headKm: w.headKm, tailKm: w.tailKm, crossKm: w.crossKm, effortPct: Math.round(w.effort * 100) } } : {}),
            },
        };
    });
}

/** Minimal GPX track from [lng,lat] coordinates, for visual inspection. */
function coordsToGpx(coords, name) {
    const pts = coords
        .map(([lng, lat]) => `      <trkpt lat="${lat.toFixed(6)}" lon="${lng.toFixed(6)}"></trkpt>`)
        .join('\n');
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n' +
        '<gpx version="1.1" creator="Zwerfkaart" xmlns="http://www.topografix.com/GPX/1/1">\n' +
        `  <trk>\n    <name>${name}</name>\n    <trkseg>\n${pts}\n    </trkseg>\n  </trk>\n</gpx>\n`
    );
}

/**
 * POST /api/plan/elevation
 * Body: { coordinates: [[lng, lat], ...] }  // a route geometry (planned or saved)
 * → { points: [{d, h, lat, lng}], stats: {ascentM, descentM, minM, maxM}, engine }
 *
 * Separate from POST /api/plan so planning stays fast and saved routes (which
 * only store geometry) get a profile too. The line is downsampled before the
 * engine call; each returned point lies on the route, so the client can mark
 * the hovered spot on the map.
 */
const MAX_ELEVATION_INPUT = 20000;

router.post('/elevation', async (req, res) => {
    const coords = req.body?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2 || coords.length > MAX_ELEVATION_INPUT) {
        return res.status(400).json({ error: 'Geef een route mee (minstens twee coördinaten).' });
    }
    const valid = coords.every(
        (c) => Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]) && Math.abs(c[0]) <= 180 && Math.abs(c[1]) <= 90
    );
    if (!valid) return res.status(400).json({ error: 'Ongeldige coördinaat in de route.' });
    if (!routing.isConfigured()) {
        return res.status(503).json({ error: 'Hoogteprofiel niet beschikbaar: stel VALHALLA_URL of ORS_API_KEY in.' });
    }
    try {
        const sampled = downsampleLine(coords);
        const { heights, engine } = await routing.getElevation(sampled);
        const profile = buildProfile(sampled, heights);
        if (!profile) return res.status(422).json({ error: 'Geen hoogtegegevens voor deze route.' });
        res.json({ ...profile, engine });
    } catch (err) {
        console.error('[elevation]', err.message);
        res.status(502).json({ error: 'Hoogteprofiel ophalen mislukt.' });
    }
});

/**
 * GET /api/plan/probe — a self-contained A/B test of Valhalla's `heading` lever
 * on the REAL engine, so we can verify (not guess) whether telling the router to
 * pass through each via-point in the loop's tangent direction suppresses the
 * spurs. Builds a ring of `points` via-points on a circle of radius km/(2π) and
 * routes start→ring→start twice: A = plain (today's behaviour, no heading),
 * B = each via marked `through` with a tangent `heading`. Returns the reversal
 * counts + distances side by side; add &format=gpx&variant=A|B to download either
 * shape and eyeball it.
 *
 *   /api/plan/probe?lat=52.05&lng=4.55&km=40&points=6&mode=cycling&tol=45
 */
router.get('/probe', async (req, res) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        return res.status(400).json({ error: 'Geef lat en lng op, bv. /api/plan/probe?lat=52.05&lng=4.55&km=40' });
    }
    const km = Math.min(Math.max(Number(req.query.km) || 40, 5), 200);
    const mode = req.query.mode || 'cycling';
    const n = Math.min(Math.max(parseInt(req.query.points, 10) || 6, 3), 10);
    const tol = Math.min(Math.max(Number(req.query.tol) || 45, 5), 180);
    const startBearing = Number(req.query.bearing) || 0;
    if (!routing.supportsMode(mode)) {
        return res.status(400).json({ error: `Modus '${mode}' wordt niet ondersteund.` });
    }
    if (!routing.isConfigured()) {
        return res.status(503).json({ error: 'Routeplanning is niet geconfigureerd (VALHALLA_URL/ORS_API_KEY).' });
    }

    const center = { lat, lng };
    const R = (km * 1000) / (2 * Math.PI);
    // Ring points at increasing bearing (clockwise); travelling v_i → v_{i+1} goes
    // clockwise, so the tangent direction of travel at a point is bearing + 90°.
    const ring = [];
    for (let i = 0; i < n; i++) {
        const b = (startBearing + (360 * i) / n) % 360;
        const p = destPoint(center, b, R); // [lng, lat]
        ring.push({ lng: p[0], lat: p[1], heading: (b + 90) % 360 });
    }
    const S = [center.lng, center.lat];
    const coords = [S, ...ring.map((p) => [p.lng, p.lat]), S];
    const headings = [null, ...ring.map((p) => p.heading), null];

    async function run(withHeading) {
        try {
            const opts = withHeading
                ? { radiusMeters: 1500, headings, headingTolerance: tol, throughVias: true }
                : { radiusMeters: 1500 };
            const rt = await routing.getRoute(coords, mode, opts);
            const c = rt.geometry.coordinates;
            return {
                ok: true,
                distanceKm: Math.round((rt.distanceMeters / 1000) * 10) / 10,
                reversals120: countSharpReversals(c, { stepM: 120, turnDeg: 120 }),
                reversals150: countSharpReversals(c, { stepM: 120, turnDeg: 150 }),
                vertices: c.length,
                engine: rt.engine || null,
                geometry: c,
            };
        } catch (err) {
            return {
                ok: false,
                error: routing.routingErrorMessage(err) || err.message,
                code: err?.response?.data?.error_code ?? null,
                raw: err?.response?.data ?? null, // the engine's own error body, if any
            };
        }
    }

    const A = await run(false);
    const B = await run(true);

    // Optional: reproduce the REAL planner "inflate" loop through a start + end
    // point (add &lat2=..&lng2=..), so a failing plan can be diagnosed exactly —
    // it returns the engine's raw error instead of an opaque 502.
    let loop;
    const lat2 = Number(req.query.lat2);
    const lng2 = Number(req.query.lng2);
    if (Number.isFinite(lat2) && Number.isFinite(lng2)) {
        const seq = [S, [lng2, lat2], S]; // start → end → start
        const bulge = (km * 1000) / 8;
        const M = 3;
        const lc = [seq[0]];
        for (let i = 0; i < seq.length - 1; i++) {
            const Aa = seq[i];
            const Bb = seq[i + 1];
            const brg = bearingBetween(Aa, Bb);
            const lenM = ((a, b) => {
                const la = ((a[1] + b[1]) / 2 * Math.PI) / 180;
                return Math.hypot((b[0] - a[0]) * Math.cos(la) * 111320, (b[1] - a[1]) * 110540);
            })(Aa, Bb);
            for (let j = 1; j <= M; j++) {
                const f = j / (M + 1);
                const off = bulge * Math.sin(Math.PI * f);
                const on = destPoint({ lat: Aa[1], lng: Aa[0] }, brg, f * lenM);
                lc.push(destPoint({ lat: on[1], lng: on[0] }, (brg + 90) % 360, off));
            }
            lc.push(Bb);
        }
        const lh = lc.map((p, i) => (i < lc.length - 1 ? bearingBetween(p, lc[i + 1]) : null));
        try {
            const rt = await routing.getRoute(lc, mode, { radiusMeters: 1500, headings: lh, headingTolerance: tol, throughVias: true });
            loop = {
                ok: true,
                distanceKm: Math.round((rt.distanceMeters / 1000) * 10) / 10,
                reversals120: countSharpReversals(rt.geometry.coordinates, { stepM: 120, turnDeg: 120 }),
            };
        } catch (err) {
            loop = {
                ok: false,
                error: routing.routingErrorMessage(err) || err.message,
                code: err?.response?.data?.error_code ?? null,
                raw: err?.response?.data ?? null,
            };
        }
    }

    if ((req.query.format || 'json') === 'gpx') {
        const wantB = req.query.variant === 'B';
        const v = wantB ? B : A;
        if (!v.ok || !v.geometry) {
            return res.status(422).json({ error: 'Geen route voor deze variant.', detail: v });
        }
        res.setHeader('Content-Type', 'application/gpx+xml');
        res.setHeader('Content-Disposition', `attachment; filename="probe-${wantB ? 'B-heading' : 'A-plain'}.gpx"`);
        return res.send(coordsToGpx(v.geometry, wantB ? 'probe B (heading)' : 'probe A (plain)'));
    }

    const strip = ({ geometry, ...rest }) => rest;
    res.json({
        center,
        km,
        radiusM: Math.round(R),
        points: n,
        headingToleranceDeg: tol,
        mode,
        A: strip(A),
        B: strip(B),
        ...(loop ? { loop } : {}),
        note:
            'A = zonder heading (huidige aanpak), B = met heading+through (nieuwe aanpak). '
            + 'Lager reversals120/150 bij B = de heading-hendel onderdrukt de spurs. '
            + 'Voeg &lat2=..&lng2=.. toe om de echte planner-lus (start→eind→start) te reproduceren. '
            + 'Bekijk de vormen: voeg &format=gpx&variant=A of &variant=B toe aan de URL.',
    });
});

module.exports = router;
module.exports.parseDepartAt = parseDepartAt;
