import { useState } from 'react';
import {
    Chart as ChartJS,
    BarController,
    LineController,
    BarElement,
    LineElement,
    PointElement,
    LinearScale,
    CategoryScale,
    Tooltip,
    Title,
    Legend,
    type ChartData,
    type ChartOptions,
} from 'chart.js';
import { Chart } from 'react-chartjs-2';
import { useStats } from '../hooks';
import type { StatsInterval, StatsResponse } from '../types';

ChartJS.register(
    BarController,
    LineController,
    BarElement,
    LineElement,
    PointElement,
    LinearScale,
    CategoryScale,
    Tooltip,
    Title,
    Legend
);

interface Props {
    type: string;
    year: string;
}

function buildLabels(stats: StatsResponse): string[] {
    return stats.data.map((item) => {
        if (stats.interval === 'week') return `${item.startDate.substring(5)} - ${item.endDate.substring(5)}`;
        if (stats.interval === 'month')
            return new Date(item.startDate).toLocaleString('default', { month: 'short', year: 'numeric' });
        return item.startDate;
    });
}

export default function StatsDashboard({ type, year }: Props) {
    const [interval, setInterval] = useState<StatsInterval>('week');
    const [rolling, setRolling] = useState(false);
    const [compare, setCompare] = useState(false);

    const compareEnabled = year !== 'All';
    const { data: stats, isLoading, isError } = useStats(
        { interval, type, year, rolling: rolling && interval === 'week', compare: compare && compareEnabled },
        true
    );

    function changeInterval(next: StatsInterval) {
        setInterval(next);
        if (next !== 'week') setRolling(false);
    }

    let chartData: ChartData<'bar' | 'line'> | null = null;
    if (stats) {
        const datasets: ChartData<'bar' | 'line'>['datasets'] = [
            {
                type: 'bar',
                label: 'Total Distance (km)',
                data: stats.data.map((item) => parseFloat(item.totalDistance)),
                borderColor: '#FC4C02',
                backgroundColor: 'rgba(252, 76, 2, 0.5)',
            },
        ];
        if (stats.rollingAverage?.length) {
            datasets.push({
                type: 'line',
                label: '4-Week Rolling Average (km)',
                data: stats.rollingAverage.map((v) => (v ? parseFloat(v) : null)),
                borderColor: '#007bff',
                backgroundColor: 'transparent',
                borderDash: [5, 5],
                tension: 0.3,
                pointRadius: 0,
            });
        }
        if (stats.comparePreviousYear?.length) {
            datasets.push({
                type: 'bar',
                label: 'Previous Year (km)',
                data: stats.comparePreviousYear.map((v) => parseFloat(v)),
                borderColor: '#28a745',
                backgroundColor: 'rgba(40, 167, 69, 0.5)',
            });
        }
        chartData = { labels: buildLabels(stats), datasets };
    }

    const options: ChartOptions<'bar' | 'line'> = {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
            title: { display: true, text: `Distance per ${interval}` },
            tooltip: { mode: 'index', intersect: false },
        },
        scales: {
            x: { title: { display: true, text: 'Period' } },
            y: { title: { display: true, text: 'Distance (km)' }, beginAtZero: true },
        },
    };

    const intervalLabels: Record<StatsInterval, string> = { week: 'Week', month: 'Maand', year: 'Jaar' };

    return (
        <>
            <section className="panel-section">
                <h3 className="panel-section-title">Interval</h3>
                <div className="chip-row">
                    {(['week', 'month', 'year'] as StatsInterval[]).map((iv) => (
                        <button
                            key={iv}
                            className={`chip${iv === interval ? ' active' : ''}`}
                            onClick={() => changeInterval(iv)}
                        >
                            {intervalLabels[iv]}
                        </button>
                    ))}
                </div>
            </section>

            <section className="panel-section">
                <label className="switch-row">
                    <input
                        type="checkbox"
                        checked={rolling}
                        disabled={interval !== 'week'}
                        onChange={(e) => setRolling(e.target.checked)}
                    />
                    <span>Voortschrijdend gemiddelde (4 weken)</span>
                </label>
                <label className="switch-row">
                    <input
                        type="checkbox"
                        checked={compare && compareEnabled}
                        disabled={!compareEnabled}
                        onChange={(e) => setCompare(e.target.checked)}
                    />
                    <span>Vergelijk met vorig jaar</span>
                </label>
            </section>

            <section className="panel-section">
                <div className="chart-container">
                    {isLoading && <p className="panel-msg">Laden…</p>}
                    {isError && <p className="panel-msg">Kon statistieken niet laden.</p>}
                    {chartData && <Chart type="bar" data={chartData} options={options} />}
                </div>
            </section>
        </>
    );
}
