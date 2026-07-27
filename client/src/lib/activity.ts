import type { Activity } from '../types';

export const activityColors: Record<string, string> = {
    Ride: '#FC4C02',
    Run: '#008000',
    Hike: '#8B4513',
    Walk: '#9370DB',
    Swim: '#0000FF',
    AlpineSki: '#ADD8E6',
    default: '#333333',
};

export function colorForType(type: string): string {
    return activityColors[type] ?? activityColors.default;
}

// Distinct colours cycled per multi-day journey.
const journeyColors = [
    '#E6B0AA', '#D7BDE2', '#A9CCE3', '#A3E4D7', '#A9DFBF',
    '#F9E79F', '#F5CBA7', '#D0D3D4', '#AAB7B8', '#CCD1D1',
    '#F1948A', '#C39BD3', '#85C1E9', '#76D7C4', '#82E0AA',
    '#FAD7A0', '#EDBB99', '#AEB6BF', '#95A5A6', '#BFC9CA',
];
const journeyColorMap = new Map<string, string>();
let nextJourneyColorIndex = 0;

export function getJourneyColor(journeyId: string): string {
    let color = journeyColorMap.get(journeyId);
    if (!color) {
        color = journeyColors[nextJourneyColorIndex % journeyColors.length];
        journeyColorMap.set(journeyId, color);
        nextJourneyColorIndex++;
    }
    return color;
}

export const formatDistance = (meters: number) => (meters / 1000).toFixed(2) + ' km';
export const formatTime = (seconds: number) => new Date(seconds * 1000).toISOString().substr(11, 8);
export const formatSpeed = (mps: number) => (mps * 3.6).toFixed(2) + ' km/h';
export const formatDateTime = (dateString: string) => new Date(dateString).toLocaleString();

export function createPopupContent(activity: Activity): string {
    let content = `<div class="popup-content"><b>${activity.name}</b><br><small>${activity.type}</small><hr><table>`;
    if (activity.activity_category)
        content += `<tr><td><i class="fa-solid fa-tag"></i></td><td>Category: <b>${activity.activity_category}</b></td></tr>`;
    if (activity.start_date)
        content += `<tr><td><i class="fa-solid fa-calendar-days"></i></td><td>${formatDateTime(activity.start_date)}</td></tr>`;
    if (activity.distance)
        content += `<tr><td><i class="fa-solid fa-road"></i></td><td>${formatDistance(activity.distance)}</td></tr>`;
    if (activity.moving_time)
        content += `<tr><td><i class="fa-solid fa-stopwatch"></i></td><td>${formatTime(activity.moving_time)}</td></tr>`;
    if (activity.elapsed_time)
        content += `<tr><td><i class="fa-solid fa-clock"></i></td><td>${formatTime(activity.elapsed_time)}</td></tr>`;
    if (activity.average_speed)
        content += `<tr><td><i class="fa-solid fa-gauge-high"></i></td><td>${formatSpeed(activity.average_speed)}</td></tr>`;
    if (activity.average_watts)
        content += `<tr><td><i class="fa-solid fa-bolt"></i></td><td>${activity.average_watts.toFixed(0)} W</td></tr>`;
    if (activity.average_heartrate)
        content += `<tr><td><i class="fa-solid fa-heart-pulse"></i></td><td>${activity.average_heartrate.toFixed(0)} bpm (avg) / ${activity.max_heartrate ? activity.max_heartrate.toFixed(0) + ' bpm (max)' : 'N/A'}</td></tr>`;
    content += `</table></div>`;
    return content;
}
