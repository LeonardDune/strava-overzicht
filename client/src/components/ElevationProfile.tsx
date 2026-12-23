import { useMemo } from 'react';
import {
    Chart as ChartJS,
    LineController,
    LineElement,
    PointElement,
    LinearScale,
    Filler,
    Tooltip,
    type ChartData,
    type ChartOptions,
} from 'chart.js';
import { Line } from 'react-chartjs-2';
import { Loader2, TrendingUp, TrendingDown } from 'lucide-react';
import type { ElevationPoint, ElevationResponse } from '../types';

ChartJS.register(LineController, LineElement, PointElement, LinearScale, Filler, Tooltip);

interface Props {
    data: ElevationResponse | undefined;
    isLoading: boolean;
    error: string | null;
    /** Called with the hovered sample (to mark it on the map), or null on leave. */
    onHover: (p: ElevationPoint | null) => void;
    /** Line colour: the route's colour on the map (the chosen route option). */
    color?: string;
}

const LINE = '#ff2d95'; // matches the planned route on the map

/** Route elevation chart (F17.2) with climb/descent totals; hovering marks the spot on the map. */
export default function ElevationProfile({ data, isLoading, error, onHover, color = LINE }: Props) {
    const points = data?.points;

    const chartData = useMemo<ChartData<'line', { x: number; y: number }[]>>(
        () => ({
            datasets: [
                {
                    data: (points ?? []).map((p) => ({ x: p.d / 1000, y: p.h })),
                    borderColor: color,
                    backgroundColor: `${color}2e`, // ~18% opacity
                    borderWidth: 2,
                    fill: 'start',
                    pointRadius: 0,
                    pointHoverRadius: 4,
                    tension: 0.2,
                },
            ],
        }),
        [points, color]
    );

    const options = useMemo<ChartOptions<'line'>>(
        () => ({
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            interaction: { mode: 'index', intersect: false },
            scales: {
                x: {
                    type: 'linear',
                    min: 0,
                    max: points && points.length ? points[points.length - 1].d / 1000 : undefined,
                    ticks: { callback: (v) => `${Math.round(Number(v))} km`, maxTicksLimit: 6 },
                    grid: { display: false },
                },
                y: {
                    ticks: { callback: (v) => `${v} m`, maxTicksLimit: 4 },
                    // Flat (Dutch) routes: keep at least ~30 m of axis so DEM noise
                    // doesn't look like mountains.
                    suggestedMin: data?.stats.minM != null ? data.stats.minM - 5 : undefined,
                    suggestedMax: data?.stats.minM != null ? Math.max(data.stats.maxM ?? 0, data.stats.minM + 30) : undefined,
                },
            },
            plugins: {
                legend: { display: false },
                tooltip: {
                    displayColors: false,
                    callbacks: {
                        title: (items) => `${(items[0]?.parsed.x ?? 0).toFixed(1)} km`,
                        label: (item) => `${Math.round(item.parsed.y ?? 0)} m`,
                    },
                },
            },
            onHover: (_e, elements) => {
                const i = elements[0]?.index;
                onHover(i != null && points ? points[i] : null);
            },
        }),
        [points, data, onHover]
    );

    if (isLoading) {
        return (
            <p className="planner-hint elevation-status">
                <Loader2 size={14} className="spin" /> Hoogteprofiel laden…
            </p>
        );
    }
    if (error) return <p className="planner-hint elevation-status">Hoogteprofiel niet beschikbaar: {error}</p>;
    if (!data || data.points.length < 2) return null;

    return (
        <div className="elevation">
            <div className="elevation-head">
                <span className="elevation-title">Hoogteprofiel</span>
                <span className="elevation-totals">
                    <span title="Totaal stijgen">
                        <TrendingUp size={14} /> {data.stats.ascentM} m
                    </span>
                    <span title="Totaal dalen">
                        <TrendingDown size={14} /> {data.stats.descentM} m
                    </span>
                </span>
            </div>
            <div className="elevation-chart" onMouseLeave={() => onHover(null)}>
                <Line data={chartData} options={options} />
            </div>
        </div>
    );
}
