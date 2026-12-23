import { Moon, Sun, Download, LogOut } from 'lucide-react';
import type { Athlete, DetailProgress } from '../types';
import SyncStatus from './SyncStatus';
// Imported (not /icon.svg) so the build gives it a hashed name: a browser or
// proxy can never keep showing an old logo after a deploy.
import logoUrl from '../assets/logo.svg';

interface Props {
    athlete?: Athlete;
    theme: 'light' | 'dark';
    onToggleTheme: () => void;
    onLogout: () => void;
    canInstall: boolean;
    onInstall: () => void;
    online: boolean;
    syncing: boolean;
    lastSynced?: number;
    detail?: DetailProgress;
}

export default function AppBar({
    athlete,
    theme,
    onToggleTheme,
    onLogout,
    canInstall,
    onInstall,
    online,
    syncing,
    lastSynced,
    detail,
}: Props) {
    return (
        <header className="appbar glass">
            <div className="appbar-brand">
                <img src={logoUrl} alt="" className="appbar-logo" width={26} height={26} />
                <span className="appbar-title">Zwerfkaart</span>
                <SyncStatus online={online} syncing={syncing} lastSynced={lastSynced} detail={detail} />
            </div>

            <div className="appbar-actions">
                {canInstall && (
                    <button className="icon-btn" onClick={onInstall} title="Installeer app" aria-label="Installeer app">
                        <Download size={18} />
                        <span className="icon-btn-label">Installeer</span>
                    </button>
                )}
                <button
                    className="icon-btn"
                    onClick={onToggleTheme}
                    title={theme === 'dark' ? 'Lichte modus' : 'Donkere modus'}
                    aria-label="Wissel thema"
                >
                    {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
                </button>
                {athlete && (
                    <div className="appbar-profile" title={`${athlete.firstname} ${athlete.lastname}`}>
                        <img src={athlete.profile_medium} alt="" />
                        <span className="appbar-name">{athlete.firstname}</span>
                    </div>
                )}
                <button className="icon-btn" onClick={onLogout} title="Log out" aria-label="Log out">
                    <LogOut size={18} />
                </button>
            </div>
        </header>
    );
}
