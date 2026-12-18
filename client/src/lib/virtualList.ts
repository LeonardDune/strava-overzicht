/**
 * Rows to render for a fixed-height virtual list: the ones in view plus a few
 * above and below, so fast scrolling does not show blank rows.
 */
export function visibleWindow(
    scrollTop: number,
    viewportHeight: number,
    rowHeight: number,
    count: number,
    overscan = 5
): { start: number; end: number } {
    if (count <= 0 || rowHeight <= 0) return { start: 0, end: 0 };
    const first = Math.floor(Math.max(0, scrollTop) / rowHeight);
    const visible = Math.ceil(Math.max(0, viewportHeight) / rowHeight) + 1;
    const start = Math.max(0, first - overscan);
    const end = Math.min(count, first + visible + overscan);
    return { start, end };
}
