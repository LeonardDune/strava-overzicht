import { useMemo } from 'react';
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
    Legend,
    type ChartData,
    type ChartOptions,
} from 'chart.js';
import { Chart } from 'react-chartjs-2';
import { useExploration } from '../hooks';
import { calendarWeeks, discoveryShare, monthLabel, monthLong } from '../lib/exploration';
import { themeColor, withAlpha } from '../lib/themeColors';

ChartJS.register(BarController, LineController, BarElement, LineElement, PointElement, LinearScale, CategoryScale, Tooltip, Legend);

const nf = new Intl.NumberFormat('nl-NL');

/**
 * Exploration scoreboard (EPIC 21): how much new ground you cover. Over all
 * activities; the type and year filters don't apply here.
 */
export default function ExplorationBoard({ theme }: { theme: 'light' | 'dark' }) {
    const { data, isLoading, isError } = useExploration(true);

    const calendar = useMemo(() => (data ? calendarWeeks(data.days, new Date()) : []), [data]);

    if (isLoading) return <p className="panel-msg">Scorebord laden…</p>;
    if (isError || !data) return <p className="panel-msg">Kon het scorebord niet laden.</p>;

    const accent = themeColor('--accent', '#fc4c02');
    const muted = themeColor('--muted', '#5c6570');
    const text = themeColor('--text', '#1b1f24');
    const share = discoveryShare(data.months.slice(-3));

    const chartData: ChartData<'bar' | 'line'> = {
        labels: data.months.map((m) => monthLabel(m.month)),
        datasets: [
            {
                type: 'bar',
                label: 'Nieuwe squadrats',
                data: data.months.map((m) => m.newTiles),
                backgroundColor: withAlpha(accent, 0.75),
                borderRadius: 4,
                yAxisID: 'y',
            },
            {
                type: 'line',
                label: 'Max square',
                data: data.months.map((m) => m.maxSquare),
                borderColor: muted,
                backgroundColor: muted,
                pointRadius: 2,
                tension: 0.2,
                yAxisID: 'y1',
            },
        ],
    };
    const grid = theme === 'dark' ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)';
    const options: ChartOptions<'bar' | 'line'> = {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
            legend: { labels: { color: text, boxWidth: 12 } },
            tooltip: { mode: 'index', intersect: false },
        },
        scales: {
            x: { ticks: { color: muted }, grid: { display: false } },
            y: { beginAtZero: true, ticks: { color: muted, precision: 0 }, grid: { color: grid }, title: { display: true, text: 'nieuw', color: muted } },
            y1: {
                position: 'right',
                beginAtZero: true,
                ticks: { color: muted, precision: 0 },
                grid: { display: false },
                title: { display: true, text: 'max square', color: muted },
            },
        },
    };

    return (
        <>
            <section className="panel-section">
                <h3 className="panel-section-title">Scorebord</h3>
                <div className="planner-stats score-kpis">
                    <div className="stat">
                        <b>{nf.format(data.totals.squadrats)}</b>
                        <span>squadrats</span>
                    </div>
                    <div className="stat">
                        <b>+{nf.format(data.thisMonth.squadrats)}</b>
                        <span>nieuw in {monthLong(data.thisMonth.month)}</span>
                    </div>
                    <div className="stat">
                        <b>
                            {data.totals.maxSquare}×{data.totals.maxSquare}
                        </b>
                        <span>max square</span>
                    </div>
                    <div className="stat">
                        <b>{nf.format(data.totals.squadratinhos)}</b>
                        <span>squadratinhos</span>
                    </div>
                </div>
                {share !== null && (
                    <p className="planner-hint">
                        Ontdekking: {share}% van de squadrats die je de laatste drie maanden reed, was nieuw.
                    </p>
                )}
            </section>

            <section className="panel-section">
                <h3 className="panel-section-title">Nieuwe squadrats per maand</h3>
                <div className="chart-container">
                    <Chart type="bar" data={chartData} options={options} />
                </div>
            </section>

            <section className="panel-section">
                <h3 className="panel-section-title">Ontdekkingsdagen (laatste jaar)</h3>
                <div className="score-calendar" role="img" aria-label="Kalender met nieuwe squadrats per dag">
                    {calendar.map((week, w) => (
                        <div key={w} className="score-week">
                            {week.map((day, d) =>
                                day ? (
                                    <span
                                        key={d}
                                        className={`score-day l${day.level}`}
                                        title={`${day.date}: ${day.newTiles} nieuwe squadrats`}
                                    />
                                ) : (
                                    <span key={d} className="score-day empty" />
                                )
                            )}
                        </div>
                    ))}
                </div>
            </section>
        </>
    );
}
