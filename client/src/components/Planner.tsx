/**
 * Placeholder for the Squadrats route planner (Fase 3).
 *
 * The data foundation is already in place: GET /api/tiles?zoom=14 exposes the
 * visited-tile set, and the shared tile module computes the unvisited
 * complement. This component will grow into the planner UI (start point, mode,
 * max km, round-trip/one-way) once Fase 3 lands.
 */
export default function Planner() {
    return (
        <section className="planner-placeholder">
            <h2>Routeplanner (binnenkort)</h2>
            <p>
                Plan routes langs nog niet aangetikte squadrats. Komt in Fase 3 — de databasis
                (<code>/api/tiles</code> + gedeelde tile-module) staat al klaar.
            </p>
        </section>
    );
}
