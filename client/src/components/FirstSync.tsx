import { useSyncProgress } from '../hooks';
import { syncPercent, syncText } from '../lib/syncProgress';

/**
 * Shown while the activity history loads (F23.3). A first sync of a long
 * history takes a while, so it says what happens and how far it is.
 */
export default function FirstSync() {
    const { data } = useSyncProgress(true);
    const pct = syncPercent(data);
    return (
        <div className="first-sync glass" role="status" aria-live="polite">
            <b>Je activiteiten ophalen</b>
            <span>{syncText(data)}</span>
            <div
                className={`first-sync-bar${pct == null ? ' indeterminate' : ''}`}
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={pct ?? undefined}
            >
                <i style={pct == null ? undefined : { width: `${pct}%` }} />
            </div>
            <small>De eerste keer duurt dit even: Strava levert 200 activiteiten per keer. Daarna gaat het snel.</small>
        </div>
    );
}
