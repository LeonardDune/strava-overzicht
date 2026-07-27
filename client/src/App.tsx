import { useMemo, useState } from 'react';
import { getAccessToken } from './lib/auth';
import { useActivities, useAthlete, useTheme } from './hooks';
import Header from './components/Header';
import Filters from './components/Filters';
import MapView from './components/MapView';
import StatsDashboard from './components/StatsDashboard';
import Planner from './components/Planner';

export default function App() {
    const [token] = useState<string | null>(() => getAccessToken());
    const theme = useTheme();

    const { data: activities = [], isLoading, isError } = useActivities(token);
    const { data: athlete } = useAthlete(token);

    const [activeType, setActiveType] = useState('All');
    const [activeYear, setActiveYear] = useState('All');

    const filtered = useMemo(() => {
        return activities.filter((a) => {
            if (activeType !== 'All' && a.type !== activeType) return false;
            if (activeYear !== 'All' && new Date(a.start_date).getFullYear().toString() !== activeYear) return false;
            return true;
        });
    }, [activities, activeType, activeYear]);

    if (!token) {
        return (
            <div className="login-screen">
                <h1>Strava Activity Map</h1>
                <p>Bekijk je activiteiten op de kaart, met heatmap en statistieken.</p>
                <a className="login-btn" href="/login">
                    Login with Strava
                </a>
            </div>
        );
    }

    return (
        <div className="app">
            <Header athlete={athlete} />
            <Filters
                activities={activities}
                activeType={activeType}
                activeYear={activeYear}
                onTypeChange={setActiveType}
                onYearChange={setActiveYear}
            />
            {isLoading && <p className="status-msg">Activiteiten laden…</p>}
            {isError && <p className="status-msg">Kon activiteiten niet laden.</p>}
            <MapView activities={filtered} theme={theme} />
            <StatsDashboard token={token} type={activeType} year={activeYear} />
            <Planner />
        </div>
    );
}
