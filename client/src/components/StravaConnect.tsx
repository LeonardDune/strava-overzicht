/**
 * Login button and attribution per Strava's API brand guidelines
 * (developers.strava.com/guidelines): orange "Connect with Strava" button,
 * 48 px high, leading to Strava's OAuth page (via our /login redirect), and
 * "Powered by Strava" kept apart from and smaller than the app's own name.
 */
const STRAVA_ORANGE = '#FC5200';

function StravaMark({ size = 20 }: { size?: number }) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M15.39 17.94l-2.09-4.12h-3.07L15.39 24l5.15-10.18h-3.08M10.22 0L3.24 13.82h4.12l2.86-5.49 2.83 5.49h4.09z" />
        </svg>
    );
}

export function ConnectWithStrava({ href = '/login' }: { href?: string }) {
    return (
        <a className="strava-connect" href={href} style={{ background: STRAVA_ORANGE }}>
            <StravaMark />
            <span>Connect with Strava</span>
        </a>
    );
}

export function PoweredByStrava() {
    return (
        <div className="strava-powered" style={{ color: STRAVA_ORANGE }}>
            Powered by Strava
        </div>
    );
}
