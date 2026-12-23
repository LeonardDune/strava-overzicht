import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Map as MapIcon, Compass, LocateFixed, Grid3x3 } from 'lucide-react';
import type { MapHandle } from './lib/mapHandle';
import { useSettings, useActivities, useMe, useTheme, useInstallPrompt, useVisitedTiles, useMaxSquare, useGeolocation, useHome, useOnlineStatus, usePlannerOptions, useDetailProgress, useActivityUpdates } from './hooks';
import { rideCardMessage } from './lib/afterRide';
import {
    logout as apiLogout,
    postPlan,
    fetchSavedRoutes,
    saveRoute as apiSaveRoute,
    renameSavedRoute,
    deleteSavedRoute,
    fetchElevation,
    createPreset,
    updatePreset,
    removePreset,
} from './api/client';
import { routeToGpx, downloadGpx } from './lib/gpx';
import { orderTour, weaveTiles } from './lib/tour';
import { stepSnap, cycleSnap, type Snap } from './lib/sheet';
import { DEFAULT_LAYER_VISIBILITY, type LayerKey } from './lib/layers';
import { optionsFromSavedRoute } from './lib/plannerOptions';
import { optionColor, planOptions, viewOfOption } from './lib/routeOptions';
import { presetOptionsFrom } from './lib/presets';
import { autoRouteName } from './lib/routeName';
import { MODE_VIEWS, VIEW_LABELS, modeOf, parseUrlState, buildUrlSearch, type Mode, type View } from './lib/navigation';
import Toast, { useToast } from './components/Toast';
import type { Activity, PlannerPreset, LatLng, PlanPoint, PlannerMode, PlannerVibe, Waypoint, SavedRoute, RouteGeometry, GeocodeResult, ElevationPoint } from './types';
import AppBar from './components/AppBar';
import MapView, { type MapViewProps } from './components/MapView';
// The MapLibre map is the default; it is a large bundle, so the Leaflet fallback does not load it.
const GLMapView = lazy(() => import('./components/GLMapView'));
import Panel, { type PanelTab } from './components/Panel';
import { ActivitySearch, useTimelineBars } from './components/Filters';
import MapFilterBar from './components/MapFilterBar';
import ActivityList from './components/ActivityList';
import { EMPTY_FILTER, filterActivities, isFiltered, rangeLabel, rangeYear, selectedTypes, singleType, type ActivityFilter } from './lib/filters';
import { stravaSport } from './lib/sports';
import { ConnectWithStrava, PoweredByStrava } from './components/StravaConnect';
import LayerToggles from './components/LayerToggles';
import StatsDashboard from './components/StatsDashboard';
import ExplorationBoard from './components/ExplorationBoard';
import Planner from './components/Planner';
import SavedRoutes from './components/SavedRoutes';
import FirstSync from './components/FirstSync';
import PlannerPresets from './components/PlannerPresets';

// EPIC 20: two modes instead of four tabs; each mode has two views (sub-tabs).
const MODE_TABS: PanelTab[] = [
    { key: 'verkennen', label: 'Verkennen', icon: MapIcon },
    { key: 'plannen', label: 'Plannen', icon: Compass },
];

// Read once at start-up: the view, filters and route a link points at (F20.2).
const initialUrlState = parseUrlState(typeof window !== 'undefined' ? window.location.search : '');

// True on mouse/pointer desktops, where the panel is a collapsible side panel
// rather than the three-stand bottom sheet. The 'half' stand is meaningless
// there, so on desktop the handle just toggles between peek and full.
function isDesktopPanel() {
    return typeof window !== 'undefined' && window.matchMedia('(min-width: 768px) and (pointer: fine)').matches;
}

const NO_ALTERNATIVES: { index: number; geometry: RouteGeometry; color: string }[] = [];

export default function App() {
    const { theme, toggleTheme } = useTheme();
    const { canInstall, promptInstall } = useInstallPrompt();
    const queryClient = useQueryClient();
    const { data: me, isLoading: authLoading } = useMe();
    const authed = me?.authenticated ?? false;

    const { data: activities = [], isLoading, isError, isFetching, dataUpdatedAt } = useActivities(authed);
    // Fetched after the activities, so the sync has started the track fetching first.
    const { data: detailProgress } = useDetailProgress(authed && dataUpdatedAt > 0);
    const online = useOnlineStatus();

    const [filter, setFilter] = useState<ActivityFilter>({
        type: initialUrlState.type,
        from: initialUrlState.from,
        to: initialUrlState.to,
        query: initialUrlState.query,
    });
    const updateFilter = useCallback((patch: Partial<ActivityFilter>) => setFilter((f) => ({ ...f, ...patch })), []);
    // F22.3: the list lights up a route on hover and zooms to it on click.
    const [hoveredActivity, setHoveredActivity] = useState<number | null>(null);
    const [selectedActivity, setSelectedActivity] = useState<{ id: number; seq: number } | null>(null);
    const [visibility, setVisibility] = useState(DEFAULT_LAYER_VISIBILITY);
    // F23.1: the MapLibre map (OpenFreeMap + relief) is the default; Leaflet stays as a fallback, remembered per device.
    const [newMap, setNewMapState] = useState(() => {
        try {
            return localStorage.getItem('map-engine') !== 'leaflet';
        } catch {
            return true;
        }
    });
    const setNewMap = (on: boolean) => {
        setNewMapState(on);
        try {
            localStorage.setItem('map-engine', on ? 'maplibre' : 'leaflet');
        } catch {
            /* storage blocked */
        }
    };
    const [activeTab, setActiveTab] = useState<View>(initialUrlState.view);
    const activeMode = modeOf(activeTab);
    // The view each mode last showed, so switching back returns to it.
    const lastViewByMode = useRef<Record<Mode, View>>({
        verkennen: modeOf(initialUrlState.view) === 'verkennen' ? initialUrlState.view : 'filters',
        plannen: modeOf(initialUrlState.view) === 'plannen' ? initialUrlState.view : 'planner',
    });
    useEffect(() => {
        lastViewByMode.current[modeOf(activeTab)] = activeTab;
    }, [activeTab]);
    // The bottom-sheet (phones AND touch tablets/iPad) is a three-stand sheet
    // (peek / half / full) so the map stays visible while you work; it starts at
    // 'peek' — you pull it up. Only the pointer/mouse desktop side panel starts
    // open ('full'). Same media query as the side-panel layout in styles.css.
    const [snap, setSnap] = useState<Snap>(() => (isDesktopPanel() ? 'full' : 'peek'));

    // --- location: GPS, home, and the map instance for recentre / set-home ---
    const { location: gps, resolved: gpsResolved } = useGeolocation();
    const { home, setHome, clearHome } = useHome(authed);
    const [mapInstance, setMapInstance] = useState<MapHandle | null>(null);

    // While the timeline plays, the map keeps its view instead of zooming every month.
    const [timelinePlaying, setTimelinePlaying] = useState(false);
    const autoFit = isFiltered(filter) && !timelinePlaying;

    function recenterOnGps() {
        if (mapInstance && gps) mapInstance.setView([gps.lat, gps.lng], 11);
    }
    function setHomeToCurrent() {
        if (gps) setHome(gps);
    }
    function setHomeToMapCenter() {
        if (mapInstance) {
            const c = mapInstance.getCenter();
            setHome({ lat: c.lat, lng: c.lng });
        }
    }

    // --- planner state ---
    const plannerActive = activeTab === 'planner';
    const [points, setPoints] = useState<Waypoint[]>([]);
    const { options: plannerOptions, updateOptions: updatePlannerOptions } = usePlannerOptions();
    const [showSquadrats, setShowSquadrats] = useState(true);
    // The grid shows in the planner and, since the switch sits under Verkennen > Kaart,
    // there too (it used to be drawn in the planner only, so the switch seemed to do nothing).
    const squadratsActive = plannerActive || activeTab === 'filters';
    const { data: tiles14 } = useVisitedTiles(squadratsActive && showSquadrats, 14);
    const { data: tiles17 } = useVisitedTiles(squadratsActive && showSquadrats, 17);
    const visited14 = useMemo(() => (tiles14 ? new Set(tiles14.tiles) : null), [tiles14]);
    const visited17 = useMemo(() => (tiles17 ? new Set(tiles17.tiles) : null), [tiles17]);
    const planMutation = useMutation({ mutationFn: postPlan });
    // Route options (F27.6): which option of the last plan is the route. A new
    // plan starts at the planner's own pick; `plan` is the result as if the
    // chosen option were the planned route, so save/GPX/profile follow it.
    const [optionPick, setOptionPick] = useState<{ plan: unknown; index: number }>({ plan: null, index: 0 });
    const selectedOption = optionPick.plan === planMutation.data ? optionPick.index : 0;
    const setSelectedOption = useCallback((index: number) => setOptionPick({ plan: planMutation.data, index }), [planMutation.data]);
    const routeOptions = useMemo(() => planOptions(planMutation.data), [planMutation.data]);
    const plan = useMemo(() => viewOfOption(planMutation.data, selectedOption), [planMutation.data, selectedOption]);

    // --- saved routes ---
    // A route the user re-opened from their saved list (shown until they plan
    // anew or edit the points).
    const [openedRoute, setOpenedRoute] = useState<
        { id: string; name: string; distanceKm: number; newTileCount: number; geometry: RouteGeometry } | null
    >(null);
    // The options used for the last plan, so a save records mode/target/etc.
    const [lastParams, setLastParams] = useState<
        { mode: PlannerMode; roundTrip: boolean; squadrats: boolean; targetKm: number; preferNewRoads?: boolean; vibe?: PlannerVibe } | null
    >(null);
    const savedRoutesQ = useQuery({
        queryKey: ['savedRoutes'],
        queryFn: fetchSavedRoutes,
        enabled: authed && (plannerActive || activeTab === 'saved'),
    });
    const invalidateSaved = () => queryClient.invalidateQueries({ queryKey: ['savedRoutes'] });
    const saveMutation = useMutation({ mutationFn: apiSaveRoute, onSuccess: invalidateSaved });
    const renameMutation = useMutation({
        mutationFn: ({ id, name }: { id: string; name: string }) => renameSavedRoute(id, name),
        onSuccess: invalidateSaved,
    });
    const deleteMutation = useMutation({ mutationFn: deleteSavedRoute, onSuccess: invalidateSaved });
    const { toast, show: showToast, dismiss: dismissToast } = useToast();
    // The plan result that was last saved, so the same plan is not saved twice.
    const [savedPlan, setSavedPlan] = useState<unknown>(null);
    // Route whose name is being edited inline in the Bewaard list.
    const [editingRouteId, setEditingRouteId] = useState<string | null>(null);
    // Deletes wait a few seconds so they can be undone (F19.1); hidden from the list meanwhile.
    const [pendingDeletes, setPendingDeletes] = useState<Set<string>>(() => new Set());
    const deleteTimers = useRef(new Map<string, number>());
    const visibleSavedRoutes = useMemo(
        () => (savedRoutesQ.data ?? []).filter((r) => !pendingDeletes.has(r.id)),
        [savedRoutesQ.data, pendingDeletes]
    );
    // Leaving the page commits any delete still waiting for its undo window.
    useEffect(() => {
        const timers = deleteTimers.current;
        const flush = () => {
            for (const [id, t] of timers) {
                window.clearTimeout(t);
                deleteSavedRoute(id).catch(() => {});
            }
            timers.clear();
        };
        window.addEventListener('pagehide', flush);
        return () => window.removeEventListener('pagehide', flush);
    }, []);

    // --- max square (grow your biggest solid block of squadrats) ---
    const maxSquareQ = useMaxSquare(authed && plannerActive);
    const [showMaxSquare, setShowMaxSquare] = useState(true);

    function handleGrowSquare(params: { mode: PlannerMode; roundTrip: boolean; squadrats: boolean; targetKm: number; preferNewRoads: boolean; vibe: PlannerVibe }) {
        const info = maxSquareQ.data;
        if (!info || info.needed.length === 0) return;
        const placed: PlanPoint[] = points.map((p) => ({ lat: p.lat, lng: p.lng }));
        // Each tile only needs to be touched: the server moves its centre to the
        // cheapest road point inside the tile (and skips tiles without a road).
        const tiles: PlanPoint[] = info.needed.map((t) => ({ lat: t.lat, lng: t.lng, tile: `${t.x},${t.y}` }));

        // Honour the points you placed: with two or more, they stay the route's
        // skeleton (start/vias/end in order) and the tiles are woven in between
        // (cheapest-insertion). With one or none, that point is the start and the
        // tiles are ordered after it (nearest-neighbour + 2-opt, low backtrack).
        let pts: PlanPoint[];
        if (placed.length >= 2) {
            pts = weaveTiles(placed, tiles, 48) as PlanPoint[];
        } else {
            const start: LatLng | null = placed[0] ?? home ?? gps;
            if (!start) {
                showToast({ message: 'Stel eerst een startpunt in: zet "Thuis", gebruik je GPS-locatie, of tik een punt op de kaart.', duration: 7000 });
                return;
            }
            pts = [{ lat: start.lat, lng: start.lng }, ...(orderTour(start, tiles, 46) as PlanPoint[])];
        }
        setOpenedRoute(null);
        const wps = pts.map((p) => ({ id: crypto.randomUUID(), lat: p.lat, lng: p.lng }));
        setPoints(wps);
        // Honour the planner's options (target distance, squadrats, ongereden
        // wegen, round trip) so growing the square respects the ride you asked
        // for — otherwise the needed tiles are just strung together as an
        // out-and-back that ignores the distance slider.
        setLastParams(params);
        planMutation.mutate(
            { points: pts, ...params },
            {
                onSuccess: (data) => {
                    const r = data.resolvedPoints;
                    if (!r || r.length !== wps.length) return;
                    // Move the markers onto the entry points; drop skipped tiles.
                    setPoints(wps.flatMap((w, i) => (r[i] ? [{ ...w, lat: r[i]!.lat, lng: r[i]!.lng }] : [])));
                },
            }
        );
    }

    // The route geometry currently on the map: a fresh plan takes precedence,
    // otherwise a re-opened saved route.
    const displayGeometry: RouteGeometry | null =
        plan?.route?.geometry ?? openedRoute?.geometry ?? null;
    const displayName = openedRoute?.name ?? 'Squadrats route';
    // The other options of the plan, drawn behind the chosen one and tappable (F27.6).
    const showingPlan = !!plan?.route && displayGeometry === plan.route.geometry;
    const alternatives = useMemo(
        () => routeOptions.flatMap((o, i) => (i === selectedOption ? [] : [{ index: i, geometry: o.geometry, color: optionColor(i) }])),
        [routeOptions, selectedOption]
    );

    // Elevation profile of whatever route is on the map (F17.2). Keyed on a
    // cheap fingerprint of the geometry rather than the whole coordinate array.
    const geomKey = displayGeometry
        ? (() => {
              const c = displayGeometry.coordinates;
              return [c.length, c[0], c[c.length >> 1], c[c.length - 1]];
          })()
        : null;
    const elevationQ = useQuery({
        queryKey: ['elevation', geomKey],
        queryFn: () => fetchElevation(displayGeometry as RouteGeometry),
        enabled: authed && plannerActive && !!displayGeometry,
        staleTime: Infinity,
        retry: false,
    });
    const [profileHover, setProfileHover] = useState<ElevationPoint | null>(null);
    const handleProfileHover = useCallback((p: ElevationPoint | null) => setProfileHover(p), []);

    // New route options (F27.6): on a phone, put the sheet at half height so the
    // options and their lines on the map are both in view.
    useEffect(() => {
        if (routeOptions.length > 1 && !isDesktopPanel()) setSnap('half');
    }, [routeOptions]);

    const filtered = useMemo(() => filterActivities(activities, filter), [activities, filter]);
    const filteredKm = useMemo(() => filtered.reduce((sum, a) => sum + a.distance, 0) / 1000, [filtered]);
    const timelineBars = useTimelineBars(activities, filter.type);
    const mapFilters = activeMode === 'verkennen' && activeTab === 'filters';

    function handleSelectActivity(a: Activity) {
        setSelectedActivity((prev) => ({ id: a.id, seq: (prev?.seq ?? 0) + 1 }));
        // On a phone, step the sheet down so the route is in view.
        if (!isDesktopPanel()) setSnap('peek');
    }

    // Card after the ride (F24.1b): a new ride came in via the Strava webhook.
    useActivityUpdates(authed && dataUpdatedAt > 0, (ride) =>
        showToast({
            message: rideCardMessage(ride),
            duration: 15000,
            action: {
                label: 'Bekijk',
                onClick: () => {
                    setSelectedActivity((prev) => ({ id: Number(ride.activityId), seq: (prev?.seq ?? 0) + 1 }));
                    if (!isDesktopPanel()) setSnap('peek');
                },
            },
        })
    );

    function toggleLayer(key: LayerKey) {
        setVisibility((v) => ({ ...v, [key]: !v[key] }));
    }

    // Opening the sheet to at least 'half' keeps the map visible above it; the
    // desktop side panel only knows peek/full so it goes straight to full.
    function openSheet() {
        setSnap((s) => (s === 'peek' ? (isDesktopPanel() ? 'full' : 'half') : s));
    }

    function selectMode(key: string) {
        // Tapping the active mode toggles the sheet (a reliable collapse control
        // on mobile); tapping the other mode switches to it, at the view it last
        // showed, and opens the sheet.
        const mode = key as Mode;
        if (mode === activeMode) {
            setSnap((s) => (s === 'peek' ? (isDesktopPanel() ? 'full' : 'half') : 'peek'));
        } else {
            setActiveTab(lastViewByMode.current[mode]);
            openSheet();
        }
    }

    function selectView(key: string) {
        setActiveTab(key as View);
        openSheet();
    }

    // Handle gestures: a tap cycles the stands (peek→half→full→peek) on touch, or
    // toggles peek/full on desktop; a swipe steps one stand in its direction.
    function handleSheetTap() {
        setSnap((s) => (isDesktopPanel() ? (s === 'peek' ? 'full' : 'peek') : cycleSnap(s)));
    }
    function handleSheetSwipe(dir: 1 | -1) {
        setSnap((s) => (isDesktopPanel() ? (dir === 1 ? 'full' : 'peek') : stepSnap(s, dir)));
    }

    // Editing the points means we're building a new route, so drop any re-opened
    // saved-route geometry that no longer matches the markers.
    const addPoint = (p: LatLng, name?: string) => {
        setOpenedRoute(null);
        setPoints((pts) => [...pts, { id: crypto.randomUUID(), lat: p.lat, lng: p.lng, ...(name ? { name } : {}) }]);
    };
    // A dragged point is no longer the searched place, so it loses its name.
    const updatePoint = (id: string, p: LatLng) => {
        setOpenedRoute(null);
        setPoints((pts) => pts.map((w) => (w.id === id ? { id: w.id, lat: p.lat, lng: p.lng } : w)));
    };
    // Search bar (F17.1): add the place as the next point and show it on the map.
    const addSearchResult = (r: GeocodeResult) => {
        addPoint(r, r.label);
        if (mapInstance) mapInstance.setView([r.lat, r.lng], Math.max(mapInstance.getZoom(), 14));
    };
    const searchBias = (): LatLng | null => {
        if (!mapInstance) return gps ?? home ?? null;
        const c = mapInstance.getCenter();
        return { lat: c.lat, lng: c.lng };
    };
    const removePoint = (id: string) => {
        setOpenedRoute(null);
        setPoints((pts) => pts.filter((w) => w.id !== id));
    };
    const clearPoints = () => {
        setOpenedRoute(null);
        setPoints([]);
    };
    function movePoint(id: string, dir: -1 | 1) {
        setPoints((pts) => {
            const i = pts.findIndex((w) => w.id === id);
            const j = i + dir;
            if (i < 0 || j < 0 || j >= pts.length) return pts;
            const next = [...pts];
            [next[i], next[j]] = [next[j], next[i]];
            return next;
        });
    }

    function handlePlan(params: { mode: PlannerMode; roundTrip: boolean; squadrats: boolean; targetKm: number; preferNewRoads: boolean; vibe: PlannerVibe }) {
        if (points.length < (params.roundTrip ? 1 : 2)) return;
        setOpenedRoute(null);
        setLastParams(params);
        planMutation.mutate({ points: points.map(({ lat, lng }) => ({ lat, lng })), ...params });
    }

    function handleDownloadGpx() {
        if (!displayGeometry) return;
        // Embed planner diagnostics (branch, target vs achieved, reversals, last
        // routing error) into the GPX so a planned route can be inspected afterwards.
        const d = plan;
        const desc =
            d?.route?.geometry === displayGeometry && d.debug
                ? `planner ${JSON.stringify({ ...d.debug, stats: d.stats, warnings: d.warnings })}`
                : undefined;
        downloadGpx(routeToGpx(displayGeometry.coordinates, displayName, desc));
    }

    function handleSaveRoute() {
        const route = plan?.route;
        const stats = plan?.stats;
        if (!route || !stats || !lastParams || points.length < (lastParams.roundTrip ? 1 : 2) || savedPlan === plan) return;
        // One tap (F19.2): an automatic name, renamed in the list if wanted.
        const name = autoRouteName({ mode: lastParams.mode, distanceKm: stats.distanceKm, roundTrip: lastParams.roundTrip });
        saveMutation.mutate({
            name,
            mode: lastParams.mode,
            distanceKm: stats.distanceKm,
            roundTrip: lastParams.roundTrip,
            squadrats: lastParams.squadrats,
            targetKm: lastParams.targetKm,
            preferNewRoads: lastParams.preferNewRoads,
            vibe: lastParams.vibe,
            newTileCount: stats.newTileCount,
            waypoints: points.map(({ lat, lng }) => ({ lat, lng })),
            geometry: route.geometry,
        }, {
            onSuccess: (saved) => {
                setSavedPlan(plan);
                showToast({
                    message: `Bewaard als '${saved.name}'`,
                    action: {
                        label: 'Hernoem',
                        onClick: () => {
                            setActiveTab('saved');
                            setEditingRouteId(saved.id);
                        },
                    },
                });
            },
            onError: () => showToast({ message: 'Bewaren is mislukt. Probeer het opnieuw.' }),
        });
    }

    // --- planner presets (F24.2) ---
    const settingsQ = useSettings(authed);
    const invalidateSettings = () => queryClient.invalidateQueries({ queryKey: ['settings'] });
    const createPresetMutation = useMutation({ mutationFn: createPreset, onSuccess: invalidateSettings });
    const deletePresetMutation = useMutation({ mutationFn: removePreset, onSuccess: invalidateSettings });
    const updatePresetMutation = useMutation({
        mutationFn: ({ id, patch }: { id: string; patch: Partial<Omit<PlannerPreset, 'id'>> }) => updatePreset(id, patch),
        onSuccess: invalidateSettings,
    });

    function handleApplyPreset(p: PlannerPreset) {
        updatePlannerOptions({ ...p.options, growSquare: false });
        if (p.fromHome && home) {
            planMutation.reset();
            setOpenedRoute(null);
            setPoints([{ id: crypto.randomUUID(), lat: home.lat, lng: home.lng, name: 'Thuis' }]);
        }
        showToast({
            message: p.fromHome && !home ? `'${p.name}' toegepast. Stel je thuis in om daar te starten.` : `'${p.name}' toegepast`,
        });
    }

    function handleSavePreset(name: string, fromHome: boolean) {
        createPresetMutation.mutate(
            { name, fromHome, options: presetOptionsFrom(plannerOptions) },
            {
                onSuccess: (preset) => showToast({ message: `Voorkeur '${preset.name}' bewaard` }),
                onError: (e) => showToast({ message: (e as Error).message || 'Bewaren is mislukt.' }),
            }
        );
    }

    function handleUpdatePreset(p: PlannerPreset, patch: Partial<Omit<PlannerPreset, 'id'>>) {
        updatePresetMutation.mutate(
            { id: p.id, patch },
            {
                onSuccess: (preset) =>
                    showToast({
                        message: patch.name ? `Hernoemd naar '${preset.name}'` : `'${preset.name}' bijgewerkt met je huidige keuzes`,
                        action: patch.options
                            ? {
                                  label: 'Ongedaan maken',
                                  onClick: () => updatePresetMutation.mutate({ id: p.id, patch: { options: p.options } }),
                              }
                            : undefined,
                    }),
                onError: (e) => showToast({ message: (e as Error).message || 'Bijwerken is mislukt.' }),
            }
        );
    }

    function handleDeletePreset(p: PlannerPreset) {
        deletePresetMutation.mutate(p.id, {
            onSuccess: () =>
                showToast({
                    message: `Voorkeur '${p.name}' verwijderd`,
                    action: {
                        label: 'Ongedaan maken',
                        onClick: () => createPresetMutation.mutate({ name: p.name, options: p.options, fromHome: p.fromHome }),
                    },
                }),
            onError: () => showToast({ message: 'Verwijderen is mislukt.' }),
        });
    }

    function handleOpenRoute(r: SavedRoute) {
        if (!r.geometry) return;
        planMutation.reset();
        setPoints(r.waypoints.map((p) => ({ id: crypto.randomUUID(), ...p })));
        // F13.4: put the sport, target distance and other choices back in the controls.
        updatePlannerOptions(optionsFromSavedRoute(r));
        setOpenedRoute({
            id: r.id,
            name: r.name,
            distanceKm: r.distanceKm,
            newTileCount: r.newTileCount,
            geometry: r.geometry,
        });
        if (mapInstance) {
            const latlngs = r.geometry.coordinates.map(([lng, lat]) => [lat, lng]) as [number, number][];
            if (latlngs.length) mapInstance.fitBounds(latlngs, { padding: [40, 40] });
        }
        if (!plannerActive) setActiveTab('planner');
        openSheet();
    }

    function handleRenameRoute(r: SavedRoute, name: string) {
        setEditingRouteId(null);
        renameMutation.mutate(
            { id: r.id, name },
            { onError: () => showToast({ message: 'Hernoemen is mislukt.' }) }
        );
    }

    function forgetPendingDelete(id: string) {
        deleteTimers.current.delete(id);
        setPendingDeletes((s) => {
            const next = new Set(s);
            next.delete(id);
            return next;
        });
    }

    function handleDeleteRoute(r: SavedRoute) {
        if (openedRoute?.id === r.id) setOpenedRoute(null);
        setPendingDeletes((s) => new Set(s).add(r.id));
        const timer = window.setTimeout(() => {
            deleteTimers.current.delete(r.id);
            deleteMutation.mutate(r.id, {
                onSettled: () => forgetPendingDelete(r.id),
                onError: () => showToast({ message: `Verwijderen van '${r.name}' is mislukt.` }),
            });
        }, 6000);
        deleteTimers.current.set(r.id, timer);
        showToast({
            message: `'${r.name}' verwijderd`,
            duration: 6000,
            action: {
                label: 'Ongedaan maken',
                onClick: () => {
                    window.clearTimeout(timer);
                    forgetPendingDelete(r.id);
                },
            },
        });
    }

    async function handleLogout() {
        await apiLogout();
        queryClient.setQueryData(['me'], { authenticated: false });
        queryClient.removeQueries({ queryKey: ['activities'] });
        queryClient.removeQueries({ queryKey: ['stats'] });
    }

    // --- URL state (F20.2): view, filters and opened route are in the address,
    // so a link opens the app in the same place. replaceState: switching views
    // does not fill the history.
    const openedRouteId = openedRoute?.id ?? null;
    const writeUrl = useCallback(() => {
        const search = buildUrlSearch(
            { view: activeTab, ...filter, routeId: openedRouteId },
            window.location.search
        );
        const url = `${window.location.pathname}${search}${window.location.hash}`;
        if (url !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
            window.history.replaceState(window.history.state, '', url);
        }
    }, [activeTab, filter, openedRouteId]);
    useEffect(() => {
        writeUrl();
    }, [writeUrl]);

    // Open the saved route a link points at, once the list is in.
    const pendingRouteLink = useRef(initialUrlState.routeId);
    useEffect(() => {
        const id = pendingRouteLink.current;
        if (!id || !savedRoutesQ.data) return;
        pendingRouteLink.current = null;
        const r = savedRoutesQ.data.find((x) => x.id === id);
        if (r) handleOpenRoute(r);
        else showToast({ message: 'Deze bewaarde route bestaat niet meer.' });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [savedRoutesQ.data]);

    // The back button closes the bottom sheet (F20.2): opening it on a phone
    // adds a history entry, and going back collapses it instead of leaving the app.
    const sheetEntry = useRef(false);
    useEffect(() => {
        if (isDesktopPanel()) return;
        if (snap !== 'peek' && !sheetEntry.current) {
            sheetEntry.current = true;
            window.history.pushState({ sheet: true }, '', window.location.href);
        } else if (snap === 'peek' && sheetEntry.current) {
            // Closed by hand: drop the entry so the next back leaves as expected.
            sheetEntry.current = false;
            window.history.back();
        }
    }, [snap]);
    useEffect(() => {
        function onPop() {
            if (sheetEntry.current) {
                sheetEntry.current = false;
                setSnap('peek');
            }
            // Going back restores the older URL; put the current state back.
            writeUrl();
        }
        window.addEventListener('popstate', onPop);
        return () => window.removeEventListener('popstate', onPop);
    }, [writeUrl]);

    if (authLoading) {
        return (
            <div className="splash">
                <div className="spinner" />
            </div>
        );
    }

    if (!authed) {
        return (
            <div className="login-screen">
                <div className="login-card glass">
                    <h1 className="login-brand">
                        <img src="/icon.svg" alt="" width={44} height={44} />
                        Zwerfkaart
                    </h1>
                    <p>Al je ritten en wandelingen op één kaart, en routes naar plekken waar je nog niet geweest bent.</p>
                    <ul className="login-features">
                        <li>
                            <MapIcon size={18} aria-hidden="true" />
                            <span>
                                <b>Verkennen</b> je hele historie op de kaart, met heatmap, tijdlijn en zoeken
                            </span>
                        </li>
                        <li>
                            <Grid3x3 size={18} aria-hidden="true" />
                            <span>
                                <b>Squadrats</b> welke tegels je al aantikte, je max square en een scorebord
                            </span>
                        </li>
                        <li>
                            <Compass size={18} aria-hidden="true" />
                            <span>
                                <b>Plannen</b> rondritten langs nieuwe tegels en wegen, met hoogteprofiel en GPX
                            </span>
                        </li>
                    </ul>
                    <ConnectWithStrava />
                    <p className="login-note">
                        De app vraagt alleen leesrechten op je activiteiten en bewaart ze op deze server.
                    </p>
                    <PoweredByStrava theme={theme} />
                </div>
            </div>
        );
    }

    const mapProps: MapViewProps = {
        activities: filtered,
        theme,
        visibility,
        autoFit,
        highlightId: activeTab === 'list' ? hoveredActivity : null,
        selectedActivity: activeTab === 'list' ? selectedActivity : null,
        gps,
        gpsResolved,
        home,
        onMapReady: setMapInstance,
        planner: {
            active: plannerActive,
            points,
            onAddPoint: addPoint,
            onUpdatePoint: updatePoint,
            routeGeometry: displayGeometry,
            routeColor: showingPlan ? optionColor(selectedOption) : optionColor(0),
            alternatives: showingPlan ? alternatives : NO_ALTERNATIVES,
            onSelectAlternative: setSelectedOption,
            // Refit the map on a new plan or opened route, not on picking an option.
            fitKey: planMutation.data ?? openedRoute,
            // On a phone the options sheet covers the lower half: fit above it.
            fitBottom: isDesktopPanel() || routeOptions.length < 2 ? 60 : Math.round(window.innerHeight * 0.55),
            hoverPoint: plannerActive && displayGeometry ? profileHover : null,
            showSquadrats,
            squadratsActive,
            visited14,
            visited17,
            maxSquare: maxSquareQ.data ?? null,
            showMaxSquare,
        },
    };

    return (
        <div className={`app-shell${mapFilters ? ' has-map-filters' : ''}`}>
            {newMap ? (
                <Suspense fallback={<div className="map-wrap maplibre-map" />}>
                    <GLMapView {...mapProps} />
                </Suspense>
            ) : (
                <MapView {...mapProps} />
            )}

            <AppBar
                athlete={me?.athlete}
                theme={theme}
                onToggleTheme={toggleTheme}
                onLogout={handleLogout}
                canInstall={canInstall}
                onInstall={promptInstall}
                online={online}
                syncing={isFetching}
                lastSynced={dataUpdatedAt || undefined}
                detail={detailProgress}
            />

            {gps && (
                <button className="locate-btn glass" onClick={recenterOnGps} title="Naar mijn locatie" aria-label="Naar mijn locatie">
                    <LocateFixed size={20} />
                </button>
            )}

            {isLoading && <FirstSync />}
            {isError && <div className="toast glass error">Kon activiteiten niet laden.</div>}

            {mapFilters && (
                <>
                    <MapFilterBar
                        activities={activities}
                        filter={filter}
                        onChange={updateFilter}
                        count={filtered.length}
                        km={filteredKm}
                        filtered={isFiltered(filter)}
                        onClear={() => setFilter(EMPTY_FILTER)}
                        layers={
                            <LayerToggles
                                visibility={visibility}
                                onToggle={toggleLayer}
                                showSquadrats={showSquadrats}
                                onToggleSquadrats={() => setShowSquadrats(!showSquadrats)}
                                reliefMap={newMap}
                                onReliefMap={setNewMap}
                            />
                        }
                        bars={timelineBars}
                        onPlayingChange={setTimelinePlaying}
                    />
                </>
            )}

            <Panel
                compact={mapFilters}
                tabs={MODE_TABS}
                activeTab={activeMode}
                onTabChange={selectMode}
                subTabs={MODE_VIEWS[activeMode].map((v) => ({ key: v, label: VIEW_LABELS[v] }))}
                activeSubTab={activeTab}
                onSubTabChange={selectView}
                snap={snap}
                onHandleTap={handleSheetTap}
                onSwipe={handleSheetSwipe}
            >
                {activeTab === 'list' && (
                    <>
                        <section className="panel-section">
                            <ActivitySearch query={filter.query} onChange={(query) => updateFilter({ query })} />
                            {isFiltered(filter) && (
                                <p className="planner-hint" style={{ marginTop: 6 }}>
                                    Filters: {filter.type === 'All' ? 'alle sporten' : selectedTypes(filter.type).map((t) => stravaSport(t).label).join(', ')} · {rangeLabel(filter)}
                                    {' · '}
                                    <button className="link-btn" onClick={() => setFilter(EMPTY_FILTER)}>
                                        wissen
                                    </button>
                                </p>
                            )}
                        </section>
                        <ActivityList
                            activities={filtered}
                            highlightedId={hoveredActivity ?? selectedActivity?.id ?? null}
                            onHover={setHoveredActivity}
                            onSelect={handleSelectActivity}
                        />
                    </>
                )}
                {activeTab === 'saved' && (
                    <SavedRoutes
                        savedRoutes={visibleSavedRoutes}
                        openedRouteId={openedRoute?.id ?? null}
                        onOpenRoute={handleOpenRoute}
                        editingId={editingRouteId}
                        onStartRename={(r) => setEditingRouteId(r.id)}
                        onRename={handleRenameRoute}
                        onCancelRename={() => setEditingRouteId(null)}
                        onDeleteRoute={handleDeleteRoute}
                        currentRoute={
                            plan?.route
                                ? {
                                      distanceKm: plan.stats.distanceKm,
                                      newTileCount: plan.stats.newTileCount,
                                      saved: savedPlan === plan,
                                  }
                                : null
                        }
                        savingRoute={saveMutation.isPending}
                        onSaveCurrent={handleSaveRoute}
                    />
                )}
                {activeTab === 'stats' && (
                    <>
                        <ExplorationBoard theme={theme} />
                        <StatsDashboard type={singleType(filter.type)} year={rangeYear(filter) ?? 'All'} theme={theme} />
                    </>
                )}
                {activeTab === 'planner' && (
                    <Planner
                        options={plannerOptions}
                        onOptionsChange={updatePlannerOptions}
                        points={points}
                        gps={gps}
                        home={home}
                        onAddPoint={addPoint}
                        onSearchSelect={addSearchResult}
                        getSearchBias={searchBias}
                        onSetHomeToCurrent={setHomeToCurrent}
                        onSetHomeToMapCenter={setHomeToMapCenter}
                        onClearHome={clearHome}
                        onMovePoint={movePoint}
                        onRemovePoint={removePoint}
                        onClearPoints={clearPoints}
                        isPlanning={planMutation.isPending}
                        result={plan ?? null}
                        routeOptions={routeOptions}
                        selectedOption={selectedOption}
                        onSelectOption={setSelectedOption}
                        error={planMutation.error ? (planMutation.error as Error).message : null}
                        onPlan={handlePlan}
                        onDownloadGpx={handleDownloadGpx}
                        onSaveRoute={handleSaveRoute}
                        savingRoute={saveMutation.isPending}
                        routeSaved={!!plan && savedPlan === plan}
                        openedRoute={openedRoute}
                        maxSquare={maxSquareQ.data ?? null}
                        onGrowSquare={handleGrowSquare}
                        showMaxSquare={showMaxSquare}
                        onToggleMaxSquare={setShowMaxSquare}
                        elevation={{
                            data: elevationQ.data,
                            isLoading: elevationQ.isLoading,
                            error: elevationQ.error ? (elevationQ.error as Error).message : null,
                        }}
                        onHoverProfile={handleProfileHover}
                        presets={
                            <PlannerPresets
                                presets={settingsQ.data?.presets ?? []}
                                hasHome={!!home}
                                options={plannerOptions}
                                onApply={handleApplyPreset}
                                onSave={handleSavePreset}
                                onUpdate={handleUpdatePreset}
                                onDelete={handleDeletePreset}
                                saving={createPresetMutation.isPending}
                            />
                        }
                    />
                )}
            </Panel>
            <Toast toast={toast} onDismiss={dismissToast} />
        </div>
    );
}
