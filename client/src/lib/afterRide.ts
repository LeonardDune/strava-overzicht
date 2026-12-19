/** Card after a ride (F24.1b): what a new ride from the Strava webhook added. */

export interface RideTotals {
    squadrats: number;
    squadratinhos: number;
    maxSquare: number;
}

export interface RideSummary {
    activityId: string;
    name: string;
    type: string;
    distance: number; // meters
    startDate: string | null;
    before: RideTotals | null;
    after: RideTotals | null;
}

export interface ActivityUpdates {
    version: number;
    activityId: string | null;
    aspect: 'created' | 'updated' | 'deleted' | null;
    summary: RideSummary | null;
}

/** Only rides from the last 12 hours get a card when the app is opened later. */
export const CARD_MAX_AGE_MS = 12 * 60 * 60 * 1000;
export const SEEN_KEY = 'na-de-rit-gezien';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "Ochtendrit, 42,3 km" */
export function rideTitle(s: RideSummary): string {
    const km = (s.distance / 1000).toLocaleString('nl-NL', { maximumFractionDigits: 1 });
    return s.distance > 0 ? `${s.name}, ${km} km` : s.name;
}

/** "+7 squadrats, +31 squadratinhos, max square 18 → 19", or "geen nieuwe tegels". Null without a route. */
export function rideGains(s: RideSummary): string | null {
    if (!s.before || !s.after) return null;
    const sq = s.after.squadrats - s.before.squadrats;
    const sqi = s.after.squadratinhos - s.before.squadratinhos;
    const parts: string[] = [];
    if (sq > 0) parts.push(`+${plural(sq, 'squadrat', 'squadrats')}`);
    if (sqi > 0) parts.push(`+${plural(sqi, 'squadratinho', 'squadratinhos')}`);
    if (s.after.maxSquare > s.before.maxSquare) parts.push(`max square ${s.before.maxSquare} → ${s.after.maxSquare}`);
    return parts.length > 0 ? parts.join(', ') : 'geen nieuwe tegels';
}

/** The text of the card. */
export function rideCardMessage(s: RideSummary): string {
    const gains = rideGains(s);
    return gains ? `Nieuwe rit: ${rideTitle(s)}. ${gains[0].toUpperCase()}${gains.slice(1)}.` : `Nieuwe rit: ${rideTitle(s)}.`;
}

/**
 * Whether to show the card for this summary: not seen on this device yet, and
 * the ride itself is recent (a card about last week's ride is noise).
 */
export function shouldShowCard(s: RideSummary | null, seenId: string | null, now: number): s is RideSummary {
    if (!s || s.activityId === seenId) return false;
    if (!s.startDate) return true;
    const t = new Date(s.startDate).getTime();
    return Number.isNaN(t) || now - t <= CARD_MAX_AGE_MS;
}
