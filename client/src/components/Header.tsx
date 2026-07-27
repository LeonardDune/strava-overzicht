import type { Athlete } from '../types';

interface Props {
    athlete?: Athlete;
    onLogout: () => void;
}

export default function Header({ athlete, onLogout }: Props) {
    return (
        <header className="app-header">
            <h1>Strava Activity Map</h1>
            <div className="header-right">
                {athlete && (
                    <div className="profile-info">
                        <img src={athlete.profile_medium} alt={`${athlete.firstname} ${athlete.lastname}`} />
                        <span>
                            {athlete.firstname} {athlete.lastname}
                        </span>
                    </div>
                )}
                <button className="logout-btn" onClick={onLogout}>
                    Log out
                </button>
            </div>
        </header>
    );
}
