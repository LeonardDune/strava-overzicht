import { useState } from 'react';
import {
    Download, Loader2, AlertTriangle, ArrowUp, ArrowDown, X, MapPin, Home, LocateFixed,
    Share2, Save, Pencil, Trash2, Route, Grid3x3, ChevronDown, RotateCcw, Compass, Sparkles,
} from 'lucide-react';
import type { Waypoint, PlannerMode, PlannerVibe, PlanResponse, LatLng, SavedRoute, MaxSquareResponse } from '../types';

interface Props {
    points: Waypoint[];
    gps: LatLng | null;
    home: LatLng | null;
    onAddPoint: (p: LatLng) => void;
    onSetHomeToCurrent: () => void;
    onSetHomeToMapCenter: () => void;
    onClearHome: () => void;
    onMovePoint: (id: string, dir: -1 | 1) => void;
    onRemovePoint: (id: string) => void;
    onClearPoints: () => void;
    isPlanning: boolean;
    result: PlanResponse | null;
    error: string | null;
    showSquadrats: boolean;
    onToggleSquadrats: (on: boolean) => void;
    onPlan: (params: { mode: PlannerMode; roundTrip: boolean; squadrats: boolean; targetKm: number; preferNewRoads: boolean; vibe: PlannerVibe }) => void;
    onDownloadGpx: () => void;
    canShare: boolean;
    onShareGpx: () => void;
    onSaveRoute: () => void;
    savingRoute: boolean;
    openedRoute: { id: string; name: string; distanceKm: number; newTileCount: number } | null;
    savedRoutes: SavedRoute[];
    onOpenRoute: (r: SavedRoute) => void;
    onRenameRoute: (r: SavedRoute) => void;
    onDeleteRoute: (r: SavedRoute) => void;
    maxSquare: MaxSquareResponse | null;
    onGrowSquare: (params: { mode: PlannerMode; roundTrip: boolean; squadrats: boolean; targetKm: number; preferNewRoads: boolean; vibe: PlannerVibe }) => void;
    showMaxSquare: boolean;
    onToggleMaxSquare: (on: boolean) => void;
}

const MODE_LABELS: Record<string, string> = {
    walk: 'Wandelen', run: 'Hardlopen', hike: 'Wandeltocht', cycling: 'Fietsen', race: 'Racefiets', mtb: 'MTB',
};

const MODES: { key: PlannerMode; label: string }[] = [
    { key: 'walk', label: 'Wandelen' },
    { key: 'run', label: 'Hardlopen' },
    { key: 'hike', label: 'Wandeltocht' },
    { key: 'cycling', label: 'Fietsen' },
    { key: 'race', label: 'Racefiets' },
    { key: 'mtb', label: 'MTB' },
];

// "Sfeer"/vibe presets → Valhalla-costing (server-kant). Eén tegelijk actief.
const VIBES: { key: PlannerVibe; label: string }[] = [
    { key: 'standaard', label: 'Standaard' },
    { key: 'natuur', label: 'Natuur & rustig' },
    { key: 'vlak', label: 'Vlak' },
    { key: 'klimmen', label: 'Klimmen' },
    { key: 'vlot', label: 'Vlot' },
];

const VIBE_HINTS: Record<PlannerVibe, string> = {
    standaard: 'De veilige standaardkeuze per sport.',
    natuur: 'Mijdt drukke wegen; kiest rustige straten en paden.',
    vlak: 'Stuurt zo veel mogelijk om hoogteverschil heen.',
    klimmen: 'Zoekt juist de heuvels op.',
    vlot: 'Voorkeur voor doorgaande wegen. Let op: Valhalla kent geen stoplichten — dit benadert “weinig oponthoud”, het is geen garantie.',
};

function pointLabel(i: number, total: number): string {
    if (i === 0) return 'Start';
    if (i === total - 1 && total > 1) return 'Eind';
    return `Via ${i}`;
}

export default function Planner({
    points,
    gps,
    home,
    onAddPoint,
    onSetHomeToCurrent,
    onSetHomeToMapCenter,
    onClearHome,
    onMovePoint,
    onRemovePoint,
    onClearPoints,
    isPlanning,
    result,
    error,
    showSquadrats,
    onToggleSquadrats,
    onPlan,
    onDownloadGpx,
    canShare,
    onShareGpx,
    onSaveRoute,
    savingRoute,
    openedRoute,
    savedRoutes,
    onOpenRoute,
    onRenameRoute,
    onDeleteRoute,
    maxSquare,
    onGrowSquare,
    showMaxSquare,
    onToggleMaxSquare,
}: Props) {
    const [mode, setMode] = useState<PlannerMode>('cycling');
    const [roundTrip, setRoundTrip] = useState(false);
    const [squadrats, setSquadrats] = useState(true);
    const [preferNewRoads, setPreferNewRoads] = useState(false);
    const [vibe, setVibe] = useState<PlannerVibe>('standaard');
    const [targetKm, setTargetKm] = useState(40);
    const [growSquare, setGrowSquare] = useState(false);
    const [refineOpen, setRefineOpen] = useState(false);
    const usesTarget = squadrats || preferNewRoads;

    const squareTiles = maxSquare && maxSquare.square.size > 0 ? maxSquare.needed.length : 0;
    const canGrowSquare = growSquare && squareTiles > 0;
    // The main "Plan route" button drives grow-square when that goal is active
    // (it needs a start via Home/GPS/a point, not a full begin+end).
    const canPlan = (growSquare ? squareTiles > 0 : points.length >= 2) && !isPlanning;
    const planParams = { mode, roundTrip, squadrats, targetKm, preferNewRoads, vibe };

    return (
        <>
            <section className="panel-section">
                <div className="panel-section-head">
                    <h3 className="panel-section-title">Punten</h3>
                    {points.length > 0 && (
                        <button className="link-btn" onClick={onClearPoints}>
                            Wis alles
                        </button>
                    )}
                </div>
                {(gps || home) && (
                    <div className="quick-add">
                        {gps && (
                            <button className="chip" onClick={() => onAddPoint(gps)}>
                                <LocateFixed size={14} /> Huidige locatie
                            </button>
                        )}
                        {home && (
                            <button className="chip" onClick={() => onAddPoint(home)}>
                                <Home size={14} /> Thuis
                            </button>
                        )}
                    </div>
                )}
                {points.length === 0 && (
                    <p className="planner-hint">
                        Klik op de kaart om punten toe te voegen{gps || home ? ', of gebruik een snelknop hierboven' : ''}.
                    </p>
                )}
                <ol className="wp-list">
                    {points.map((p, i) => (
                        <li key={p.id} className="wp-item">
                            <MapPin size={14} className="wp-item-icon" />
                            <span className="wp-item-label">{pointLabel(i, points.length)}</span>
                            <span className="wp-item-coord">
                                {p.lat.toFixed(3)}, {p.lng.toFixed(3)}
                            </span>
                            <button
                                className="wp-btn"
                                disabled={i === 0}
                                onClick={() => onMovePoint(p.id, -1)}
                                aria-label="Omhoog"
                            >
                                <ArrowUp size={14} />
                            </button>
                            <button
                                className="wp-btn"
                                disabled={i === points.length - 1}
                                onClick={() => onMovePoint(p.id, 1)}
                                aria-label="Omlaag"
                            >
                                <ArrowDown size={14} />
                            </button>
                            <button className="wp-btn" onClick={() => onRemovePoint(p.id)} aria-label="Verwijder">
                                <X size={14} />
                            </button>
                        </li>
                    ))}
                </ol>
                {points.length === 1 && <p className="planner-hint">Voeg nog minstens één punt toe.</p>}

                <div className="home-config">
                    <span className="home-label">
                        <Home size={13} />{' '}
                        {home ? `Thuis: ${home.lat.toFixed(3)}, ${home.lng.toFixed(3)}` : 'Thuis: niet ingesteld'}
                    </span>
                    <div className="home-actions">
                        <button className="link-btn" onClick={onSetHomeToCurrent} disabled={!gps}>
                            Huidige locatie
                        </button>
                        <button className="link-btn" onClick={onSetHomeToMapCenter}>
                            Kaartmidden
                        </button>
                        {home && (
                            <button className="link-btn" onClick={onClearHome}>
                                Wis
                            </button>
                        )}
                    </div>
                </div>
            </section>

            <section className="panel-section">
                <h3 className="panel-section-title">Sport</h3>
                <div className="chip-row">
                    {MODES.map((m) => (
                        <button
                            key={m.key}
                            className={`chip${m.key === mode ? ' active' : ''}`}
                            aria-pressed={m.key === mode}
                            onClick={() => setMode(m.key)}
                        >
                            {m.label}
                        </button>
                    ))}
                </div>
            </section>

            <section className="panel-section">
                <h3 className="panel-section-title">Sfeer</h3>
                <div className="chip-row">
                    {VIBES.map((v) => (
                        <button
                            key={v.key}
                            className={`chip${v.key === vibe ? ' active' : ''}`}
                            aria-pressed={v.key === vibe}
                            onClick={() => setVibe(v.key)}
                        >
                            {v.label}
                        </button>
                    ))}
                </div>
                <p className="planner-hint">{VIBE_HINTS[vibe]}</p>
            </section>

            <section className="panel-section">
                <h3 className="panel-section-title">Doel</h3>
                <div className="chip-row">
                    <button
                        className={`chip chip-toggle${roundTrip ? ' active' : ''}`}
                        aria-pressed={roundTrip}
                        onClick={() => setRoundTrip((v) => !v)}
                    >
                        <RotateCcw size={14} /> Rondrit
                    </button>
                    <button
                        className={`chip chip-toggle${preferNewRoads ? ' active' : ''}`}
                        aria-pressed={preferNewRoads}
                        onClick={() => setPreferNewRoads((v) => !v)}
                    >
                        <Compass size={14} /> Ongereden wegen
                    </button>
                    <button
                        className={`chip chip-toggle${squadrats ? ' active' : ''}`}
                        aria-pressed={squadrats}
                        onClick={() => setSquadrats((v) => !v)}
                    >
                        <Sparkles size={14} /> Squadrats
                    </button>
                    <button
                        className={`chip chip-toggle${growSquare ? ' active' : ''}`}
                        aria-pressed={growSquare}
                        disabled={squareTiles === 0}
                        title={squareTiles === 0 ? 'Nog geen tegels nodig (square compleet of niet gevonden)' : undefined}
                        onClick={() => setGrowSquare((v) => !v)}
                    >
                        <Grid3x3 size={14} /> Max square
                    </button>
                </div>
                {growSquare && maxSquare && squareTiles > 0 && (
                    <p className="planner-hint">
                        Plan een route langs de <b>{squareTiles}</b> tegel{squareTiles === 1 ? '' : 's'} om je square naar{' '}
                        <b>{maxSquare.nextSize}×{maxSquare.nextSize}</b> te groeien
                        {points.length >= 2 ? ', geweven tussen je geplaatste punten' : ' vanaf Thuis/GPS/je punt'}. Tik “Plan route”.
                    </p>
                )}
                {usesTarget && (
                    <>
                        <div className="planner-distance" style={{ marginTop: 10 }}>
                            <input
                                type="range"
                                min={5}
                                max={200}
                                step={5}
                                value={targetKm}
                                onChange={(e) => setTargetKm(Number(e.target.value))}
                            />
                            <span className="planner-km">{targetKm} km</span>
                        </div>
                        <p className="planner-hint">
                            Streefafstand voor de hele rit. De route wordt tot een lus opgebouwd die op ±5% deze
                            afstand uitkomt{preferNewRoads ? ' en zo veel mogelijk over wegen loopt die je nog niet reed' : ''}
                            {squadrats ? ' en onderweg nieuwe squadrats meepakt' : ''}.
                        </p>
                    </>
                )}
            </section>

            <section className="panel-section">
                <button
                    className="disclosure-head"
                    aria-expanded={refineOpen}
                    onClick={() => setRefineOpen((v) => !v)}
                >
                    <ChevronDown size={16} className={`disclosure-chevron${refineOpen ? '' : ' closed'}`} />
                    <span className="panel-section-title disclosure-title">Verfijn</span>
                    {!refineOpen && <span className="disclosure-hint">raster · max square</span>}
                </button>

                {refineOpen && (
                    <div className="disclosure-body">
                        <label className="switch-row">
                            <input
                                type="checkbox"
                                checked={showSquadrats}
                                onChange={(e) => onToggleSquadrats(e.target.checked)}
                            />
                            <span>Toon squadrats-raster op de kaart</span>
                        </label>
                        {showSquadrats && (
                            <div className="squadrats-legend">
                                <span>
                                    <i className="sw sw-14" /> Squadrats (z14) — vanaf zoom 11
                                </span>
                                <span>
                                    <i className="sw sw-17" /> Squadratinhos (z17) — vanaf zoom 14
                                </span>
                                <span className="planner-hint">Gevuld = aangetikt · lege cellen = nog te pakken</span>
                            </div>
                        )}

                        <div className="panel-section-head" style={{ marginTop: 12 }}>
                            <h4 className="panel-section-title">Max square</h4>
                            {maxSquare && maxSquare.square.size > 0 && (
                                <button className="link-btn" onClick={() => onToggleMaxSquare(!showMaxSquare)}>
                                    {showMaxSquare ? 'Verberg op kaart' : 'Toon op kaart'}
                                </button>
                            )}
                        </div>
                        {!maxSquare || maxSquare.square.size === 0 ? (
                            <p className="planner-hint">Nog geen aaneengesloten vierkant gevonden.</p>
                        ) : (
                            <>
                                <p className="planner-hint">
                                    Grootste vierkant: <b>{maxSquare.square.size}×{maxSquare.square.size}</b>. Nog{' '}
                                    <b>{maxSquare.needed.length}</b> tegel{maxSquare.needed.length === 1 ? '' : 's'} voor{' '}
                                    <b>{maxSquare.nextSize}×{maxSquare.nextSize}</b> (amber op de kaart).
                                </p>
                                <p className="planner-hint">
                                    Zet <b>Max square</b> aan bij <b>Doel</b> (bovenaan) en tik “Plan route” om deze tegels
                                    mee te pakken{maxSquare.needed.length > 46 ? '; de route pakt de dichtstbijzijnde tot de waypoint-limiet' : ''}.
                                </p>
                            </>
                        )}
                    </div>
                )}
            </section>

            <section className="panel-section">
                <button
                    className="primary-btn"
                    disabled={!canPlan}
                    onClick={() => (canGrowSquare ? onGrowSquare(planParams) : onPlan(planParams))}
                >
                    {isPlanning ? <Loader2 size={16} className="spin" /> : null}
                    {isPlanning ? 'Route plannen…' : growSquare ? 'Plan route (vergroot square)' : 'Plan route'}
                </button>
                {!growSquare && points.length < 2 && (
                    <p className="planner-hint">Kies minstens een begin- en eindpunt.</p>
                )}

                {error && (
                    <p className="planner-error">
                        <AlertTriangle size={15} /> {error}
                    </p>
                )}

                {result?.route && (
                    <div className="planner-result">
                        <div className="planner-stats">
                            <div className="stat">
                                <b>{result.stats.distanceKm}</b>
                                <span>km</span>
                            </div>
                            <div className="stat">
                                <b>{result.stats.newTileCount}</b>
                                <span>nieuwe squadrats</span>
                            </div>
                            {result.stats.insertedCount > 0 && (
                                <div className="stat">
                                    <b>{result.stats.insertedCount}</b>
                                    <span>omwegen</span>
                                </div>
                            )}
                            {typeof result.stats.avgVisitFreq === 'number' && (
                                <div className="stat">
                                    <b>{result.stats.avgVisitFreq}×</b>
                                    <span>gem. eerder gereden</span>
                                </div>
                            )}
                        </div>
                        {result.stats.engine && (
                            <p className="planner-hint planner-engine">
                                Routing via {result.stats.engine === 'valhalla' ? 'Valhalla' : result.stats.engine === 'ors' ? 'OpenRouteService' : result.stats.engine}
                            </p>
                        )}
                        <div className="route-actions">
                            <button className="secondary-btn" onClick={onSaveRoute} disabled={savingRoute}>
                                {savingRoute ? <Loader2 size={15} className="spin" /> : <Save size={15} />} Bewaar
                            </button>
                            {canShare && (
                                <button className="secondary-btn" onClick={onShareGpx}>
                                    <Share2 size={15} /> Deel
                                </button>
                            )}
                            <button className="secondary-btn" onClick={onDownloadGpx}>
                                <Download size={15} /> GPX
                            </button>
                        </div>
                        {result.warnings.map((w, i) => (
                            <p key={i} className="planner-warning">
                                {w}
                            </p>
                        ))}
                    </div>
                )}

                {openedRoute && !result?.route && (
                    <div className="planner-result">
                        <p className="planner-hint">
                            <Route size={14} /> Geopend: <b>{openedRoute.name}</b>
                        </p>
                        <div className="planner-stats">
                            <div className="stat">
                                <b>{openedRoute.distanceKm}</b>
                                <span>km</span>
                            </div>
                            <div className="stat">
                                <b>{openedRoute.newTileCount}</b>
                                <span>nieuwe squadrats</span>
                            </div>
                        </div>
                        <div className="route-actions">
                            {canShare && (
                                <button className="secondary-btn" onClick={onShareGpx}>
                                    <Share2 size={15} /> Deel
                                </button>
                            )}
                            <button className="secondary-btn" onClick={onDownloadGpx}>
                                <Download size={15} /> GPX
                            </button>
                        </div>
                    </div>
                )}
            </section>

            <section className="panel-section">
                <h3 className="panel-section-title">Bewaard</h3>
                {savedRoutes.length === 0 ? (
                    <p className="planner-hint">Nog geen bewaarde routes. Plan er een en tik op “Bewaar”.</p>
                ) : (
                    <ul className="saved-list">
                        {savedRoutes.map((r) => (
                            <li key={r.id} className={`saved-item${openedRoute?.id === r.id ? ' open' : ''}`}>
                                <button className="saved-open" onClick={() => onOpenRoute(r)} title="Open op de kaart">
                                    <span className="saved-name">{r.name}</span>
                                    <span className="saved-meta">
                                        {r.distanceKm} km
                                        {r.mode ? ` · ${MODE_LABELS[r.mode] ?? r.mode}` : ''} · {r.newTileCount} squadrats
                                    </span>
                                </button>
                                <button className="wp-btn" onClick={() => onRenameRoute(r)} aria-label="Hernoem">
                                    <Pencil size={14} />
                                </button>
                                <button className="wp-btn" onClick={() => onDeleteRoute(r)} aria-label="Verwijder">
                                    <Trash2 size={14} />
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
            </section>
        </>
    );
}
