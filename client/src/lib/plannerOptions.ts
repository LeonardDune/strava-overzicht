import type { PlannerMode, PlannerVibe, SavedRoute } from '../types';

/**
 * The planner's ride choices. They live in App (not in the Planner component)
 * so switching tabs — which unmounts the Planner — no longer resets them, and
 * they are remembered per device in localStorage between visits.
 */
export interface PlannerOptions {
    mode: PlannerMode;
    roundTrip: boolean;
    squadrats: boolean;
    preferNewRoads: boolean;
    vibe: PlannerVibe;
    targetKm: number;
    /** Meewind (EPIC 28): weigh the wind forecast. */
    wind: boolean;
    /** Departure time for the wind, ms; null = now. Session only: a stored time would soon lie in the past. */
    departAt: number | null;
    /** "Max square" goal. Kept across tab switches, but not stored: it depends on the current square. */
    growSquare: boolean;
}

export const PLANNER_OPTIONS_KEY = 'planner-options';

export const DEFAULT_PLANNER_OPTIONS: PlannerOptions = {
    mode: 'cycling',
    roundTrip: false,
    squadrats: true,
    preferNewRoads: false,
    vibe: 'standaard',
    targetKm: 40,
    wind: false,
    departAt: null,
    growSquare: false,
};

export const TARGET_KM_MIN = 5;
export const TARGET_KM_MAX = 200;

const MODES: readonly PlannerMode[] = ['walk', 'run', 'hike', 'cycling', 'race', 'mtb'];
const VIBES: readonly PlannerVibe[] = ['standaard', 'natuur', 'vlak', 'klimmen', 'vlot'];

/** Stored options, validated field by field; anything unknown or broken falls back to the default. */
export function parsePlannerOptions(raw: unknown): PlannerOptions {
    const d = DEFAULT_PLANNER_OPTIONS;
    if (!raw || typeof raw !== 'object') return { ...d };
    const o = raw as Record<string, unknown>;
    const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
    const km = typeof o.targetKm === 'number' && Number.isFinite(o.targetKm)
        ? Math.min(Math.max(Math.round(o.targetKm), TARGET_KM_MIN), TARGET_KM_MAX)
        : d.targetKm;
    return {
        mode: MODES.includes(o.mode as PlannerMode) ? (o.mode as PlannerMode) : d.mode,
        roundTrip: bool(o.roundTrip, d.roundTrip),
        squadrats: bool(o.squadrats, d.squadrats),
        preferNewRoads: bool(o.preferNewRoads, d.preferNewRoads),
        vibe: VIBES.includes(o.vibe as PlannerVibe) ? (o.vibe as PlannerVibe) : d.vibe,
        targetKm: km,
        wind: bool(o.wind, d.wind),
        departAt: null,
        growSquare: false,
    };
}

/** What gets stored: everything except the session-only max-square goal and departure time. */
export function serializePlannerOptions(opts: PlannerOptions): string {
    const { mode, roundTrip, squadrats, preferNewRoads, vibe, targetKm, wind } = opts;
    return JSON.stringify({ mode, roundTrip, squadrats, preferNewRoads, vibe, targetKm, wind });
}

/**
 * The planner choices a saved route was planned with (F13.4), to put back in
 * the controls when the route is reopened. Only valid fields are returned, so
 * a field missing from an older saved route leaves the current choice alone.
 */
export function optionsFromSavedRoute(
    r: Pick<SavedRoute, 'mode' | 'roundTrip' | 'squadrats' | 'targetKm' | 'preferNewRoads' | 'vibe'>
): Partial<PlannerOptions> {
    const patch: Partial<PlannerOptions> = {};
    if (r.mode && MODES.includes(r.mode)) patch.mode = r.mode;
    if (typeof r.roundTrip === 'boolean') patch.roundTrip = r.roundTrip;
    if (typeof r.squadrats === 'boolean') patch.squadrats = r.squadrats;
    if (typeof r.targetKm === 'number' && Number.isFinite(r.targetKm) && r.targetKm > 0) {
        patch.targetKm = Math.min(Math.max(Math.round(r.targetKm), TARGET_KM_MIN), TARGET_KM_MAX);
    }
    if (typeof r.preferNewRoads === 'boolean') patch.preferNewRoads = r.preferNewRoads;
    if (r.vibe && VIBES.includes(r.vibe)) patch.vibe = r.vibe;
    return patch;
}
