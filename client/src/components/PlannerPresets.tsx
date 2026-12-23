import { useState } from 'react';
import { Check, MoreHorizontal, Plus } from 'lucide-react';
import type { PlannerPreset } from '../types';
import type { PlannerOptions } from '../lib/plannerOptions';
import { presetMatches, presetOptionsFrom, presetSummary } from '../lib/presets';
import ToggleTiles from './ToggleTiles';
import InfoTip from './InfoTip';

interface Props {
    presets: PlannerPreset[];
    hasHome: boolean;
    /** The current planner choices: to mark the preset that is in use and to preview what gets saved. */
    options: PlannerOptions;
    onApply: (p: PlannerPreset) => void;
    onSave: (name: string, fromHome: boolean) => void;
    onUpdate: (p: PlannerPreset, patch: Partial<Omit<PlannerPreset, 'id'>>) => void;
    onDelete: (p: PlannerPreset) => void;
    saving: boolean;
}

/**
 * Planner presets (F24.2, F24.5): saved choices such as "Zaterdagrondje:
 * racefiets, vlot, 80 km, rondrit vanaf thuis", applied with one tap. Each
 * preset is a tile with its name and what it holds; the tile whose choices
 * equal the current ones is marked. Via ⋯: update with the current choices,
 * rename, delete.
 */
export default function PlannerPresets({ presets, hasHome, options, onApply, onSave, onUpdate, onDelete, saving }: Props) {
    const [adding, setAdding] = useState(false);
    const [name, setName] = useState('');
    // null = not touched yet: follows whether a home is set (that loads after the first render).
    const [fromHomeChoice, setFromHome] = useState<boolean | null>(null);
    const fromHome = fromHomeChoice ?? hasHome;
    const [menuFor, setMenuFor] = useState<string | null>(null);
    const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);

    const current = presetSummary({ options: presetOptionsFrom(options), fromHome: fromHome && hasHome });

    function submit(e: React.FormEvent) {
        e.preventDefault();
        const clean = name.trim();
        if (!clean) return;
        onSave(clean, fromHome && hasHome);
        setName('');
        setFromHome(null);
        setAdding(false);
    }

    function submitRename(e: React.FormEvent, p: PlannerPreset) {
        e.preventDefault();
        const clean = renaming?.name.trim();
        if (clean && clean !== p.name) onUpdate(p, { name: clean });
        setRenaming(null);
    }

    return (
        <section className="panel-section">
            <h3 className="panel-section-title">Voorkeuren</h3>
            {presets.length > 0 && (
                <ul className="preset-list">
                    {presets.map((p) => {
                        const on = presetMatches(p, options);
                        const open = menuFor === p.id;
                        if (renaming?.id === p.id) {
                            return (
                                <li key={p.id}>
                                    <form className="preset-rename" onSubmit={(e) => submitRename(e, p)}>
                                        <input
                                            autoFocus
                                            value={renaming.name}
                                            maxLength={60}
                                            aria-label="Nieuwe naam"
                                            onChange={(e) => setRenaming({ id: p.id, name: e.target.value })}
                                            onKeyDown={(e) => e.key === 'Escape' && setRenaming(null)}
                                        />
                                        <button type="submit" className="secondary-btn" disabled={!renaming.name.trim()}>
                                            Klaar
                                        </button>
                                    </form>
                                </li>
                            );
                        }
                        return (
                            <li key={p.id}>
                                <div className={`preset-row${on ? ' on' : ''}`}>
                                    <button
                                        type="button"
                                        className="preset-tile"
                                        aria-pressed={on}
                                        onClick={() => onApply(p)}
                                        title={on ? 'Deze keuzes staan nu ingesteld' : 'Toepassen'}
                                    >
                                        <span className="toggle-tile-text">
                                            <span className="preset-name">{p.name}</span>
                                            <span className="toggle-tile-sub">{presetSummary(p) || 'Geen keuzes bewaard'}</span>
                                        </span>
                                        <span className="toggle-tile-dot" aria-hidden>
                                            {on && <Check size={10} strokeWidth={4} />}
                                        </span>
                                    </button>
                                    <button
                                        type="button"
                                        className="preset-more"
                                        aria-label={`Meer voor ${p.name}`}
                                        aria-expanded={open}
                                        onClick={() => setMenuFor(open ? null : p.id)}
                                    >
                                        <MoreHorizontal size={16} />
                                    </button>
                                </div>
                                {open && (
                                    <div className="preset-actions">
                                        <button
                                            type="button"
                                            className="link-btn"
                                            disabled={on}
                                            title={on ? 'De huidige keuzes zijn al gelijk' : undefined}
                                            onClick={() => {
                                                onUpdate(p, { options: presetOptionsFrom(options) });
                                                setMenuFor(null);
                                            }}
                                        >
                                            Bijwerken met huidige keuzes
                                        </button>
                                        <button
                                            type="button"
                                            className="link-btn"
                                            onClick={() => {
                                                setRenaming({ id: p.id, name: p.name });
                                                setMenuFor(null);
                                            }}
                                        >
                                            Hernoemen
                                        </button>
                                        <button
                                            type="button"
                                            className="link-btn danger"
                                            onClick={() => {
                                                onDelete(p);
                                                setMenuFor(null);
                                            }}
                                        >
                                            Verwijderen
                                        </button>
                                    </div>
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}
            {adding ? (
                <form className="preset-form" onSubmit={submit}>
                    <input
                        autoFocus
                        value={name}
                        maxLength={60}
                        placeholder="Naam, bv. Zaterdagrondje"
                        aria-label="Naam van de voorkeur"
                        onChange={(e) => setName(e.target.value)}
                        onKeyDown={(e) => e.key === 'Escape' && setAdding(false)}
                    />
                    <ToggleTiles
                        options={[
                            {
                                key: 'home',
                                label: 'Start vanaf thuis',
                                sub: hasHome ? 'Zet je thuis als startpunt' : 'Stel eerst je thuis in',
                                disabled: !hasHome,
                            },
                        ]}
                        isOn={() => fromHome && hasHome}
                        onToggle={() => setFromHome(!fromHome)}
                    />
                    {current && <p className="preset-preview">Bewaart: {current}</p>}
                    <div className="preset-form-actions">
                        <button type="submit" className="primary-btn" disabled={!name.trim() || saving}>
                            Bewaar
                        </button>
                        <button type="button" className="secondary-btn" onClick={() => setAdding(false)}>
                            Annuleer
                        </button>
                    </div>
                </form>
            ) : (
                <div className="preset-add-row">
                    <button className="secondary-btn preset-add" onClick={() => setAdding(true)}>
                        <Plus size={14} /> Huidige keuzes bewaren
                    </button>
                    <InfoTip label="Uitleg voorkeuren" align="end">
                        Bewaar sport, sfeer, doel en afstand die je vaak kiest, en zet ze later met één tik terug.
                    </InfoTip>
                </div>
            )}
        </section>
    );
}
