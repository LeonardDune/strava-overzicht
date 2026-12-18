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

export const formatDistance = (meters: number) => (meters / 1000).toFixed(2).replace('.', ',') + ' km';

/** Duration as h:mm:ss; hours keep counting past 24 (multi-day hikes). */
export function formatTime(seconds: number): string {
    const s = Math.max(0, Math.round(seconds));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export const formatSpeed = (mps: number) => (mps * 3.6).toFixed(1).replace('.', ',') + ' km/u';
export const formatDateTime = (dateString: string) =>
    new Date(dateString).toLocaleString('nl-NL', { dateStyle: 'medium', timeStyle: 'short' });

const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Escape text for use inside HTML (Leaflet popups take an HTML string). */
export function escapeHtml(text: string): string {
    return text.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);
}

/**
 * Popup HTML for an activity on the map. Every value that comes from Strava is
 * escaped: activity names are free text. Labels instead of icon glyphs, so the
 * popup needs no icon font (and works offline).
 */
export function createPopupContent(activity: Activity): string {
    const rows: [string, string][] = [];
    if (activity.activity_category) rows.push(['Categorie', activity.activity_category]);
    if (activity.start_date) rows.push(['Datum', formatDateTime(activity.start_date)]);
    if (activity.distance) rows.push(['Afstand', formatDistance(activity.distance)]);
    if (activity.moving_time) rows.push(['Beweegtijd', formatTime(activity.moving_time)]);
    if (activity.elapsed_time) rows.push(['Totale tijd', formatTime(activity.elapsed_time)]);
    if (activity.average_speed) rows.push(['Gem. snelheid', formatSpeed(activity.average_speed)]);
    if (activity.average_watts) rows.push(['Gem. vermogen', `${activity.average_watts.toFixed(0)} W`]);
    if (activity.average_heartrate) {
        const max = activity.max_heartrate ? ` · max ${activity.max_heartrate.toFixed(0)}` : '';
        rows.push(['Hartslag', `gem. ${activity.average_heartrate.toFixed(0)}${max} bpm`]);
    }

    const body = rows
        .map(([label, value]) => `<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`)
        .join('');
    const id = Number(activity.id);
    const link = Number.isFinite(id)
        ? `<a class="popup-link" href="https://www.strava.com/activities/${id}" target="_blank" rel="noopener noreferrer">Bekijk op Strava</a>`
        : '';
    return (
        `<div class="popup-content"><b>${escapeHtml(activity.name ?? '')}</b><br>` +
        `<small>${escapeHtml(activity.type ?? '')}</small><hr><table>${body}</table>${link}</div>`
    );
}
