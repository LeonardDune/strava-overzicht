/** Activity as returned by the backend /activities endpoint (client shape). */
export interface Activity {
    id: number;
    name: string;
    type: string;
    polyline: string | null;
    start_date: string;
    distance: number; // meters
    moving_time: number; // seconds
    elapsed_time: number; // seconds
    average_speed?: number; // m/s
    average_watts?: number;
    average_heartrate?: number;
    max_heartrate?: number;
    is_home_based_circular: boolean;
    is_commute: boolean;
    is_multi_day_journey: boolean;
    journey_id: string | null;
    end_date?: string;
    activity_category: ActivityCategory;
    start_latlng: [number, number] | null;
    end_latlng: [number, number] | null;
}

export type ActivityCategory =
    | 'Meerdaagse tocht'
    | 'Thuisrondje'
    | 'Woon-werkverkeer'
    | 'Gewone activiteit';

export interface Athlete {
    firstname: string;
    lastname: string;
    profile_medium: string;
}

export type StatsInterval = 'week' | 'month' | 'year';

export interface StatsDataPoint {
    startDate: string;
    endDate: string;
    totalDistance: string; // km, stringified with 2 decimals
    activityCount: number;
}

export interface StatsResponse {
    interval: StatsInterval;
    data: StatsDataPoint[];
    rollingAverage?: (string | null)[];
    comparePreviousYear?: string[];
}

/** Exploration scoreboard (EPIC 21), from GET /api/stats/exploration. */
export interface ExplorationMonth {
    month: string; // "YYYY-MM"
    newTiles: number;
    repeatTiles: number;
    newTiles17: number;
    rides: number;
    /** Max square (side, in squadrats) at the end of the month. */
    maxSquare: number;
}
export interface ExplorationResponse {
    totals: { squadrats: number; squadratinhos: number; maxSquare: number };
    thisMonth: { month: string; squadrats: number; squadratinhos: number };
    months: ExplorationMonth[];
    days: { date: string; newTiles: number }[];
    since: string | null;
}

/** Progress of the full GPS tracks behind accurate tiles (F4.1.7). */
export interface DetailProgress {
    /** Activities with a GPS route. */
    total: number;
    /** Of those, how many have been looked up (track stored, or none on Strava). */
    done: number;
}

export interface TilesResponse {
    zoom: number;
    count: number;
    tiles: string[];
}

export interface TileBlockBounds {
    north: number;
    south: number;
    east: number;
    west: number;
}

/** The athlete's largest solid square of visited squadrats + tiles to grow it. */
export interface MaxSquareResponse {
    zoom: number;
    square: { size: number; x0?: number; y0?: number; x1?: number; y1?: number; bounds?: TileBlockBounds };
    nextSize: number;
    window: { x0: number; y0: number; x1: number; y1: number; bounds: TileBlockBounds } | null;
    needed: { key: string; x: number; y: number; lat: number; lng: number }[];
}

export type PlannerMode = 'walk' | 'run' | 'hike' | 'cycling' | 'race' | 'mtb';

/** "Sfeer"/vibe costing preset (EPIC 18 stap B). `standaard` = no override. */
export type PlannerVibe = 'standaard' | 'natuur' | 'vlak' | 'klimmen' | 'vlot';

export interface LatLng {
    lat: number;
    lng: number;
}

/** A planner waypoint with a stable id for reorder/drag in the UI. */
export interface Waypoint extends LatLng {
    id: string;
    /** Place name when the point came from the search bar (F17.1). */
    name?: string;
}

/** One search-bar hit from GET /api/geocode (F17.1). */
export interface GeocodeResult extends LatLng {
    label: string;
    sublabel: string;
    kind: string | null;
}

/** A planner point; `tile` ("x,y" at z14) marks a tile that only needs to be touched. */
export interface PlanPoint extends LatLng {
    tile?: string;
}

export interface PlanRequest {
    points: PlanPoint[];
    mode: PlannerMode;
    roundTrip: boolean;
    squadrats: boolean;
    targetKm: number;
    preferNewRoads?: boolean;
    vibe?: PlannerVibe;
    /** Meewind (EPIC 28): weigh the wind forecast. */
    wind?: boolean;
    /** Departure time for the wind (ISO); absent = now. */
    departAt?: string;
}

/** Wind on one route option (F28.2). */
export interface OptionWind {
    headKm: number;
    tailKm: number;
    crossKm: number;
    /** Extra effort vs. no wind, in % (negative = easier). */
    effortPct: number;
}

/** Wind at the start at departure (F28.4). */
export interface PlanWind {
    speedMs: number;
    gustMs: number;
    /** Where the wind comes FROM, degrees (0 = north). */
    directionDeg: number;
    /** "ZW", "N", … */
    directionLabel: string;
    bft: number;
    outOfRange: boolean;
    departAt: string;
    source: string;
}

export type RouteGeometry = { type: 'LineString'; coordinates: [number, number][] };

/** One route option (F27.6): a clearly different route with its own scores. */
export interface PlanOption {
    geometry: RouteGeometry;
    distanceMeters: number;
    newTiles: string[];
    /** Compass direction the route heads from its start ("noordoost"), if any. */
    direction: string | null;
    stats: {
        distanceKm: number;
        newTileCount: number;
        /** Distance vs the target, in % (+3.2 = 3.2% longer). Only with a target. */
        deviationPct?: number;
        /** Share of the length over z17 tiles you never rode. */
        unriddenPct?: number;
        /** Detour blobs ("uitstulpingen"). */
        detours: number;
        ascentM?: number;
        descentM?: number;
        /** Only when the plan asked for wind. */
        wind?: OptionWind;
    };
}

export interface PlanResponse {
    /** The chosen route first, then the alternatives (absent on old servers). */
    options?: PlanOption[];
    route: {
        geometry: RouteGeometry;
        distanceMeters: number;
    } | null;
    newTiles: string[];
    /** Where tile targets ended up (null = tile skipped, no road inside). */
    resolvedPoints?: (LatLng | null)[];
    stats: {
        distanceKm: number;
        newTileCount: number;
        waypointCount: number;
        insertedCount: number;
        engine?: string | null;
        avgVisitFreq?: number;
    };
    warnings: string[];
    /** Wind at the start (present when the plan asked for wind). */
    wind?: PlanWind;
    /** Optional diagnostics (present when the request asked for debug). */
    debug?: Record<string, unknown>;
}

/** A route the user saved on the server, scoped to their Strava account. */
export interface SavedRoute {
    id: string;
    name: string;
    mode: PlannerMode | null;
    distanceKm: number;
    roundTrip: boolean;
    squadrats: boolean;
    targetKm: number;
    /** Absent on routes saved before F13.4. */
    preferNewRoads?: boolean;
    /** Absent on routes saved before F13.4. */
    vibe?: PlannerVibe;
    newTileCount: number;
    waypoints: LatLng[];
    geometry: RouteGeometry | null;
    createdAt: number;
}

/** Payload to persist the current plan as a saved route. */
export interface SaveRouteRequest {
    name: string;
    mode: PlannerMode;
    distanceKm: number;
    roundTrip: boolean;
    squadrats: boolean;
    targetKm: number;
    preferNewRoads?: boolean;
    vibe?: PlannerVibe;
    newTileCount: number;
    waypoints: LatLng[];
    geometry: RouteGeometry;
}

/** One sample of a route's elevation profile (EPIC 17 F17.2). */
export interface ElevationPoint extends LatLng {
    /** Distance from the start, metres. */
    d: number;
    /** Terrain height, metres. */
    h: number;
}

export interface ElevationResponse {
    points: ElevationPoint[];
    stats: { ascentM: number; descentM: number; minM: number | null; maxM: number | null };
    engine: string;
}

/** A saved set of planner choices (F24.2), e.g. "Zaterdagrondje". */
export interface PlannerPreset {
    id: string;
    name: string;
    options: Partial<{
        mode: PlannerMode;
        vibe: PlannerVibe;
        roundTrip: boolean;
        squadrats: boolean;
        preferNewRoads: boolean;
        targetKm: number;
        wind: boolean;
    }>;
    /** Start from home when the preset is applied. */
    fromHome: boolean;
}

/** Settings stored per athlete on the server (EPIC 24). */
export interface AthleteSettings {
    home: LatLng | null;
    presets: PlannerPreset[];
}
