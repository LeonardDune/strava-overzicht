/** A CSS custom property of the current theme, e.g. themeColor('--accent'). */
export function themeColor(name: string, fallback: string): string {
    if (typeof document === 'undefined') return fallback;
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
}

/** `#rrggbb` + alpha -> rgba(); other colour formats are returned unchanged. */
export function withAlpha(color: string, alpha: number): string {
    const m = /^#([0-9a-f]{6})$/i.exec(color);
    if (!m) return color;
    const n = parseInt(m[1], 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}
