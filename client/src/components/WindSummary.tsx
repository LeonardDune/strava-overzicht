import { Navigation2 } from 'lucide-react';
import type { OptionWind, PlanWind } from '../types';
import { arrowRotation, departureLabel, effortLabel, windDetail, windHeadline, windSplit } from '../lib/wind';

interface Props {
    wind: PlanWind;
    /** Wind on the chosen route, when known. */
    route?: OptionWind;
}

/**
 * Wind summary in the planner result (F28.4): an arrow that points where the
 * wind blows, the strength and direction at departure, and how the chosen
 * route meets it. Ends with the required source line (CC BY 4.0).
 */
export default function WindSummary({ wind, route }: Props) {
    return (
        <div className="wind-summary">
            <div className="wind-summary-head">
                <span className="wind-arrow" title={`Wind uit ${wind.directionLabel}`} aria-hidden="true">
                    <Navigation2 size={16} style={{ transform: `rotate(${arrowRotation(wind.directionDeg)}deg)` }} />
                </span>
                <b>{windHeadline(wind)}</b>
                <span className="wind-summary-detail">
                    {windDetail(wind)} · vertrek {departureLabel(Date.parse(wind.departAt))}
                </span>
            </div>
            {route && (
                <p className="wind-summary-split">
                    {windSplit(route)} <span className="wind-summary-effort">({effortLabel(route.effortPct)})</span>
                </p>
            )}
            <p className="wind-source">
                Winddata:{' '}
                <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
                    Open-Meteo
                </a>{' '}
                (CC BY 4.0)
            </p>
        </div>
    );
}
