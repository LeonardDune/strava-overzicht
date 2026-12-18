interface Props<K extends string> {
    options: { key: K; label: string }[];
    value: K | null;
    onChange: (key: K) => void;
    label: string;
    /** Lay the options out in this many columns instead of one row. */
    columns?: number;
}

/** One choice out of two to six: grey track, white thumb. */
export default function Segmented<K extends string>({ options, value, onChange, label, columns }: Props<K>) {
    return (
        <div
            className="segmented"
            role="radiogroup"
            aria-label={label}
            style={columns ? { display: 'grid', gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` } : undefined}
        >
            {options.map((o) => (
                <button
                    key={o.key}
                    type="button"
                    role="radio"
                    aria-checked={o.key === value}
                    className={`segmented-btn${o.key === value ? ' on' : ''}`}
                    onClick={() => onChange(o.key)}
                >
                    {o.label}
                </button>
            ))}
        </div>
    );
}
