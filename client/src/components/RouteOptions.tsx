import { ChevronRight, Grid2x2Plus, Minus, Sparkles, Spline, Star, Wind, type LucideIcon } from 'lucide-react';
import InfoTip from './InfoTip';
import type { PlanOption } from '../types';
import { deviationLabel, optionColor, optionTags } from '../lib/routeOptions';

interface Props {
    options: PlanOption[];
    selected: number;
    onSelect: (i: number) => void;
    /** Open the detail screen of an option. */
    onDetails: (i: number) => void;
}

/** One icon per option tag, so the table needs no text labels. */
const TAG_ICONS: Record<string, LucideIcon> = {
    Aanbevolen: Star,
    'Meeste squadrats': Grid2x2Plus,
    'Meest ongereden': Sparkles,
    Vlakst: Minus,
    'Minste uitstulpingen': Spline,
    'Minste tegenwind': Wind,
};

/** Icons for an option's tags; the name is in the tooltip and for screen readers. */
function TagIcons({ tags }: { tags: string[] }) {
    return (
        <span className="route-option-icons">
            {tags.map((t) => {
                const Icon = TAG_ICONS[t];
                return Icon ? (
                    <span key={t} className="route-option-icon" title={t} aria-label={t} role="img">
                        <Icon size={15} />
                    </span>
                ) : null;
            })}
        </span>
    );
}

/** What the icons mean, behind an info icon. */
export function TagLegend({ tags }: { tags: string[][] }) {
    const used = [...new Set(tags.flat())].filter((t) => TAG_ICONS[t]);
    if (!used.length) return null;
    return (
        <InfoTip label="Betekenis van de icoontjes">
            {used.map((t) => {
                const Icon = TAG_ICONS[t];
                return (
                    <span key={t} className="info-tip-line route-option-legend">
                        <Icon size={14} /> {t}
                    </span>
                );
            })}
        </InfoTip>
    );
}

const fmtKm = (km: number) => km.toLocaleString('nl-NL', { maximumFractionDigits: 1 });

/**
 * Route options (F27.6) as a comparison table: one column per option, one row
 * per preference, the best value in bold. Tapping a column (or its line on the
 * map) makes it the route; "Details" opens the option's own screen.
 */
export default function RouteOptions({ options, selected, onSelect, onDetails }: Props) {
    if (options.length < 2) return null;
    const tags = optionTags(options);
    return <OptionsTable options={options} selected={selected} onSelect={onSelect} onDetails={onDetails} tags={tags} />;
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

const kmText = (km: number | undefined) => (km == null ? '–' : `${fmtKm(Math.round(km))} km`);

/** Meewind rows (F28.4), only when the plan asked for wind. */
const WIND_ROWS: Row[] = [
    { label: 'Tegenwind', value: (o) => o.stats.wind?.headKm, text: (o) => kmText(o.stats.wind?.headKm), higher: false },
    { label: 'Meewind', value: (o) => o.stats.wind?.tailKm, text: (o) => kmText(o.stats.wind?.tailKm), higher: true },
];

function OptionsTable({ options, selected, onSelect, onDetails, tags }: Props & { tags: string[][] }) {
    const rows = options.some((o) => o.stats.wind) ? [...ROWS, ...WIND_ROWS] : ROWS;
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
                    {rows.map((r) => {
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
                                <TagIcons tags={tags[i]} />
                            </td>
                        ))}
                    </tr>
                    <tr className="route-options-table-more">
                        <th scope="row" />
                        {options.map((_, i) => (
                            <td key={i} className={i === selected ? 'is-selected' : ''}>
                                <button type="button" className="link-btn" onClick={() => onDetails(i)} aria-label={`Details van optie ${i + 1}`}>
                                    Details <ChevronRight size={13} />
                                </button>
                            </td>
                        ))}
                    </tr>
                </tbody>
            </table>
        </div>
    );
}

interface DetailProps {
    option: PlanOption;
    index: number;
    tags: string[];
    targetKm: number | null;
}

/** Scores of one option, for its detail screen. */
export function RouteOptionDetail({ option: o, index, tags, targetKm }: DetailProps) {
    const s = o.stats;
    const dev = deviationLabel(s.deviationPct);
    const cells: { value: string; label: string }[] = [
        { value: `${fmtKm(s.distanceKm)} km`, label: targetKm && dev ? `${dev} t.o.v. ${targetKm} km` : 'afstand' },
        { value: String(s.newTileCount), label: s.newTileCount === 1 ? 'nieuwe squadrat' : 'nieuwe squadrats' },
        ...(s.unriddenPct != null ? [{ value: `${s.unriddenPct}%`, label: 'ongereden weg' }] : []),
        ...(s.ascentM != null ? [{ value: `↑ ${s.ascentM} m`, label: s.descentM != null ? `↓ ${s.descentM} m` : 'klimmen' }] : []),
        { value: String(s.detours), label: s.detours === 1 ? 'uitstulping' : 'uitstulpingen' },
        ...(s.wind
            ? [
                  { value: `${fmtKm(Math.round(s.wind.headKm))} km`, label: 'tegenwind' },
                  { value: `${fmtKm(Math.round(s.wind.tailKm))} km`, label: 'meewind' },
              ]
            : []),
    ];
    return (
        <div className="route-detail" style={{ '--opt-color': optionColor(index) } as React.CSSProperties}>
            <div className="route-detail-head">
                <span className="route-option-dot" />
                <h3>Optie {index + 1}</h3>
                {o.direction && <span className="route-detail-dir">naar het {o.direction}en</span>}
            </div>
            {tags.length > 0 && (
                <div className="route-option-badges">
                    {tags.map((t) => {
                        const Icon = TAG_ICONS[t];
                        return (
                            <span key={t} className="route-option-badge">
                                {Icon && <Icon size={14} />} {t}
                            </span>
                        );
                    })}
                </div>
            )}
            <div className="planner-stats route-detail-stats">
                {cells.map((c) => (
                    <div key={c.label} className="stat">
                        <b>{c.value}</b>
                        <span>{c.label}</span>
                    </div>
                ))}
            </div>
        </div>
    );
}
