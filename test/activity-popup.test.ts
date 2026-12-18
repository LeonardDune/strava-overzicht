import { describe, it, expect } from 'vitest';
import { createPopupContent, escapeHtml, formatTime } from '../client/src/lib/activity';
import type { Activity } from '../client/src/types';

const base: Activity = {
    id: 123,
    name: 'Rondje',
    type: 'Ride',
    polyline: null,
    start_date: '2026-05-01T08:00:00Z',
    distance: 42195,
    moving_time: 3600,
    elapsed_time: 3700,
    is_home_based_circular: false,
    is_commute: false,
    is_multi_day_journey: false,
    journey_id: null,
    activity_category: 'Gewone activiteit',
    start_latlng: null,
    end_latlng: null,
};

describe('activity popup', () => {
    it('escapes the activity name and type', () => {
        const html = createPopupContent({ ...base, name: '<img src=x onerror=alert(1)> & co', type: '<b>' });
        expect(html).not.toContain('<img');
        expect(html).toContain('&lt;img src=x onerror=alert(1)&gt; &amp; co');
        expect(html).toContain('<small>&lt;b&gt;</small>');
    });

    it('uses no icon font and links to the activity on Strava', () => {
        const html = createPopupContent(base);
        expect(html).not.toContain('fa-');
        expect(html).toContain('href="https://www.strava.com/activities/123"');
        expect(html).toContain('42,20 km');
    });

    it('escapeHtml covers the five special characters', () => {
        expect(escapeHtml(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&#39;');
    });

    it('formatTime keeps counting hours past a day', () => {
        expect(formatTime(59)).toBe('0:00:59');
        expect(formatTime(3661)).toBe('1:01:01');
        expect(formatTime(25 * 3600 + 5)).toBe('25:00:05');
    });
});
