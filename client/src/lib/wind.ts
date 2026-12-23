import type { OptionWind, PlanWind } from '../types';

/**
 * Meewind in the planner (EPIC 28 F28.4): texts and departure-time helpers.
 * Pure, so it is unit-tested.
 */

const fmtKm = (km: number) => km.toLocaleString('nl-NL', { maximumFractionDigits: 0 });

/** "Bft 4 uit ZW" */
export function windHeadline(w: PlanWind): string {
    return `Bft ${w.bft} uit ${w.directionLabel}`;
}

/** "6 m/s, windstoten 9 m/s" */
export function windDetail(w: PlanWind): string {
    const n = (v: number) => v.toLocaleString('nl-NL', { maximumFractionDigits: 0 });
    return w.gustMs > w.speedMs + 0.5 ? `${n(w.speedMs)} m/s, windstoten ${n(w.gustMs)} m/s` : `${n(w.speedMs)} m/s`;
}

/** "18 km tegenwind · 24 km meewind · 62 km zijwind" */
export function windSplit(o: OptionWind): string {
    return `${fmtKm(o.headKm)} km tegenwind · ${fmtKm(o.tailKm)} km meewind · ${fmtKm(o.crossKm)} km zijwind`;
}

/** "+12% zwaarder", "−5% lichter" or "als windstil" for the extra effort. */
export function effortLabel(pct: number): string {
    if (pct === 0) return 'als windstil';
    return pct > 0 ? `+${pct}% zwaarder` : `−${Math.abs(pct)}% lichter`;
}

/** Degrees to rotate an up-pointing arrow so it points where the wind blows TO. */
export function arrowRotation(directionDeg: number): number {
    return (directionDeg + 180) % 360;
}

/** Start of the next full hour after `now` (ms). */
export function nextFullHour(now = Date.now()): number {
    const d = new Date(now);
    d.setMinutes(0, 0, 0);
    return d.getTime() + 3600e3;
}

/** Latest departure the forecast covers: the end of the day after tomorrow, local time. */
export function latestDeparture(now = Date.now()): number {
    const d = new Date(now);
    d.setHours(23, 0, 0, 0);
    return d.getTime() + 2 * 24 * 3600e3;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Value for <input type="datetime-local"> (local time, minutes). */
export function toLocalInput(ms: number): string {
    const d = new Date(ms);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Parse a datetime-local value (local time); null when empty or invalid. */
export function fromLocalInput(v: string): number | null {
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(v);
    if (!m) return null;
    const t = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime();
    return Number.isFinite(t) ? t : null;
}

/** "nu", "vandaag 14:00", "morgen 09:00" or "za 27 dec 09:00" for a departure time. */
export function departureLabel(ms: number | null, now = Date.now()): string {
    if (ms == null || ms <= now + 5 * 60e3) return 'nu';
    const d = new Date(ms);
    const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    const day = (t: number) => {
        const x = new Date(t);
        x.setHours(0, 0, 0, 0);
        return x.getTime();
    };
    const diff = Math.round((day(ms) - day(now)) / (24 * 3600e3));
    if (diff === 0) return `vandaag ${time}`;
    if (diff === 1) return `morgen ${time}`;
    return `${d.toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short' })} ${time}`;
}

/**
 * Wind badge for the map, next to the start (F28.4): an arrow that points
 * where the wind blows, plus its Beaufort number. Plain HTML so MapLibre and
 * Leaflet can both use it.
 */
export function windBadgeHtml(directionDeg: number, bft: number, label: string): string {
    const rot = arrowRotation(directionDeg);
    return (
        `<div class="wind-badge" title="Wind uit ${label}, Bft ${bft}">` +
        `<svg width="16" height="16" viewBox="0 0 24 24" style="transform:rotate(${rot}deg)" aria-hidden="true">` +
        '<path d="M12 2 L19 21 L12 17 L5 21 Z" fill="currentColor"/></svg>' +
        `<span>${bft}</span></div>`
    );
}
