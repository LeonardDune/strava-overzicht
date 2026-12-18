import { useMemo, useRef, useState } from 'react';
import { colorForType, formatDistance } from '../lib/activity';
import { visibleWindow } from '../lib/virtualList';
import type { Activity } from '../types';

interface Props {
    activities: Activity[];
    highlightedId: number | null;
    onHover: (id: number | null) => void;
    onSelect: (activity: Activity) => void;
}

const ROW_HEIGHT = 56;
const OVERSCAN = 6;

type Sort = 'newest' | 'longest';

const dateFmt = new Intl.DateTimeFormat('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' });

/**
 * Activity list (F22.3), linked to the map: hovering a row lights up its route,
 * clicking zooms to it. Only the rows in view are rendered, so a history of
 * thousands of activities stays smooth.
 */
export default function ActivityList({ activities, highlightedId, onHover, onSelect }: Props) {
    const [sort, setSort] = useState<Sort>('newest');
    const [scrollTop, setScrollTop] = useState(0);
    const [viewport, setViewport] = useState(400);
    const boxRef = useRef<HTMLDivElement | null>(null);

    const sorted = useMemo(() => {
        const list = [...activities];
        if (sort === 'longest') list.sort((a, b) => (b.distance ?? 0) - (a.distance ?? 0));
        else list.sort((a, b) => b.start_date.localeCompare(a.start_date));
        return list;
    }, [activities, sort]);

    const { start, end } = visibleWindow(scrollTop, viewport, ROW_HEIGHT, sorted.length, OVERSCAN);

    function onScroll(e: React.UIEvent<HTMLDivElement>) {
        setScrollTop(e.currentTarget.scrollTop);
        if (e.currentTarget.clientHeight !== viewport) setViewport(e.currentTarget.clientHeight);
    }

    return (
        <section className="panel-section activity-list-section">
            <div className="activity-list-head">
                <span className="activity-list-count">
                    {sorted.length} {sorted.length === 1 ? 'activiteit' : 'activiteiten'}
                </span>
                <div className="chip-row">
                    {(
                        [
                            ['newest', 'Nieuwste'],
                            ['longest', 'Langste'],
                        ] as [Sort, string][]
                    ).map(([key, label]) => (
                        <button
                            key={key}
                            className={`chip${sort === key ? ' active' : ''}`}
                            onClick={() => {
                                setSort(key);
                                boxRef.current?.scrollTo({ top: 0 });
                            }}
                        >
                            {label}
                        </button>
                    ))}
                </div>
            </div>
            {sorted.length === 0 ? (
                <p className="planner-hint">Geen activiteiten met deze filters.</p>
            ) : (
                <div
                    className="activity-list"
                    ref={(el) => {
                        boxRef.current = el;
                        if (el && el.clientHeight && el.clientHeight !== viewport) setViewport(el.clientHeight);
                    }}
                    onScroll={onScroll}
                    onMouseLeave={() => onHover(null)}
                    role="list"
                >
                    <div style={{ height: sorted.length * ROW_HEIGHT, position: 'relative' }}>
                        {sorted.slice(start, end).map((a, i) => (
                            <button
                                key={a.id}
                                role="listitem"
                                className={`activity-row${a.id === highlightedId ? ' highlighted' : ''}`}
                                style={{ top: (start + i) * ROW_HEIGHT, height: ROW_HEIGHT }}
                                onMouseEnter={() => onHover(a.id)}
                                onFocus={() => onHover(a.id)}
                                onClick={() => onSelect(a)}
                                disabled={!a.polyline}
                                title={a.polyline ? 'Toon op de kaart' : 'Geen route (bijv. binnen getraind)'}
                            >
                                <span className="activity-row-dot" style={{ background: colorForType(a.type) }} />
                                <span className="activity-row-main">
                                    <span className="activity-row-name">{a.name}</span>
                                    <span className="activity-row-meta">
                                        {dateFmt.format(new Date(a.start_date))} · {a.type}
                                    </span>
                                </span>
                                <span className="activity-row-km">{formatDistance(a.distance ?? 0)}</span>
                            </button>
                        ))}
                    </div>
                </div>
            )}
        </section>
    );
}
