import { useEffect, useRef, useState } from 'react';
import {
    Download, Loader2, AlertTriangle, ArrowUp, ArrowDown, X, MapPin, Home, LocateFixed,
    Route, Save, Check, ChevronLeft,
} from 'lucide-react';
import type { Waypoint, PlannerMode, PlannerVibe, PlanResponse, PlanOption, LatLng, MaxSquareResponse, GeocodeResult, ElevationPoint, ElevationResponse } from '../types';
import PlaceSearch from './PlaceSearch';
import ElevationProfile from './ElevationProfile';
import { TARGET_KM_MAX, TARGET_KM_MIN, type PlannerOptions } from '../lib/plannerOptions';
import { PLANNER_SPORTS } from '../lib/sports';
import SportTiles from './SportTiles';
import Segmented from './Segmented';
import ToggleTiles from './ToggleTiles';
import InfoTip from './InfoTip';
import RouteOptions, { RouteOptionDetail, TagLegend } from './RouteOptions';
import { optionColor, optionTags } from '../lib/routeOptions';
import WindSummary from './WindSummary';
import { fromLocalInput, latestDeparture, nextFullHour, toLocalInput } from '../lib/wind';

/** What a plan asks for; `wind`/`departAt` only with the Meewind goal (EPIC 28). */
export interface PlanParams {
    mode: PlannerMode;
    roundTrip: boolean;
    squadrats: boolean;
    targetKm: number;
    preferNewRoads: boolean;
    vibe: PlannerVibe;
    wind: boolean;
    departAt?: string;
}

interface Props {
    /** Ride choices, owned by App so they survive tab switches. */
    options: PlannerOptions;
    onOptionsChange: (patch: Partial<PlannerOptions>) => void;
    points: Waypoint[];
    gps: LatLng | null;
    home: LatLng | null;
    onAddPoint: (p: LatLng) => void;
    /** Search bar (F17.1): a picked place becomes the next point. */
    onSearchSelect: (r: GeocodeResult) => void;
    getSearchBias: () => LatLng | null;
    onSetHomeToCurrent: () => void;
    onSetHomeToMapCenter: () => void;
    onClearHome: () => void;
    onMovePoint: (id: string, dir: -1 | 1) => void;
    onRemovePoint: (id: string) => void;
    onClearPoints: () => void;
    isPlanning: boolean;
    result: PlanResponse | null;
    /** Route options of the last plan (F27.6); the chosen one is `result`. */
    routeOptions: PlanOption[];
    selectedOption: number;
    onSelectOption: (i: number) => void;
    error: string | null;
    onPlan: (params: PlanParams) => void;
    onDownloadGpx: () => void;
    /** Save the planned route with one tap (F19.2). */
    onSaveRoute: () => void;
    savingRoute: boolean;
    routeSaved: boolean;
    openedRoute: { id: string; name: string; distanceKm: number; newTileCount: number } | null;
    maxSquare: MaxSquareResponse | null;
    onGrowSquare: (params: PlanParams) => void;
    showMaxSquare: boolean;
    onToggleMaxSquare: (on: boolean) => void;
    /** Elevation profile of the route on the map (planned or opened). */
    elevation: { data: ElevationResponse | undefined; isLoading: boolean; error: string | null };
    onHoverProfile: (p: ElevationPoint | null) => void;
    /** Saved choices (F24.2), shown above the sport choice. */
    presets?: React.ReactNode;
}



// "Sfeer"/vibe presets → Valhalla-costing (server-kant). Eén tegelijk actief.
const VIBES: { key: PlannerVibe; label: string }[] = [
    { key: 'standaard', label: 'Normaal' },
    { key: 'natuur', label: 'Rustig' },
    { key: 'vlak', label: 'Vlak' },
    { key: 'klimmen', label: 'Klimmen' },
    { key: 'vlot', label: 'Vlot' },
];

const VIBE_HINTS: Record<PlannerVibe, string> = {
    standaard: 'De veilige standaardkeuze per sport.',
    natuur: 'Mijdt drukke wegen; kiest rustige straten en paden.',
    vlak: 'Stuurt zo veel mogelijk om hoogteverschil heen.',
    klimmen: 'Zoekt juist de heuvels op.',
    vlot: 'Voorkeur voor doorgaande wegen. Geen garantie op weinig stoplichten.',
};

function pointLabel(i: number, total: number): string {
    if (i === 0) return 'Start';
    if (i === total - 1 && total > 1) return 'Eind';
    return `Via ${i}`;
}

export default function Planner({
    options,
    onOptionsChange,
    points,
    gps,
    home,
    onAddPoint,
    onSearchSelect,
    getSearchBias,
    onSetHomeToCurrent,
    onSetHomeToMapCenter,
    onClearHome,
    onMovePoint,
    onRemovePoint,
    onClearPoints,
    isPlanning,
    result,
    routeOptions,
    selectedOption,
    onSelectOption,
    error,
    onPlan,
    onDownloadGpx,
    onSaveRoute,
    savingRoute,
    routeSaved,
    openedRoute,
    maxSquare,
    onGrowSquare,
    showMaxSquare,
    onToggleMaxSquare,
    elevation,
    onHoverProfile,
    presets,
}: Props) {
    const profile = (
        <ElevationProfile {...elevation} onHover={onHoverProfile} color={result?.route && routeOptions.length > 1 ? optionColor(selectedOption) : undefined} />
    );
    const { mode, roundTrip, squadrats, preferNewRoads, vibe, targetKm, wind, departAt } = options;
    // A round trip always aims at a distance (it is how far the loop goes).
    const usesTarget = squadrats || preferNewRoads || roundTrip;
    // A round trip needs only a start; otherwise a begin and an end.
    const minPoints = roundTrip ? 1 : 2;

    const squareTiles = maxSquare && maxSquare.square.size > 0 ? maxSquare.needed.length : 0;
    // The goal only counts while there are tiles to grow into; otherwise a stale
    // "on" (square completed meanwhile) would leave the chip disabled and the
    // plan button stuck.
    const growSquare = options.growSquare && squareTiles > 0;
    // The main "Plan route" button drives grow-square when that goal is active
    // (it needs a start via Home/GPS/a point, not a full begin+end).
    const canPlan = (growSquare ? squareTiles > 0 : points.length >= minPoints) && !isPlanning;
    // A departure that has passed meanwhile counts as "now".
    const departIso = wind && departAt != null && departAt > Date.now() ? new Date(departAt).toISOString() : undefined;
    const planParams: PlanParams = { mode, roundTrip, squadrats, targetKm, preferNewRoads, vibe, wind, ...(departIso ? { departAt: departIso } : {}) };
    const chosenWind = result?.wind ? routeOptions[selectedOption]?.stats.wind : undefined;
    const windBlock = result?.wind ? <WindSummary wind={result.wind} route={chosenWind} /> : null;
    const hasOptions = routeOptions.length > 1;
    // Detail screen of the chosen option (F27.6); closes on a new plan.
    const [showDetail, setShowDetail] = useState(false);
    // Bring a fresh set of options into view (the form above can be long).
    const optionsRef = useRef<HTMLHeadingElement | null>(null);
    useEffect(() => {
        setShowDetail(false);
        if (routeOptions.length > 1) optionsRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }, [routeOptions]);

    const detailRef = useRef<HTMLElement | null>(null);
    useEffect(() => {
        if (showDetail) detailRef.current?.scrollIntoView({ block: 'start' });
    }, [showDetail]);

    const routeActions = (
        <>
            <div className="route-actions">
                <button className="primary-btn" onClick={onSaveRoute} disabled={savingRoute || routeSaved}>
                    {savingRoute ? <Loader2 size={15} className="spin" /> : routeSaved ? <Check size={15} /> : <Save size={15} />}
                    {routeSaved ? ' Bewaard' : ' Bewaar'}
                </button>
                <button className="secondary-btn" onClick={onDownloadGpx}>
                    <Download size={15} /> GPX
                </button>
                <InfoTip label="Uitleg GPX" align="end">
                    Naar Komoot, Strava of Garmin: tik GPX, open het bestand en kies “Kopieer naar …”. Die apps hebben geen directe
                    koppeling.
                </InfoTip>
            </div>
        </>
    );

    if (showDetail && hasOptions && result?.route && routeOptions[selectedOption]) {
        return (
            <section ref={detailRef} className="panel-section planner-feedback route-detail-screen">
                <button className="link-btn route-detail-back" onClick={() => setShowDetail(false)}>
                    <ChevronLeft size={15} /> Alle opties
                </button>
                <RouteOptionDetail
                    option={routeOptions[selectedOption]}
                    index={selectedOption}
                    tags={optionTags(routeOptions)[selectedOption]}
                    targetKm={usesTarget ? targetKm : null}
                />
                {windBlock}
                {profile}
                {routeActions}
                {result.warnings.map((w, i) => (
                    <p key={i} className="planner-warning">
                        {w}
                    </p>
                ))}
            </section>
        );
    }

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
                <PlaceSearch
                    placeholder={points.length === 0 ? 'Zoek een startpunt…' : 'Zoek een volgend punt…'}
                    getBias={getSearchBias}
                    onSelect={onSearchSelect}
                />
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
                        Zoek een plek of tik op de kaart.
                    </p>
                )}
                <ol className="wp-list">
                    {points.map((p, i) => (
                        <li key={p.id} className="wp-item">
                            <MapPin size={14} className="wp-item-icon" />
                            <span className="wp-item-label">{pointLabel(i, points.length)}</span>
                            <span className="wp-item-coord" title={p.name ? `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}` : undefined}>
                                {p.name ?? `${p.lat.toFixed(3)}, ${p.lng.toFixed(3)}`}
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
                {points.length === 1 && !roundTrip && <p className="planner-hint">Voeg nog minstens één punt toe.</p>}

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

            {presets}
            <section className="panel-section">
                <h3 className="panel-section-title">Sport</h3>
                <SportTiles
                    multi={false}
                    options={PLANNER_SPORTS}
                    selected={[mode]}
                    onChange={(next) => next[0] && onOptionsChange({ mode: next[0] as PlannerMode })}
                />
            </section>

            <section className="panel-section">
                <h3 className="panel-section-title">
                    Sfeer{' '}
                    <InfoTip label="Uitleg sfeer">
                        {VIBES.map((v) => (
                            <span key={v.key} className="info-tip-line">
                                <b>{v.label}</b>: {VIBE_HINTS[v.key]}
                            </span>
                        ))}
                    </InfoTip>
                </h3>
                <Segmented label="Sfeer" options={VIBES} value={vibe} onChange={(v) => onOptionsChange({ vibe: v })} />
            </section>

            <section className="panel-section">
                <h3 className="panel-section-title">Doel</h3>
                <ToggleTiles
                    options={[
                        { key: 'roundTrip', label: 'Rondrit' },
                        { key: 'preferNewRoads', label: 'Ongereden wegen' },
                        { key: 'squadrats', label: 'Squadrats' },
                        { key: 'wind', label: 'Meewind' },
                        {
                            key: 'growSquare',
                            label: 'Max square',
                            disabled: squareTiles === 0,
                            title: squareTiles === 0 ? 'Nog geen tegels nodig (square compleet of niet gevonden)' : undefined,
                        },
                    ]}
                    isOn={(k) => ({ roundTrip, preferNewRoads, squadrats, wind, growSquare } as Record<string, boolean>)[k]}
                    onToggle={(k) => {
                        const cur = ({ roundTrip, preferNewRoads, squadrats, wind, growSquare } as Record<string, boolean>)[k];
                        onOptionsChange({ [k]: !cur } as Partial<PlannerOptions>);
                    }}
                />
                {growSquare && maxSquare && squareTiles > 0 && (
                    <>
                        <p className="planner-hint">
                            <b>{squareTiles}</b> tegel{squareTiles === 1 ? '' : 's'} naar{' '}
                            <b>{maxSquare.nextSize}×{maxSquare.nextSize}</b>{' '}
                            <InfoTip label="Uitleg max square">
                                De route gaat langs de tegels die je square laten groeien
                                {points.length >= 2 ? ', geweven tussen je geplaatste punten' : ', vanaf Thuis, je GPS-locatie of je punt'}.
                            </InfoTip>
                        </p>
                        <button className="link-btn" onClick={() => onToggleMaxSquare(!showMaxSquare)}>
                            {showMaxSquare ? 'Verberg tegels op kaart' : 'Toon tegels op kaart'}
                        </button>
                    </>
                )}
                {wind && (
                    <div className="planner-depart">
                        <span className="planner-depart-label">
                            Vertrek{' '}
                            <InfoTip label="Uitleg meewind">
                                De planner weegt de windverwachting op je vertrektijd mee: liever tegenwind in het begin en meewind naar
                                huis. Ongereden wegen en squadrats gaan voor. Winddata: Open-Meteo.
                            </InfoTip>
                        </span>
                        <Segmented
                            label="Vertrek"
                            options={[
                                { key: 'nu', label: 'Nu' },
                                { key: 'later', label: 'Later' },
                            ]}
                            value={departAt != null ? 'later' : 'nu'}
                            onChange={(k) => onOptionsChange({ departAt: k === 'nu' ? null : departAt ?? nextFullHour() })}
                        />
                        {departAt != null && (
                            <input
                                type="datetime-local"
                                className="planner-depart-input"
                                aria-label="Vertrektijd"
                                value={toLocalInput(departAt)}
                                min={toLocalInput(Date.now())}
                                max={toLocalInput(latestDeparture())}
                                step={900}
                                onChange={(e) => {
                                    const t = fromLocalInput(e.target.value);
                                    if (t != null) onOptionsChange({ departAt: t });
                                }}
                            />
                        )}
                    </div>
                )}
                {usesTarget && (
                    <>
                        <div className="planner-distance" style={{ marginTop: 10 }}>
                            <input
                                type="range"
                                min={TARGET_KM_MIN}
                                max={TARGET_KM_MAX}
                                step={5}
                                value={targetKm}
                                onChange={(e) => onOptionsChange({ targetKm: Number(e.target.value) })}
                            />
                            <span className="planner-km">{targetKm} km</span>
                            <InfoTip label="Uitleg streefafstand" align="end">
                                Streefafstand voor de hele rit. De route komt op ±5% van deze afstand uit
                                {preferNewRoads ? ', zo veel mogelijk over wegen die je nog niet reed' : ''}
                                {squadrats ? ', en pakt onderweg nieuwe squadrats mee' : ''}.
                            </InfoTip>
                        </div>
                    </>
                )}
            </section>

            {(error || result?.route || (openedRoute && !result?.route)) && (
            <section className="panel-section planner-feedback">
                {error && (
                    <p className="planner-error">
                        <AlertTriangle size={15} /> {error}
                    </p>
                )}

                {result?.route && (
                    <div className="planner-result">
                        {hasOptions && (
                            <>
                                <h3 ref={optionsRef} className="panel-section-title route-options-title">
                                    Kies een route <TagLegend tags={optionTags(routeOptions)} />
                                </h3>
                                <RouteOptions
                                    options={routeOptions}
                                    selected={selectedOption}
                                    onSelect={onSelectOption}
                                    onDetails={(i) => {
                                        onSelectOption(i);
                                        setShowDetail(true);
                                    }}
                                />
                            </>
                        )}
                        {!hasOptions && (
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
                        )}
                        {/* With options the wind details live on the detail screen; the table has the basics. */}
                        {!hasOptions && windBlock}
                        {profile}
                        {result.stats.engine && (
                            <p className="planner-hint planner-engine">
                                Routing via {result.stats.engine === 'valhalla' ? 'Valhalla' : result.stats.engine === 'ors' ? 'OpenRouteService' : result.stats.engine}
                            </p>
                        )}
                        {routeActions}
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
                        {profile}
                        <div className="route-actions">
                            <button className="secondary-btn" onClick={onDownloadGpx}>
                                <Download size={15} /> GPX
                            </button>
                        </div>
                    </div>
                )}
            </section>
            )}

            {/* Pinned "Plan route" (F18.C): stays at the bottom edge of the sheet so
                the primary action is reachable in every stand without scrolling. */}
            <div className="planner-cta">
                <button
                    className="primary-btn"
                    disabled={!canPlan}
                    onClick={() => (growSquare ? onGrowSquare(planParams) : onPlan(planParams))}
                >
                    {isPlanning ? <Loader2 size={16} className="spin" /> : null}
                    {isPlanning ? 'Route plannen…' : growSquare ? 'Plan route (vergroot square)' : 'Plan route'}
                </button>
                {!growSquare && points.length < minPoints && (
                    <p className="planner-hint planner-cta-hint">
                        {roundTrip ? 'Kies een startpunt.' : 'Kies minstens een begin- en eindpunt.'}
                    </p>
                )}
            </div>
        </>
    );
}
