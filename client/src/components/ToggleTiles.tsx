import { Check } from 'lucide-react';

export interface ToggleTileOption {
    key: string;
    label: string;
    /** Layer colour: drawn as a short line, like on the map. */
    color?: string;
    sub?: string;
    disabled?: boolean;
    title?: string;
}

interface Props {
    options: ToggleTileOption[];
    isOn: (key: string) => boolean;
    onToggle: (key: string) => void;
}

/** On/off choices as tiles, two per row (map layers, planner goals). */
export default function ToggleTiles({ options, isOn, onToggle }: Props) {
    return (
        <div className="toggle-tiles">
            {options.map(({ key, label, color, sub, disabled, title }) => {
                const on = isOn(key);
                return (
                    <button
                        key={key}
                        type="button"
                        aria-pressed={on}
                        disabled={disabled}
                        title={title}
                        className={`toggle-tile${on ? ' on' : ''}`}
                        onClick={() => onToggle(key)}
                    >
                        {color && (
                            <svg className="toggle-tile-swatch" width="18" height="12" viewBox="0 0 18 12" aria-hidden>
                                <path d="M1 9 C 5 1, 9 11, 17 3" fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" />
                            </svg>
                        )}
                        <span className="toggle-tile-text">
                            <span>{label}</span>
                            {sub && <span className="toggle-tile-sub">{sub}</span>}
                        </span>
                        <span className="toggle-tile-dot" aria-hidden>
                            {on && <Check size={10} strokeWidth={4} />}
                        </span>
                    </button>
                );
            })}
        </div>
    );
}
