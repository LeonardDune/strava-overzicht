const path = require('path');
const { polylineToTiles, getEncodedPolyline } = require(path.join(__dirname, '..', '..', 'shared', 'tiles'));
const { maxSquare } = require('./maxSquare');

/**
 * Exploration scoreboard (EPIC 21): how much new ground an athlete covers over
 * time. Walks all activities oldest first and notes, per squadrat (z14) and
 * squadratinho (z17), when it was first visited.
 *
 * Dates are the activity's local date (`start_date_local`, as Strava gives it),
 * so a ride counts in the month and on the day the athlete rode it.
 */

/** Local date "YYYY-MM-DD" of an activity, or null. */
function localDate(a) {
    const s = (a && (a.start_date_local || a.start_date)) || '';
    return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
}

/** "YYYY-MM" for a Date, in local time. */
function monthOf(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** The `count` months ending with `now`'s month, oldest first. */
function lastMonths(now, count) {
    const out = [];
    for (let i = count - 1; i >= 0; i--) out.push(monthOf(new Date(now.getFullYear(), now.getMonth() - i, 1)));
    return out;
}

/**
 * @param {Array<object>} activities - Strava activities (with `map.polyline` where detailed)
 * @param {(encoded: string) => Array<[number, number]>} decode
 * @param {{ now?: Date, months?: number, days?: number }} [opts]
 */
function explorationStats(activities, decode, { now = new Date(), months = 12, days = 365 } = {}) {
    const dated = activities
        .map((a) => ({ a, date: localDate(a) }))
        .filter((x) => x.date && getEncodedPolyline(x.a))
        .sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0));

    const seen14 = new Set();
    const seen17 = new Set();
    const byMonth = new Map(); // "YYYY-MM" -> { newTiles, repeatTiles, newTiles17, rides }
    const byDay = new Map(); // "YYYY-MM-DD" -> new squadrats
    const monthEnds = []; // [month, snapshot size] for the max-square history
    let currentMonth = null;
    const windowMonths = lastMonths(now, months);
    const firstWindowMonth = windowMonths[0];
    let firstDate = null;
    let preWindowSize = null; // max square just before the window starts

    const takeSnapshot = (month) => {
        if (month && month >= firstWindowMonth) monthEnds.push([month, maxSquare(seen14).size]);
    };

    for (const { a, date } of dated) {
        const month = date.slice(0, 7);
        if (month !== currentMonth) {
            takeSnapshot(currentMonth);
            if (preWindowSize === null && month >= firstWindowMonth) preWindowSize = maxSquare(seen14).size;
            currentMonth = month;
        }
        if (!firstDate) firstDate = date;
        let latlngs;
        try {
            latlngs = decode(getEncodedPolyline(a));
        } catch {
            continue;
        }
        const m = byMonth.get(month) || { newTiles: 0, repeatTiles: 0, newTiles17: 0, rides: 0 };
        m.rides++;
        let fresh = 0;
        for (const t of polylineToTiles(latlngs, 14)) {
            if (seen14.has(t)) m.repeatTiles++;
            else {
                seen14.add(t);
                fresh++;
            }
        }
        for (const t of polylineToTiles(latlngs, 17)) {
            if (!seen17.has(t)) {
                seen17.add(t);
                m.newTiles17++;
            }
        }
        m.newTiles += fresh;
        byMonth.set(month, m);
        if (fresh > 0) byDay.set(date, (byDay.get(date) || 0) + fresh);
    }
    takeSnapshot(currentMonth);
    if (preWindowSize === null) preWindowSize = maxSquare(seen14).size; // every ride is older than the window

    // Max square at the end of each month in the window; months without rides keep the last value.
    const snapshots = new Map(monthEnds);
    let lastSize = preWindowSize;
    const monthsOut = windowMonths.map((month) => {
        if (snapshots.has(month)) lastSize = snapshots.get(month);
        const m = byMonth.get(month) || { newTiles: 0, repeatTiles: 0, newTiles17: 0, rides: 0 };
        return { month, ...m, maxSquare: lastSize };
    });

    const thisMonth = byMonth.get(monthOf(now)) || { newTiles: 0, newTiles17: 0 };
    const fromDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1));
    const fromKey = `${monthOf(fromDay)}-${String(fromDay.getDate()).padStart(2, '0')}`;
    const daysOut = [...byDay.entries()]
        .filter(([d]) => d >= fromKey)
        .map(([date, newTiles]) => ({ date, newTiles }));

    return {
        totals: { squadrats: seen14.size, squadratinhos: seen17.size, maxSquare: maxSquare(seen14).size },
        thisMonth: { month: monthOf(now), squadrats: thisMonth.newTiles, squadratinhos: thisMonth.newTiles17 },
        months: monthsOut,
        days: daysOut,
        since: firstDate,
    };
}

module.exports = { explorationStats, localDate };
