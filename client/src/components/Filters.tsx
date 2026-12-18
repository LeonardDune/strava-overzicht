import { useMemo } from 'react';
import { Search, X } from 'lucide-react';
import Timeline from './Timeline';
import { monthlyHistogram, filterActivities, selectedTypes, typeValue, type ActivityFilter } from '../lib/filters';
import { stravaSport } from '../lib/sports';
import SportTiles, { type SportTileOption } from './SportTiles';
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

/** Sport tiles with the number of activities per type in the current period and search. */
export function useSportOptions(activities: Activity[], filter: ActivityFilter): SportTileOption[] {
    return useMemo(() => {
        const inScope = filterActivities(activities, { ...filter, type: 'All' });
        const counts = new Map<string, number>();
        for (const a of activities) if (!counts.has(a.type)) counts.set(a.type, 0);
        for (const a of inScope) counts.set(a.type, (counts.get(a.type) ?? 0) + 1);
        return [...counts.entries()]
            .sort((x, y) => y[1] - x[1])
            .map(([type, count]) => ({ key: type, ...stravaSport(type), count }));
    }, [activities, filter]);
}

export function SportFilter({ activities, filter, onChange }: Pick<Props, 'activities' | 'filter' | 'onChange'>) {
    const options = useSportOptions(activities, filter);
    const selected = selectedTypes(filter.type);
    return (
        <div className="sport-filter">
            <div className="panel-section-head">
                <h3 className="panel-section-title">Sport</h3>
                {selected.length > 0 && (
                    <button className="link-btn" onClick={() => onChange({ type: 'All' })}>
                        Alle sporten
                    </button>
                )}
            </div>
            <SportTiles multi options={options} selected={selected} onChange={(next) => onChange({ type: typeValue(next) })} />
        </div>
    );
}

/** Month bars for the timeline: they follow the sport filter, not the range, so you see where to drag. */
export function useTimelineBars(activities: Activity[], type: string) {
    return useMemo(() => {
        const types = new Set(selectedTypes(type));
        return monthlyHistogram(types.size ? activities.filter((a) => types.has(a.type)) : activities);
    }, [activities, type]);
}

export default function Filters({ activities, filter, onChange, onPlayingChange }: Props) {
    const bars = useTimelineBars(activities, filter.type);

    return (
        <>
            <section className="panel-section">
                <ActivitySearch query={filter.query} onChange={(query) => onChange({ query })} />
            </section>

            <section className="panel-section">
                <SportFilter activities={activities} filter={filter} onChange={onChange} />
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
