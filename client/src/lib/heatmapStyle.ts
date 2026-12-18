// Which heatmap style is shown, remembered per device. Small event-based store
// so the panel (LayerToggles) and the map layer stay in sync without threading
// props through App.

export type HeatmapStyle = 'zacht' | 'doordruk' | 'grijs';

export const HEATMAP_STYLES: { key: HeatmapStyle; label: string; hint: string }[] = [
    { key: 'zacht', label: 'Zacht', hint: 'Vloeiende vlekken; weinig gereden is onzichtbaar' },
    { key: 'doordruk', label: 'Doordruk', hint: 'Kleur mengt met de kaart; tekst blijft leesbaar' },
    { key: 'grijs', label: 'Grijze kaart', hint: 'Kaart in grijs, heatmap in kleur' },
];

const KEY = 'heatmap-style';
const EVENT = 'heatmap-style-change';

export function getHeatmapStyle(): HeatmapStyle {
    try {
        const v = localStorage.getItem(KEY);
        if (v === 'zacht' || v === 'doordruk' || v === 'grijs') return v;
    } catch {
        /* storage unavailable */
    }
    return 'grijs';
}

export function setHeatmapStyle(style: HeatmapStyle): void {
    try {
        localStorage.setItem(KEY, style);
    } catch {
        /* storage unavailable */
    }
    window.dispatchEvent(new CustomEvent(EVENT, { detail: style }));
}

export function onHeatmapStyleChange(cb: (style: HeatmapStyle) => void): () => void {
    const h = (e: Event) => cb((e as CustomEvent<HeatmapStyle>).detail);
    window.addEventListener(EVENT, h);
    return () => window.removeEventListener(EVENT, h);
}
