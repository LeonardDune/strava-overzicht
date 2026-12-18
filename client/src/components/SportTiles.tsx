import { Check, type LucideIcon } from 'lucide-react';

export interface SportTileOption {
    key: string;
    label: string;
    icon: LucideIcon;
    /** Shown under the name (Verkennen: number of activities). */
    count?: number;
}

interface Props {
    options: SportTileOption[];
    selected: string[];
    /** true: pick any number (Verkennen); false: exactly one (planner). */
    multi: boolean;
    onChange: (next: string[]) => void;
    label?: string;
}

/** The one sport picker of the app: same tiles in Verkennen and the planner. */
export default function SportTiles({ options, selected, multi, onChange, label = 'Sport' }: Props) {
    return (
        <div className="sport-tiles" role={multi ? 'group' : 'radiogroup'} aria-label={label}>
            {options.map(({ key, label: name, icon: Icon, count }) => {
                const on = selected.includes(key);
                const pick = () => onChange(multi ? (on ? selected.filter((k) => k !== key) : [...selected, key]) : [key]);
                return (
                    <button
                        key={key}
                        type="button"
                        role={multi ? 'checkbox' : 'radio'}
                        aria-checked={on}
                        className={`sport-tile${on ? ' on' : ''}`}
                        onClick={pick}
                    >
                        <Icon size={22} aria-hidden />
                        <span className="sport-tile-name">{name}</span>
                        {count !== undefined && <span className="sport-tile-count">{Math.round(count).toLocaleString('nl-NL')}</span>}
                        {on && (
                            <span className="tile-check" aria-hidden>
                                <Check size={10} strokeWidth={4} />
                            </span>
                        )}
                    </button>
                );
            })}
        </div>
    );
}
