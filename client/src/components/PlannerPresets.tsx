import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { PlannerPreset } from '../types';

interface Props {
    presets: PlannerPreset[];
    hasHome: boolean;
    onApply: (p: PlannerPreset) => void;
    onSave: (name: string, fromHome: boolean) => void;
    onDelete: (p: PlannerPreset) => void;
    saving: boolean;
}

/**
 * Planner presets (F24.2): saved choices such as "Zaterdagrondje: racefiets,
 * vlot, 80 km, rondrit vanaf thuis", applied with one tap.
 */
export default function PlannerPresets({ presets, hasHome, onApply, onSave, onDelete, saving }: Props) {
    const [adding, setAdding] = useState(false);
    const [name, setName] = useState('');
    const [fromHome, setFromHome] = useState(hasHome);

    function submit(e: React.FormEvent) {
        e.preventDefault();
        const clean = name.trim();
        if (!clean) return;
        onSave(clean, fromHome && hasHome);
        setName('');
        setAdding(false);
    }

    return (
        <section className="panel-section">
            <h3 className="panel-section-title">Voorkeuren</h3>
            {presets.length > 0 && (
                <div className="chip-row">
                    {presets.map((p) => (
                        <span key={p.id} className="preset-chip">
                            <button className="chip" onClick={() => onApply(p)} title="Toepassen">
                                {p.name}
                            </button>
                            <button
                                className="preset-chip-remove"
                                onClick={() => onDelete(p)}
                                aria-label={`Voorkeur ${p.name} verwijderen`}
                            >
                                <X size={12} />
                            </button>
                        </span>
                    ))}
                </div>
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
                    <label className={`switch-row${hasHome ? '' : ' disabled'}`}>
                        <input
                            type="checkbox"
                            checked={fromHome && hasHome}
                            disabled={!hasHome}
                            onChange={(e) => setFromHome(e.target.checked)}
                        />
                        <span>{hasHome ? 'Start vanaf thuis' : 'Start vanaf thuis (stel eerst je thuis in)'}</span>
                    </label>
                    <div className="preset-form-actions">
                        <button type="submit" className="chip active" disabled={!name.trim() || saving}>
                            Bewaar
                        </button>
                        <button type="button" className="chip" onClick={() => setAdding(false)}>
                            Annuleer
                        </button>
                    </div>
                </form>
            ) : (
                <button className="link-btn preset-add" onClick={() => setAdding(true)}>
                    <Plus size={14} /> Huidige keuzes bewaren als voorkeur
                </button>
            )}
            {presets.length === 0 && !adding && (
                <p className="planner-hint">Bewaar sport, sfeer, doel en afstand die je vaak kiest, en zet ze later met één tik terug.</p>
            )}
        </section>
    );
}
