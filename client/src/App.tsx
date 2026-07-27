import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useActivities, useMe, useTheme } from './hooks';
import { logout as apiLogout } from './api/client';
import Header from './components/Header';
import Filters from './components/Filters';
import MapView from './components/MapView';
import StatsDashboard from './components/StatsDashboard';
import Planner from './components/Planner';

export default function App() {
    const theme = useTheme();
    const queryClient = useQueryClient();
    const { data: me, isLoading: authLoading } = useMe();
    const authed = me?.authenticated ?? false;

    const { data: activities = [], isLoading, isError } = useActivities(authed);

    const [activeType, setActiveType] = useState('All');
    const [activeYear, setActiveYear] = useState('All');

    const filtered = useMemo(() => {
        return activities.filter((a) => {
            if (activeType !== 'All' && a.type !== activeType) return false;
            if (activeYear !== 'All' && new Date(a.start_date).getFullYear().toString() !== activeYear) return false;
            return true;
        });
    }, [activities, activeType, activeYear]);

    async function handleLogout() {
        await apiLogout();
        // Flip to the logged-out state deterministically (clear() alone won't
        // refetch active observers), and drop cached user data.
        queryClient.setQueryData(['me'], { authenticated: false });
        queryClient.removeQueries({ queryKey: ['activities'] });
        queryClient.removeQueries({ queryKey: ['stats'] });
    }

    if (authLoading) {
        return <p className="status-msg">Laden…</p>;
    }

    if (!authed) {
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
            <Header athlete={me?.athlete} onLogout={handleLogout} />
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
            <StatsDashboard type={activeType} year={activeYear} />
            <Planner />
        </div>
    );
}
