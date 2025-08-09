const express = require('express');
const dayjs = require('dayjs');
const NodeCache = require('node-cache');
const { aggregateActivities, calculateRollingAverage, getPreviousYearComparisonData } = require('../utils/aggregation');
const {
    fetchAllStravaActivities,
    readActivitiesFromCache,
    writeActivitiesToCache
} = require('../services/strava');

const router = express.Router();
const statsCache = new NodeCache({ stdTTL: 3600 }); // Cache for 1 hour

router.get('/distance', async (req, res) => {
    const { token, interval: queryInterval, compare: queryCompare, rolling: queryRolling, type, year } = req.query;
    const interval = queryInterval || 'week'; // default to week
    const compare = queryCompare === 'true';
    const rolling = queryRolling === 'true';

    if (!token) {
        return res.status(401).send('Access token is required.');
    }

    try {
        let allActivities = statsCache.get('allActivities');
        if (!allActivities) {
            allActivities = await readActivitiesFromCache();
            if (allActivities.length === 0) {
                allActivities = await fetchAllStravaActivities(token);
                await writeActivitiesToCache(allActivities);
            }
            statsCache.set('allActivities', allActivities);
        }

        let filteredActivities = allActivities;
        if (type && type !== 'All') {
            filteredActivities = filteredActivities.filter(a => a.type === type);
        }
        if (year && year !== 'All') {
            filteredActivities = filteredActivities.filter(a => dayjs(a.start_date).year() == year);
        }

        const aggregatedData = aggregateActivities(filteredActivities, interval);

        const response = {
            interval: interval,
            data: aggregatedData.map(item => ({ // Ensure distance is in km for frontend
                startDate: item.startDate,
                endDate: item.endDate,
                totalDistance: (item.totalDistance / 1000).toFixed(2), // Convert to km
                activityCount: item.activityCount
            }))
        };

        if (rolling && interval === 'week') {
            const rawDistances = aggregatedData.map(item => item.totalDistance);
            const rollingAverages = calculateRollingAverage(rawDistances, 4);
            response.rollingAverage = rollingAverages.map(avg => avg ? (avg / 1000).toFixed(2) : null); // Convert to km
        }

        if (compare) {
            const previousYearData = getPreviousYearComparisonData(aggregatedData, allActivities, interval, year);
            response.comparePreviousYear = previousYearData.map(dist => (dist / 1000).toFixed(2)); // Convert to km
        }

        res.json(response);

    } catch (error) {
        console.error('Error fetching distance stats:', error);
        res.status(500).send('Failed to fetch distance statistics.');
    }
});

module.exports = router;
