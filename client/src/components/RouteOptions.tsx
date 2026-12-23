import type { PlanOption } from '../types';
import { deviationLabel, optionColor, optionTags } from '../lib/routeOptions';

export type RouteOptionsLayout = 'cards' | 'table';

interface Props {
    options: PlanOption[];
    selected: number;
    onSelect: (i: number) => void;
    layout?: RouteOptionsLayout;
}

const fmtKm = (km: number) => km.toLocaleString('nl-NL', { maximumFractionDigits: 1 });

function directionText(o: PlanOption): string {
    return o.direction ? `naar het ${o.direction}en` : '';
}

/**
 * Route options (F27.6): every option the planner found, with its scores per
 * preference. Tapping one (here or its line on the map) makes it the route.
 */
export default function RouteOptions({ options, selected, onSelect, layout = 'cards' }: Props) {
    if (options.length < 2) return null;
    const tags = optionTags(options);
    return layout === 'table' ? (
        <OptionsTable options={options} selected={selected} onSelect={onSelect} tags={tags} />
    ) : (
        <div className="route-options" role="radiogroup" aria-label="Routeopties">
            {options.map((o, i) => {
                const s = o.stats;
                const dev = deviationLabel(s.deviationPct);
                return (
                    <button
                        key={i}
                        type="button"
                        role="radio"
                        aria-checked={i === selected}
                        className={`route-option${i === selected ? ' is-selected' : ''}`}
                        style={{ '--opt-color': optionColor(i) } as React.CSSProperties}
                        onClick={() => onSelect(i)}
                    >
                        <span className="route-option-head">
                            <span className="route-option-dot" />
                            <b>Optie {i + 1}</b>
                            <span className="route-option-km">
                                {fmtKm(s.distanceKm)} km{dev && <small> {dev}</small>}
                            </span>
                        </span>
                        <span className="route-option-tags">
                            {o.direction && <span className="route-option-dir">{directionText(o)}</span>}
                            {tags[i].map((t) => (
                                <span key={t} className="route-option-tag">
                                    {t}
                                </span>
                            ))}
                        </span>
                        <span className="route-option-scores">
                            <span>
                                <b>{s.newTileCount}</b> squadrats
                            </span>
                            {s.unriddenPct != null && (
                                <span>
                                    <b>{s.unriddenPct}%</b> ongereden
                                </span>
                            )}
                            {s.ascentM != null && (
                                <span>
                                    <b>↑ {s.ascentM} m</b>
                                </span>
                            )}
                            <span>
                                <b>{s.detours}</b> uitstulping{s.detours === 1 ? '' : 'en'}
                            </span>
                        </span>
                    </button>
                );
            })}
        </div>
    );
}

interface Row {
    label: string;
    value: (o: PlanOption) => number | undefined;
    text: (o: PlanOption) => string;
    /** Higher is better (else lower is). */
    higher: boolean;
}

const ROWS: Row[] = [
    {
        label: 'Afstand',
        value: (o) => (o.stats.deviationPct == null ? undefined : -Math.abs(o.stats.deviationPct)),
        text: (o) => `${fmtKm(o.stats.distanceKm)} km`,
        higher: true,
    },
    { label: 'Squadrats', value: (o) => o.stats.newTileCount, text: (o) => String(o.stats.newTileCount), higher: true },
    { label: 'Ongereden', value: (o) => o.stats.unriddenPct, text: (o) => (o.stats.unriddenPct == null ? '–' : `${o.stats.unriddenPct}%`), higher: true },
    { label: 'Klimmen', value: (o) => o.stats.ascentM, text: (o) => (o.stats.ascentM == null ? '–' : `${o.stats.ascentM} m`), higher: false },
    { label: 'Uitstulpingen', value: (o) => o.stats.detours, text: (o) => String(o.stats.detours), higher: false },
];

function OptionsTable({ options, selected, onSelect, tags }: Props & { tags: string[][] }) {
    return (
        <div className="route-options-table-wrap">
            <table className="route-options-table">
                <thead>
                    <tr>
                        <th />
                        {options.map((o, i) => (
                            <th key={i} className={i === selected ? 'is-selected' : ''} style={{ '--opt-color': optionColor(i) } as React.CSSProperties}>
                                <button type="button" aria-pressed={i === selected} onClick={() => onSelect(i)}>
                                    <span className="route-option-dot" /> Optie {i + 1}
                                    <small>{o.direction ?? ''}</small>
                                </button>
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {ROWS.map((r) => {
                        const vals = options.map(r.value);
                        const known = vals.filter((v): v is number => v != null);
                        const best = known.length ? (r.higher ? Math.max(...known) : Math.min(...known)) : null;
                        const allSame = known.every((v) => v === known[0]);
                        return (
                            <tr key={r.label}>
                                <th scope="row">{r.label}</th>
                                {options.map((o, i) => (
                                    <td
                                        key={i}
                                        className={`${i === selected ? 'is-selected' : ''}${!allSame && vals[i] === best ? ' is-best' : ''}`}
                                        onClick={() => onSelect(i)}
                                    >
                                        {r.text(o)}
                                    </td>
                                ))}
                            </tr>
                        );
                    })}
                    <tr className="route-options-table-tags">
                        <th scope="row" />
                        {options.map((_, i) => (
                            <td key={i} className={i === selected ? 'is-selected' : ''} onClick={() => onSelect(i)}>
                                {tags[i].map((t) => (
                                    <span key={t} className="route-option-tag">
                                        {t}
                                    </span>
                                ))}
                            </td>
                        ))}
                    </tr>
                </tbody>
            </table>
        </div>
    );
}
