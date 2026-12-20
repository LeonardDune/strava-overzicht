/**
 * Login button and attribution per Strava's API brand guidelines
 * (developers.strava.com/guidelines). The images in /strava are Strava's own
 * files, unchanged: the orange "Connect with Strava" button (48 px high) and
 * the "Powered by Strava" logo, kept apart from and smaller than our own name.
 * /login redirects to Strava's OAuth page.
 */
export function ConnectWithStrava({ href = '/login' }: { href?: string }) {
    return (
        <a className="strava-connect" href={href}>
            <img src="/strava/connect-with-strava-orange.svg" alt="Connect with Strava" width={237} height={48} />
        </a>
    );
}

export function PoweredByStrava({ theme }: { theme: 'light' | 'dark' }) {
    const src = theme === 'dark' ? '/strava/powered-by-strava-white.svg' : '/strava/powered-by-strava-orange.svg';
    return <img className="strava-powered" src={src} alt="Powered by Strava" width={146} height={15} />;
}
