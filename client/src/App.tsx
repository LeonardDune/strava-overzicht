import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { SlidersHorizontal, BarChart3, Compass, LocateFixed } from 'lucide-react';
import type { Map as LeafletMap } from 'leaflet';
import { useActivities, useMe, useTheme, useInstallPrompt, useVisitedTiles, useGeolocation, useHome, useOnlineStatus } from './hooks';
import { logout as apiLogout, postPlan } from './api/client';
import { routeToGpx, downloadGpx } from './lib/gpx';
import { DEFAULT_LAYER_VISIBILITY, type LayerKey } from './lib/layers';
import type { LatLng, PlannerMode, Waypoint } from './types';
import AppBar from './components/AppBar';
import MapView from './components/MapView';
import Panel, { type PanelTab } from './components/Panel';
import Filters from './components/Filters';
import LayerToggles from './components/LayerToggles';
import StatsDashboard from './components/StatsDashboard';
import Planner from './components/Planner';

const TABS: PanelTab[] = [
    { key: 'filters', label: 'Filters', icon: SlidersHorizontal },
    { key: 'stats', label: 'Statistieken', icon: BarChart3 },
    { key: 'planner', label: 'Planner', icon: Compass },
];

export default function App() {
    const { theme, toggleTheme } = useTheme();
    const { canInstall, promptInstall } = useInstallPrompt();
    const queryClient = useQueryClient();
    const { data: me, isLoading: authLoading } = useMe();
    const authed = me?.authenticated ?? false;

    const { data: activities = [], isLoading, isError, isFetching, dataUpdatedAt } = useActivities(authed);
    const online = useOnlineStatus();

    const [activeType, setActiveType] = useState('All');
    const [activeYear, setActiveYear] = useState('All');
    const [visibility, setVisibility] = useState(DEFAULT_LAYER_VISIBILITY);
    const [activeTab, setActiveTab] = useState('filters');
    const [expanded, setExpanded] = useState(true); // mobile bottom-sheet: open by default

    // --- location: GPS, home, and the map instance for recentre / set-home ---
    const { location: gps, resolved: gpsResolved } = useGeolocation();
    const { home, setHome, clearHome } = useHome();
    const [mapInstance, setMapInstance] = useState<LeafletMap | null>(null);

    const autoFit = activeType !== 'All' || activeYear !== 'All';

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
    const [showSquadrats, setShowSquadrats] = useState(true);
    const { data: tiles14 } = useVisitedTiles(plannerActive, 14);
    const { data: tiles17 } = useVisitedTiles(plannerActive, 17);
    const visited14 = useMemo(() => (tiles14 ? new Set(tiles14.tiles) : null), [tiles14]);
    const visited17 = useMemo(() => (tiles17 ? new Set(tiles17.tiles) : null), [tiles17]);
    const planMutation = useMutation({ mutationFn: postPlan });

    const filtered = useMemo(() => {
        return activities.filter((a) => {
            if (activeType !== 'All' && a.type !== activeType) return false;
            if (activeYear !== 'All' && new Date(a.start_date).getFullYear().toString() !== activeYear) return false;
            return true;
        });
    }, [activities, activeType, activeYear]);

    function toggleLayer(key: LayerKey) {
        setVisibility((v) => ({ ...v, [key]: !v[key] }));
    }

    function selectTab(key: string) {
        // Tapping the active tab toggles the sheet (a reliable collapse control
        // on mobile); tapping a different tab switches to it and opens the sheet.
        if (key === activeTab) {
            setExpanded((e) => !e);
        } else {
            setActiveTab(key);
            setExpanded(true);
        }
    }

    const addPoint = (p: LatLng) => setPoints((pts) => [...pts, { id: crypto.randomUUID(), ...p }]);
    const updatePoint = (id: string, p: LatLng) =>
        setPoints((pts) => pts.map((w) => (w.id === id ? { ...w, ...p } : w)));
    const removePoint = (id: string) => setPoints((pts) => pts.filter((w) => w.id !== id));
    const clearPoints = () => setPoints([]);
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

    function handlePlan(params: { mode: PlannerMode; roundTrip: boolean; squadrats: boolean; targetKm: number }) {
        if (points.length < 2) return;
        planMutation.mutate({ points: points.map(({ lat, lng }) => ({ lat, lng })), ...params });
    }

    function handleDownloadGpx() {
        const route = planMutation.data?.route;
        if (route) downloadGpx(routeToGpx(route.geometry.coordinates));
    }

    async function handleLogout() {
        await apiLogout();
        queryClient.setQueryData(['me'], { authenticated: false });
        queryClient.removeQueries({ queryKey: ['activities'] });
        queryClient.removeQueries({ queryKey: ['stats'] });
    }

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
                    <h1>Strava Activity Map</h1>
                    <p>Bekijk je activiteiten op de kaart, met heatmap, statistieken en routeplanning.</p>
                    <a className="login-btn" href="/login">
                        Login with Strava
                    </a>
                </div>
            </div>
        );
    }

    return (
        <div className="app-shell">
            <MapView
                activities={filtered}
                theme={theme}
                visibility={visibility}
                autoFit={autoFit}
                gps={gps}
                gpsResolved={gpsResolved}
                home={home}
                onMapReady={setMapInstance}
                planner={{
                    active: plannerActive,
                    points,
                    onAddPoint: addPoint,
                    onUpdatePoint: updatePoint,
                    routeGeometry: planMutation.data?.route ? planMutation.data.route.geometry : null,
                    showSquadrats,
                    visited14,
                    visited17,
                }}
            />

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
            />

            {gps && (
                <button className="locate-btn glass" onClick={recenterOnGps} title="Naar mijn locatie" aria-label="Naar mijn locatie">
                    <LocateFixed size={20} />
                </button>
            )}

            {isLoading && <div className="toast glass">Activiteiten laden…</div>}
            {isError && <div className="toast glass error">Kon activiteiten niet laden.</div>}

            <Panel
                tabs={TABS}
                activeTab={activeTab}
                onTabChange={selectTab}
                expanded={expanded}
                onToggleExpanded={() => setExpanded((e) => !e)}
            >
                {activeTab === 'filters' && (
                    <>
                        <Filters
                            activities={activities}
                            activeType={activeType}
                            activeYear={activeYear}
                            onTypeChange={setActiveType}
                            onYearChange={setActiveYear}
                        />
                        <section className="panel-section">
                            <h3 className="panel-section-title">Lagen</h3>
                            <LayerToggles visibility={visibility} onToggle={toggleLayer} />
                        </section>
                    </>
                )}
                {activeTab === 'stats' && <StatsDashboard type={activeType} year={activeYear} />}
                {activeTab === 'planner' && (
                    <Planner
                        points={points}
                        gps={gps}
                        home={home}
                        onAddPoint={addPoint}
                        onSetHomeToCurrent={setHomeToCurrent}
                        onSetHomeToMapCenter={setHomeToMapCenter}
                        onClearHome={clearHome}
                        onMovePoint={movePoint}
                        onRemovePoint={removePoint}
                        onClearPoints={clearPoints}
                        isPlanning={planMutation.isPending}
                        result={planMutation.data ?? null}
                        error={planMutation.error ? (planMutation.error as Error).message : null}
                        showSquadrats={showSquadrats}
                        onToggleSquadrats={setShowSquadrats}
                        onPlan={handlePlan}
                        onDownloadGpx={handleDownloadGpx}
                    />
                )}
            </Panel>
        </div>
    );
}
