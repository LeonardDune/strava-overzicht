import { useMemo } from 'react';
import type { Activity } from '../types';

interface Props {
    activities: Activity[];
    activeType: string;
    activeYear: string;
    onTypeChange: (type: string) => void;
    onYearChange: (year: string) => void;
}

export default function Filters({ activities, activeType, activeYear, onTypeChange, onYearChange }: Props) {
    const types = useMemo(
        () => ['All', ...Array.from(new Set(activities.map((a) => a.type)))],
        [activities]
    );
    const years = useMemo(
        () => [
            'All',
            ...Array.from(new Set(activities.map((a) => new Date(a.start_date).getFullYear())))
                .sort((a, b) => b - a)
                .map(String),
        ],
        [activities]
    );

    return (
        <>
            <section className="panel-section">
                <h3 className="panel-section-title">Type</h3>
                <div className="chip-row">
                    {types.map((type) => (
                        <button
                            key={type}
                            className={`chip${type === activeType ? ' active' : ''}`}
                            onClick={() => onTypeChange(type)}
                        >
                            {type === 'All' ? 'Alles' : type}
                        </button>
                    ))}
                </div>
            </section>

            <section className="panel-section">
                <h3 className="panel-section-title">Jaar</h3>
                <div className="chip-row">
                    {years.map((year) => (
                        <button
                            key={year}
                            className={`chip${year === activeYear ? ' active' : ''}`}
                            onClick={() => onYearChange(year)}
                        >
                            {year === 'All' ? 'Alle jaren' : year}
                        </button>
                    ))}
                </div>
            </section>
        </>
    );
}
