import { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { addMonths, monthKey, monthShort, rangeLabel, yearRange, type MonthBar } from '../lib/filters';
import Segmented from './Segmented';

interface Props {
    bars: MonthBar[];
    from: string | null;
    to: string | null;
    onChange: (range: { from: string | null; to: string | null }) => void;
    /** Tells the app when playback runs, so the map does not re-zoom every step. */
    onPlayingChange?: (playing: boolean) => void;
    /** Floating card on the map instead of a panel section. */
    bare?: boolean;
    /** Show "n activiteiten · km" under the controls (off when the filter bar shows it). */
    showSum?: boolean;
    /** Extra text right in the head (phone: what the map shows). */
    note?: React.ReactNode;
    /** Folded away: only a small status pill (play controls while playing, and the note). */
    mini?: boolean;
}

function Wrap({ className, children }: { className: string; children: React.ReactNode }) {
    return <section className={className}>{children}</section>;
}

const PLAY_STEP_MS = 180;

/**
 * Timeline (F22.1): kilometres per month as a histogram with a draggable range
 * on top, instead of one chip per year. Play grows the range month by month
 * from the start, so the map fills up the way you rode it (US-6.9).
 */
export default function Timeline({ bars, from, to, onChange, onPlayingChange, bare = false, showSum = true, note, mini = false }: Props) {
    const months = useMemo(() => bars.map((b) => b.month), [bars]);
    const last = months.length - 1;
    const indexOf = (key: string | null, fallback: number) => {
        if (!key) return fallback;
        const i = months.indexOf(key);
        if (i >= 0) return i;
        return key < months[0] ? 0 : last;
    };
    const lo = indexOf(from, 0);
    const hi = indexOf(to, last);
    const maxKm = useMemo(() => Math.max(1, ...bars.map((b) => b.km)), [bars]);

    const [playing, setPlaying] = useState(false);
    const playRef = useRef<{ lo: number; hi: number }>({ lo, hi });
    playRef.current = { lo, hi };

    useEffect(() => {
        onPlayingChange?.(playing);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [playing]);
    useEffect(() => () => onPlayingChange?.(false), [onPlayingChange]);

    useEffect(() => {
        if (!playing) return;
        const id = window.setInterval(() => {
            const { lo: l, hi: h } = playRef.current;
            if (h >= last) {
                setPlaying(false);
                return;
            }
            emit(l, h + 1);
        }, PLAY_STEP_MS);
        return () => window.clearInterval(id);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [playing, last]);

    if (!bars.length) return null;

    function emit(l: number, h: number) {
        const a = Math.max(0, Math.min(l, h));
        const b = Math.min(last, Math.max(l, h));
        onChange({
            from: a === 0 ? null : months[a],
            to: b === last ? null : months[b],
        });
    }

    function togglePlay() {
        if (playing) {
            setPlaying(false);
            return;
        }
        // Start from the beginning of the chosen range with only its first month.
        emit(lo, lo);
        setPlaying(true);
    }

    const now = monthKey(new Date());
    const thisYear = now.slice(0, 4);
    const lastYear = String(Number(thisYear) - 1);
    const presets: { label: string; range: { from: string | null; to: string | null } }[] = [
        { label: 'Alles', range: { from: null, to: null } },
        { label: 'Dit jaar', range: yearRange(thisYear) },
        { label: 'Vorig jaar', range: yearRange(lastYear) },
        { label: '12 mnd', range: { from: addMonths(now, -11), to: null } },
    ];
    const label = rangeLabel({ from, to });

    if (mini) {
        if (!playing && !note) return null;
        return (
            <div className="timeline-mini" aria-live="polite">
                {playing && (
                    <>
                        <button type="button" className="icon-tile" onClick={togglePlay} aria-label="Afspelen stoppen" aria-pressed>
                            <Pause size={14} fill="currentColor" />
                        </button>
                        <span className="timeline-mini-label">{label}</span>
                    </>
                )}
                {note && <span className="timeline-mini-note">{note}</span>}
            </div>
        );
    }
    // Compare month keys, not slider positions: a range outside the data
    // (e.g. last year when you only rode this year) selects nothing.
    const inRange = (m: string) => (!from || m >= from) && (!to || m <= to);
    const selected = bars.filter((b) => inRange(b.month));
    const selectedKm = selected.reduce((s, b) => s + b.km, 0);
    const selectedCount = selected.reduce((s, b) => s + b.count, 0);

    return (
        <Wrap className={bare ? 'timeline-card' : 'panel-section'}>
            <div className="timeline-head">
                <h3 className="panel-section-title">
                    Periode{note && <span className="timeline-label"> · {label}</span>}
                </h3>
                {note && <span className="timeline-note">{note}</span>}
                <span className={`timeline-label${note ? ' side' : ''}`}>{label}</span>
            </div>
            <div className="timeline">
                <svg
                    className="timeline-bars"
                    viewBox={`0 0 ${bars.length} 100`}
                    preserveAspectRatio="none"
                    aria-hidden="true"
                >
                    {bars.map((b, i) => {
                        const h = b.km > 0 ? Math.max(4, (b.km / maxKm) * 100) : 0;
                        return (
                            <rect
                                key={b.month}
                                x={i + 0.1}
                                width={0.8}
                                y={100 - h}
                                height={h}
                                className={inRange(b.month) ? 'in' : 'out'}
                            />
                        );
                    })}
                </svg>
                <div className="timeline-range">
                    <input
                        type="range"
                        min={0}
                        max={last}
                        value={lo}
                        aria-label="Begin van de periode"
                        aria-valuetext={monthShort(months[lo])}
                        onChange={(e) => {
                            setPlaying(false);
                            emit(Math.min(Number(e.target.value), hi), hi);
                        }}
                    />
                    <input
                        type="range"
                        min={0}
                        max={last}
                        value={hi}
                        aria-label="Eind van de periode"
                        aria-valuetext={monthShort(months[hi])}
                        onChange={(e) => {
                            setPlaying(false);
                            emit(lo, Math.max(Number(e.target.value), lo));
                        }}
                    />
                </div>
                <div className="timeline-ends">
                    <span>{monthShort(months[0])}</span>
                    <span>{monthShort(months[last])}</span>
                </div>
            </div>
            <div className="timeline-controls">
                <button
                    type="button"
                    className="icon-tile"
                    onClick={togglePlay}
                    aria-label={playing ? 'Afspelen stoppen' : 'Periode afspelen'}
                    aria-pressed={playing}
                    title="Laat de kaart maand voor maand vollopen"
                >
                    {playing ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
                </button>
                <Segmented
                    label="Periode"
                    options={presets.map((p) => ({ key: p.label, label: p.label }))}
                    value={presets.find((p) => rangeLabel(p.range) === label || (p.range.from === from && p.range.to === to))?.label ?? null}
                    onChange={(k) => {
                        const p = presets.find((x) => x.label === k);
                        if (!p) return;
                        setPlaying(false);
                        onChange(p.range);
                    }}
                />
            </div>
            {showSum && (
                <p className="timeline-sum">
                    {selectedCount.toLocaleString('nl-NL')} {selectedCount === 1 ? 'activiteit' : 'activiteiten'} ·{' '}
                    {Math.round(selectedKm).toLocaleString('nl-NL')} km
                </p>
            )}
        </Wrap>
    );
}
