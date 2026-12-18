import { useMemo } from 'react';
import { Search, X } from 'lucide-react';
import Timeline from './Timeline';
import { monthlyHistogram, type ActivityFilter } from '../lib/filters';
import type { Activity } from '../types';

interface Props {
    activities: Activity[];
    filter: ActivityFilter;
    onChange: (patch: Partial<ActivityFilter>) => void;
    onPlayingChange?: (playing: boolean) => void;
}

/** Text search on the activity name (F22.2); shared by the Kaart and Lijst views. */
export function ActivitySearch({ query, onChange }: { query: string; onChange: (q: string) => void }) {
    return (
        <div className="activity-search">
            <Search size={16} aria-hidden="true" />
            <input
                type="search"
                value={query}
                placeholder="Zoek op naam…"
                aria-label="Zoek activiteiten op naam"
                onChange={(e) => onChange(e.target.value)}
            />
            {query && (
                <button className="activity-search-clear" onClick={() => onChange('')} aria-label="Zoekterm wissen">
                    <X size={14} />
                </button>
            )}
        </div>
    );
}

export default function Filters({ activities, filter, onChange, onPlayingChange }: Props) {
    const types = useMemo(
        () => ['All', ...Array.from(new Set(activities.map((a) => a.type)))],
        [activities]
    );
    // The histogram follows the type filter, not the range, so you see where to drag.
    const bars = useMemo(
        () => monthlyHistogram(filter.type === 'All' ? activities : activities.filter((a) => a.type === filter.type)),
        [activities, filter.type]
    );

    return (
        <>
            <section className="panel-section">
                <ActivitySearch query={filter.query} onChange={(query) => onChange({ query })} />
            </section>

            <section className="panel-section">
                <h3 className="panel-section-title">Type</h3>
                <div className="chip-row">
                    {types.map((type) => (
                        <button
                            key={type}
                            className={`chip${type === filter.type ? ' active' : ''}`}
                            onClick={() => onChange({ type })}
                        >
                            {type === 'All' ? 'Alles' : type}
                        </button>
                    ))}
                </div>
            </section>

            <Timeline
                bars={bars}
                from={filter.from}
                to={filter.to}
                onChange={(range) => onChange(range)}
                onPlayingChange={onPlayingChange}
            />
        </>
    );
}
