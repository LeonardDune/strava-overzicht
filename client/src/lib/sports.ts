// One sport catalogue for the whole app (UI-herontwerp): the same Dutch name
// and icon in Verkennen (Strava types) and in the planner (routing modes).
import {
    Bike, Zap, Gauge, Mountain, Timer, Footprints, Trees, Waves, Sailboat, Snowflake, Dumbbell, HeartPulse, Activity,
    type LucideIcon,
} from 'lucide-react';
import type { PlannerMode } from '../types';

export interface SportDef {
    label: string;
    icon: LucideIcon;
}

/** Strava activity types we know a Dutch name and icon for. */
export const STRAVA_SPORTS: Record<string, SportDef> = {
    Ride: { label: 'Fietsen', icon: Bike },
    VirtualRide: { label: 'Virtueel fietsen', icon: Bike },
    EBikeRide: { label: 'E-bike', icon: Zap },
    GravelRide: { label: 'Gravel', icon: Bike },
    MountainBikeRide: { label: 'MTB', icon: Mountain },
    Run: { label: 'Hardlopen', icon: Timer },
    TrailRun: { label: 'Trailrun', icon: Timer },
    Walk: { label: 'Wandelen', icon: Footprints },
    Hike: { label: 'Wandeltocht', icon: Trees },
    Rowing: { label: 'Roeien', icon: Waves },
    Canoeing: { label: 'Kanoën', icon: Sailboat },
    Kayaking: { label: 'Kajakken', icon: Sailboat },
    Swim: { label: 'Zwemmen', icon: Waves },
    IceSkate: { label: 'Schaatsen', icon: Snowflake },
    Workout: { label: 'Workout', icon: Dumbbell },
    Crossfit: { label: 'Crossfit', icon: HeartPulse },
};

export function stravaSport(type: string): SportDef {
    return STRAVA_SPORTS[type] ?? { label: type, icon: Activity };
}

/** Planner modes, in the order the planner shows them. */
export const PLANNER_SPORTS: { key: PlannerMode; label: string; icon: LucideIcon }[] = [
    { key: 'cycling', label: 'Fietsen', icon: Bike },
    { key: 'race', label: 'Racefiets', icon: Gauge },
    { key: 'mtb', label: 'MTB', icon: Mountain },
    { key: 'run', label: 'Hardlopen', icon: Timer },
    { key: 'walk', label: 'Wandelen', icon: Footprints },
    { key: 'hike', label: 'Wandeltocht', icon: Trees },
];
