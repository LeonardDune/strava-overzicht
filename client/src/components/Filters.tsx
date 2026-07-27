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
        <div className="filters">
            <div className="filter-group">
                <strong>Type:</strong>
                {types.map((type) => (
                    <button
                        key={type}
                        className={`filter-btn${type === activeType ? ' active' : ''}`}
                        onClick={() => onTypeChange(type)}
                    >
                        {type}
                    </button>
                ))}
            </div>
            <div className="filter-group">
                <strong>Year:</strong>
                {years.map((year) => (
                    <button
                        key={year}
                        className={`filter-btn${year === activeYear ? ' active' : ''}`}
                        onClick={() => onYearChange(year)}
                    >
                        {year}
                    </button>
                ))}
            </div>
        </div>
    );
}
