import { useState } from 'react';
import { MapPin, Download, Loader2, AlertTriangle } from 'lucide-react';
import type { LatLng, PlannerMode, TripType, PlanResponse } from '../types';

interface Props {
    start: LatLng | null;
    isPlanning: boolean;
    result: PlanResponse | null;
    error: string | null;
    showSquadrats: boolean;
    onToggleSquadrats: (on: boolean) => void;
    onPlan: (params: { mode: PlannerMode; maxKm: number; tripType: TripType }) => void;
    onDownloadGpx: () => void;
}

const MODES: { key: PlannerMode; label: string }[] = [
    { key: 'walk', label: 'Wandelen' },
    { key: 'run', label: 'Hardlopen' },
    { key: 'hike', label: 'Wandeltocht' },
    { key: 'cycling', label: 'Fietsen' },
    { key: 'race', label: 'Racefiets' },
    { key: 'mtb', label: 'MTB' },
];

export default function Planner({
    start,
    isPlanning,
    result,
    error,
    showSquadrats,
    onToggleSquadrats,
    onPlan,
    onDownloadGpx,
}: Props) {
    const [mode, setMode] = useState<PlannerMode>('cycling');
    const [maxKm, setMaxKm] = useState(40);
    const [tripType, setTripType] = useState<TripType>('round');

    return (
        <>
            <section className="panel-section">
                <h3 className="panel-section-title">Startpunt</h3>
                {start ? (
                    <p className="planner-start">
                        <MapPin size={15} /> {start.lat.toFixed(4)}, {start.lng.toFixed(4)}
                        <span className="planner-hint"> — klik op de kaart om te wijzigen</span>
                    </p>
                ) : (
                    <p className="planner-hint">Klik op de kaart om je startpunt te kiezen.</p>
                )}
                <label className="switch-row">
                    <input type="checkbox" checked={showSquadrats} onChange={(e) => onToggleSquadrats(e.target.checked)} />
                    <span>Toon squadrats-raster</span>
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
            </section>

            <section className="panel-section">
                <h3 className="panel-section-title">Modus</h3>
                <div className="chip-row">
                    {MODES.map((m) => (
                        <button
                            key={m.key}
                            className={`chip${m.key === mode ? ' active' : ''}`}
                            onClick={() => setMode(m.key)}
                        >
                            {m.label}
                        </button>
                    ))}
                </div>
            </section>

            <section className="panel-section">
                <h3 className="panel-section-title">Afstand</h3>
                <div className="planner-distance">
                    <input
                        type="range"
                        min={5}
                        max={200}
                        step={5}
                        value={maxKm}
                        onChange={(e) => setMaxKm(Number(e.target.value))}
                    />
                    <span className="planner-km">{maxKm} km</span>
                </div>
                <div className="chip-row" style={{ marginTop: 10 }}>
                    <button
                        className={`chip${tripType === 'round' ? ' active' : ''}`}
                        onClick={() => setTripType('round')}
                    >
                        Rondrit
                    </button>
                    <button
                        className={`chip${tripType === 'one-way' ? ' active' : ''}`}
                        onClick={() => setTripType('one-way')}
                    >
                        Enkele reis
                    </button>
                </div>
            </section>

            <section className="panel-section">
                <button
                    className="primary-btn"
                    disabled={!start || isPlanning}
                    onClick={() => onPlan({ mode, maxKm, tripType })}
                >
                    {isPlanning ? <Loader2 size={16} className="spin" /> : null}
                    {isPlanning ? 'Route plannen…' : 'Plan route'}
                </button>
                {!start && <p className="planner-hint">Kies eerst een startpunt op de kaart.</p>}

                {error && (
                    <p className="planner-error">
                        <AlertTriangle size={15} /> {error}
                    </p>
                )}

                {result && (
                    <div className="planner-result">
                        {result.route ? (
                            <>
                                <div className="planner-stats">
                                    <div className="stat">
                                        <b>{result.stats.distanceKm}</b>
                                        <span>km</span>
                                    </div>
                                    <div className="stat">
                                        <b>{result.stats.newTileCount}</b>
                                        <span>nieuwe squadrats</span>
                                    </div>
                                    {result.stats.unreachableCount > 0 && (
                                        <div className="stat">
                                            <b>{result.stats.unreachableCount}</b>
                                            <span>onbereikbaar</span>
                                        </div>
                                    )}
                                </div>
                                <button className="secondary-btn" onClick={onDownloadGpx}>
                                    <Download size={15} /> Download GPX
                                </button>
                            </>
                        ) : (
                            <p className="planner-hint">Geen route gevonden binnen deze instellingen.</p>
                        )}
                        {result.warnings.map((w, i) => (
                            <p key={i} className="planner-warning">
                                {w}
                            </p>
                        ))}
                    </div>
                )}
            </section>
        </>
    );
}
