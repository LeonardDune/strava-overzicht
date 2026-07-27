import type { Athlete } from '../types';

interface Props {
    athlete?: Athlete;
}

export default function Header({ athlete }: Props) {
    return (
        <header className="app-header">
            <h1>Strava Activity Map</h1>
            {athlete && (
                <div className="profile-info">
                    <img src={athlete.profile_medium} alt={`${athlete.firstname} ${athlete.lastname}`} />
                    <span>
                        {athlete.firstname} {athlete.lastname}
                    </span>
                </div>
            )}
        </header>
    );
}
