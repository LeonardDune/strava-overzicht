import { Compass } from 'lucide-react';

/**
 * Placeholder for the Squadrats route planner (Fase 3).
 *
 * The data foundation is already in place: GET /api/tiles?zoom=14 exposes the
 * visited-tile set, and the shared tile module computes the unvisited
 * complement. This grows into the planner UI (start point, mode, max km,
 * round-trip/one-way) once Fase 3 lands.
 */
export default function Planner() {
    return (
        <section className="panel-section">
            <div className="planner-empty">
                <Compass size={32} strokeWidth={1.5} />
                <h3>Routeplanner</h3>
                <p>
                    Plan straks routes langs nog niet aangetikte squadrats, binnen een afstandsbudget en per
                    verplaatsingsmodus.
                </p>
                <span className="badge">Binnenkort — Fase 3</span>
            </div>
        </section>
    );
}
