// Bottom-sheet snap logic (EPIC 18 F18.C). The mobile/touch panel is a
// three-stand bottom sheet so the map stays visible while you work:
//   - 'peek'  — only the handle + tabs; the map is fully visible.
//   - 'half'  — the sheet covers roughly the lower half; the map stays visible above.
//   - 'full'  — the sheet is opened up for longer forms.
// Kept as pure functions (no DOM) so the stand transitions are unit-tested; the
// component only translates gestures into calls here, and App decides device
// behaviour (a mouse desktop side panel only toggles peek<->full).

export type Snap = 'peek' | 'half' | 'full';

// Ordered shallow → deep. Index arithmetic below relies on this order.
export const SNAPS: Snap[] = ['peek', 'half', 'full'];

/**
 * Move one stand deeper (dir=1, open) or shallower (dir=-1, close), clamped at
 * the ends — a swipe past the last stand stays put rather than wrapping.
 */
export function stepSnap(current: Snap, dir: 1 | -1): Snap {
    const i = SNAPS.indexOf(current);
    const j = Math.max(0, Math.min(SNAPS.length - 1, i + dir));
    return SNAPS[j];
}

/**
 * Tapping the handle advances one stand and wraps from the deepest back to
 * 'peek', so a single control cycles peek → half → full → peek.
 */
export function cycleSnap(current: Snap): Snap {
    const i = SNAPS.indexOf(current);
    return SNAPS[(i + 1) % SNAPS.length];
}
