import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, Layers } from 'lucide-react';
import { ActivitySearch, useSportOptions } from './Filters';
import SportTiles from './SportTiles';
import { selectedTypes, typeValue, type ActivityFilter } from '../lib/filters';
import { stravaSport } from '../lib/sports';
import type { Activity } from '../types';

type Open = 'sport' | 'lagen' | null;

interface Props {
    activities: Activity[];
    filter: ActivityFilter;
    onChange: (patch: Partial<ActivityFilter>) => void;
    /** Number and kilometres of the activities on the map. */
    count: number;
    km: number;
    /** A filter is active: show "Wissen". */
    filtered: boolean;
    onClear: () => void;
    /** Content of the Lagen popover/sheet (LayerToggles). */
    layers: ReactNode;
}

function isDesktop() {
    return typeof window !== 'undefined' && window.matchMedia('(min-width: 768px) and (pointer: fine)').matches;
}

const nl = (x: number) => Math.round(x).toLocaleString('nl-NL');

/**
 * Variant B (F26.4): the Verkennen filters float on the map. Sport and Lagen
 * open as a popover on desktop and as a bottom sheet on a phone; the summary
 * chip says what the map shows.
 */
export default function MapFilterBar({ activities, filter, onChange, count, km, filtered, onClear, layers }: Props) {
    const [open, setOpen] = useState<Open>(null);
    const [desktop, setDesktop] = useState(isDesktop);
    const barRef = useRef<HTMLDivElement>(null);
    const options = useSportOptions(activities, filter);
    const selected = selectedTypes(filter.type);

    useEffect(() => {
        const mq = window.matchMedia('(min-width: 768px) and (pointer: fine)');
        const on = () => setDesktop(mq.matches);
        mq.addEventListener('change', on);
        return () => mq.removeEventListener('change', on);
    }, []);

    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(null);
        const onDown = (e: PointerEvent) => {
            if (desktop && barRef.current && !barRef.current.contains(e.target as Node)) setOpen(null);
        };
        window.addEventListener('keydown', onKey);
        window.addEventListener('pointerdown', onDown);
        return () => {
            window.removeEventListener('keydown', onKey);
            window.removeEventListener('pointerdown', onDown);
        };
    }, [open, desktop]);

    const sportLabel = selected.length === 0 ? 'Alle' : selected.length === 1 ? stravaSport(selected[0]).label : `${selected.length} gekozen`;
    const toggle = (k: Exclude<Open, null>) => setOpen((o) => (o === k ? null : k));

    const sportContent = (
        <>
            <div className="panel-section-head">
                <span className="popover-hint">Kies een of meer sporten</span>
                {selected.length > 0 && (
                    <button className="link-btn" onClick={() => onChange({ type: 'All' })}>
                        Alle sporten
                    </button>
                )}
            </div>
            <SportTiles multi options={options} selected={selected} onChange={(next) => onChange({ type: typeValue(next) })} />
        </>
    );
    const content = open === 'sport' ? sportContent : open === 'lagen' ? layers : null;

    return (
        <>
            <div className="map-filter-bar" ref={barRef}>
                <div className="map-filter-search">
                    <ActivitySearch query={filter.query} onChange={(query) => onChange({ query })} />
                </div>
                <div className="map-filter-anchor">
                    <button
                        className={`map-filter-btn${selected.length ? ' on' : ''}`}
                        aria-expanded={open === 'sport'}
                        aria-haspopup="dialog"
                        onClick={() => toggle('sport')}
                    >
                        <span>
                            Sport: <strong>{sportLabel}</strong>
                        </span>
                        <ChevronDown size={16} aria-hidden="true" />
                    </button>
                    {desktop && open === 'sport' && (
                        <div className="map-popover sport-popover" role="dialog" aria-label="Sport">
                            {sportContent}
                        </div>
                    )}
                </div>
                <div className="map-filter-anchor">
                    <button className="map-filter-btn" aria-expanded={open === 'lagen'} aria-haspopup="dialog" onClick={() => toggle('lagen')}>
                        <Layers size={16} aria-hidden="true" />
                        <span>Lagen</span>
                        <ChevronDown size={16} aria-hidden="true" />
                    </button>
                    {desktop && open === 'lagen' && (
                        <div className="map-popover" role="dialog" aria-label="Lagen">
                            {layers}
                        </div>
                    )}
                </div>
                <div className="map-filter-sum" aria-live="polite">
                    <span>
                        {nl(count)}
                        <span className="sum-long"> activiteiten</span> · {nl(km)} km
                    </span>
                    {filtered && (
                        <button className="link-btn" onClick={onClear}>
                            Wissen
                        </button>
                    )}
                </div>
            </div>

            {!desktop && content && (
                <div className="map-sheet-wrap">
                    <div className="map-sheet-backdrop" onClick={() => setOpen(null)} />
                    <div className="map-sheet" role="dialog" aria-label={open === 'lagen' ? 'Lagen' : 'Sport'}>
                        <div className="map-sheet-head">
                            <h3>{open === 'lagen' ? 'Lagen' : 'Sport'}</h3>
                            <button className="map-sheet-done" onClick={() => setOpen(null)}>
                                Klaar
                            </button>
                        </div>
                        <div className="map-sheet-body">{content}</div>
                    </div>
                </div>
            )}
        </>
    );
}
