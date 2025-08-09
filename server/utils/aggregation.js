const dayjs = require('dayjs');
const weekOfYear = require('dayjs/plugin/weekOfYear');
dayjs.extend(weekOfYear);

/**
 * Aggregates activities by week, month, or year.
 * @param {Array<Object>} activities - List of Strava activities.
 * @param {string} interval - 'week', 'month', or 'year'.
 * @returns {Object} Aggregated data.
 */
function aggregateActivities(activities, interval) {
    const aggregatedData = {};

    activities.forEach(activity => {
        const date = dayjs(activity.start_date);
        let key;

        if (interval === 'week') {
            // Use start of the week (Monday) as key
            key = date.startOf('week').format('YYYY-MM-DD');
        } else if (interval === 'month') {
            key = date.startOf('month').format('YYYY-MM');
        } else if (interval === 'year') {
            key = date.startOf('year').format('YYYY');
        } else {
            throw new Error('Invalid interval specified.');
        }

        if (!aggregatedData[key]) {
            aggregatedData[key] = {
                startDate: date.startOf(interval === 'week' ? 'week' : interval).format('YYYY-MM-DD'),
                endDate: date.endOf(interval === 'week' ? 'week' : interval).format('YYYY-MM-DD'),
                totalDistance: 0,
                activityCount: 0
            };
        }
        aggregatedData[key].totalDistance += activity.distance; // distance is in meters
        aggregatedData[key].activityCount++;
    });

    // Convert to array and sort by date
    const sortedData = Object.keys(aggregatedData)
        .sort()
        .map(key => aggregatedData[key]);

    return sortedData;
}

/**
 * Calculates the rolling average for weekly data.
 * @param {Array<Object>} data - Aggregated weekly data, sorted by date.
 * @param {number} windowSize - The number of weeks for the rolling average (e.g., 4).
 * @returns {Array<number>} Array of rolling averages.
 */
function calculateRollingAverage(data, windowSize) {
    const rollingAverages = [];
    for (let i = 0; i < data.length; i++) {
        if (i >= windowSize - 1) {
            const sum = data.slice(i - windowSize + 1, i + 1)
                            .reduce((acc, curr) => acc + curr, 0);
            rollingAverages.push(sum / windowSize);
        } else {
            rollingAverages.push(null); // Not enough data for a full window
        }
    }
    return rollingAverages;
}

/**
 * Prepares data for year-on-year comparison.
 * @param {Array<Object>} currentYearData - Aggregated data for the current year.
 * @param {Array<Object>} allActivities - All activities to find previous year's data.
 * @param {string} interval - 'week', 'month', or 'year'.
 * @returns {Array<Object>} Data for the previous year, aligned with current year.
 */
function getPreviousYearComparisonData(currentYearData, allActivities, interval, year) {
    if (currentYearData.length === 0 || !year || year === 'All') return [];

    const previousYear = parseInt(year) - 1;

    const previousYearActivities = allActivities.filter(activity => 
        dayjs(activity.start_date).year() === previousYear
    );

    const aggregatedPreviousYear = aggregateActivities(previousYearActivities, interval);

    // Create a map for quick lookup of previous year's data
    const prevYearMap = new Map();
    aggregatedPreviousYear.forEach(item => {
        let key;
        if (interval === 'week') {
            key = dayjs(item.startDate).week(); // Use week number for week comparison
        } else if (interval === 'month') {
            key = dayjs(item.startDate).format('MM'); // Use month for month comparison
        } else if (interval === 'year') {
            key = dayjs(item.startDate).format('YYYY'); // Use year for year comparison
        }
        prevYearMap.set(key, item.totalDistance);
    });

    // Align previous year data with current year's structure
    const alignedPreviousYearData = currentYearData.map(currentItem => {
        let key;
        if (interval === 'week') {
            key = dayjs(currentItem.startDate).week();
        } else if (interval === 'month') {
            key = dayjs(currentItem.startDate).format('MM');
        } else if (interval === 'year') {
            key = dayjs(currentItem.startDate).format('YYYY');
        }
        return prevYearMap.get(key) || 0; // Return 0 if no data for that period in previous year
    });

    return alignedPreviousYearData;
}

module.exports = {
    aggregateActivities,
    calculateRollingAverage,
    getPreviousYearComparisonData
};
