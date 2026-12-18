import { useEffect, useRef, useState } from 'react';
import { Pencil, Trash2, Loader2, Save, Check, X } from 'lucide-react';
import type { SavedRoute } from '../types';
import { MODE_LABELS } from '../lib/routeName';

interface Props {
    savedRoutes: SavedRoute[];
    openedRouteId: string | null;
    onOpenRoute: (r: SavedRoute) => void;
    /** Id of the route whose name is being edited in the list, if any. */
    editingId: string | null;
    onStartRename: (r: SavedRoute) => void;
    onRename: (r: SavedRoute, name: string) => void;
    onCancelRename: () => void;
    onDeleteRoute: (r: SavedRoute) => void;
    /** The route currently planned on the map, if any — offered to save here. */
    currentRoute: { distanceKm: number; newTileCount: number; saved: boolean } | null;
    savingRoute: boolean;
    onSaveCurrent: () => void;
}

/** Inline name editor: Enter saves, Escape cancels (F19.1, replaces window.prompt). */
function RenameField({ route, onRename, onCancel }: { route: SavedRoute; onRename: (name: string) => void; onCancel: () => void }) {
    const [value, setValue] = useState(route.name);
    const input = useRef<HTMLInputElement>(null);
    useEffect(() => {
        input.current?.focus();
        input.current?.select();
    }, []);
    const submit = () => {
        const name = value.trim();
        if (name && name !== route.name) onRename(name);
        else onCancel();
    };
    return (
        <form
            className="saved-rename"
            onSubmit={(e) => {
                e.preventDefault();
                submit();
            }}
        >
            <input
                ref={input}
                className="saved-rename-input"
                value={value}
                maxLength={120}
                aria-label="Nieuwe naam"
                onChange={(e) => setValue(e.target.value)}
                onKeyDown={(e) => {
                    if (e.key === 'Escape') onCancel();
                }}
            />
            <button type="submit" className="wp-btn" aria-label="Bewaar naam">
                <Check size={14} />
            </button>
            <button type="button" className="wp-btn" onClick={onCancel} aria-label="Annuleer">
                <X size={14} />
            </button>
        </form>
    );
}

export default function SavedRoutes({
    savedRoutes,
    openedRouteId,
    onOpenRoute,
    editingId,
    onStartRename,
    onRename,
    onCancelRename,
    onDeleteRoute,
    currentRoute,
    savingRoute,
    onSaveCurrent,
}: Props) {
    return (
        <section className="panel-section">
            {currentRoute && !currentRoute.saved && (
                <div className="save-current">
                    <button className="primary-btn" onClick={onSaveCurrent} disabled={savingRoute}>
                        {savingRoute ? <Loader2 size={16} className="spin" /> : <Save size={16} />} Bewaar huidige route
                    </button>
                    <p className="planner-hint">
                        De zojuist geplande route ({currentRoute.distanceKm} km · {currentRoute.newTileCount} nieuwe squadrats).
                    </p>
                </div>
            )}
            <h3 className="panel-section-title">Bewaarde routes</h3>
            {savedRoutes.length === 0 ? (
                <p className="planner-hint">Nog geen bewaarde routes. Plan er een en tik op Bewaar.</p>
            ) : (
                <ul className="saved-list">
                    {savedRoutes.map((r) => (
                        <li key={r.id} className={`saved-item${openedRouteId === r.id ? ' open' : ''}`}>
                            {editingId === r.id ? (
                                <RenameField route={r} onRename={(name) => onRename(r, name)} onCancel={onCancelRename} />
                            ) : (
                                <>
                                    <button className="saved-open" onClick={() => onOpenRoute(r)} title="Open op de kaart">
                                        <span className="saved-name">{r.name}</span>
                                        <span className="saved-meta">
                                            {r.distanceKm} km
                                            {r.mode ? ` · ${MODE_LABELS[r.mode] ?? r.mode}` : ''} · {r.newTileCount} squadrats
                                        </span>
                                    </button>
                                    <button className="wp-btn" onClick={() => onStartRename(r)} aria-label="Hernoem">
                                        <Pencil size={14} />
                                    </button>
                                    <button className="wp-btn" onClick={() => onDeleteRoute(r)} aria-label="Verwijder">
                                        <Trash2 size={14} />
                                    </button>
                                </>
                            )}
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}
