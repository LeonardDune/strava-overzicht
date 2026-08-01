import { Pencil, Trash2 } from 'lucide-react';
import type { SavedRoute } from '../types';

const MODE_LABELS: Record<string, string> = {
    walk: 'Wandelen', run: 'Hardlopen', hike: 'Wandeltocht', cycling: 'Fietsen', race: 'Racefiets', mtb: 'MTB',
};

interface Props {
    savedRoutes: SavedRoute[];
    openedRouteId: string | null;
    onOpenRoute: (r: SavedRoute) => void;
    onRenameRoute: (r: SavedRoute) => void;
    onDeleteRoute: (r: SavedRoute) => void;
}

export default function SavedRoutes({ savedRoutes, openedRouteId, onOpenRoute, onRenameRoute, onDeleteRoute }: Props) {
    return (
        <section className="panel-section">
            <h3 className="panel-section-title">Bewaarde routes</h3>
            {savedRoutes.length === 0 ? (
                <p className="planner-hint">Nog geen bewaarde routes. Plan er een in de Planner en tik op “Bewaar”.</p>
            ) : (
                <ul className="saved-list">
                    {savedRoutes.map((r) => (
                        <li key={r.id} className={`saved-item${openedRouteId === r.id ? ' open' : ''}`}>
                            <button className="saved-open" onClick={() => onOpenRoute(r)} title="Open op de kaart">
                                <span className="saved-name">{r.name}</span>
                                <span className="saved-meta">
                                    {r.distanceKm} km
                                    {r.mode ? ` · ${MODE_LABELS[r.mode] ?? r.mode}` : ''} · {r.newTileCount} squadrats
                                </span>
                            </button>
                            <button className="wp-btn" onClick={() => onRenameRoute(r)} aria-label="Hernoem">
                                <Pencil size={14} />
                            </button>
                            <button className="wp-btn" onClick={() => onDeleteRoute(r)} aria-label="Verwijder">
                                <Trash2 size={14} />
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}
