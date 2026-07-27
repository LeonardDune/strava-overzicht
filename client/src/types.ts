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

export interface TilesResponse {
    zoom: number;
    count: number;
    tiles: string[];
}
