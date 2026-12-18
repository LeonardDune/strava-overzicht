import { Cloud, CloudOff, RefreshCw } from 'lucide-react';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import 'dayjs/locale/nl';
import type { DetailProgress } from '../types';
import { detailProgressLabel, detailProgressTitle } from '../lib/detailProgress';

dayjs.extend(relativeTime);
dayjs.locale('nl');

interface Props {
    online: boolean;
    syncing: boolean;
    lastSynced?: number;
    detail?: DetailProgress;
}

/** Small pill in the app bar: offline state + when the data was last synced. */
export default function SyncStatus({ online, syncing, lastSynced, detail }: Props) {
    const Icon = !online ? CloudOff : syncing ? RefreshCw : Cloud;
    const label = !online
        ? 'Offline'
        : syncing
          ? 'Synchroniseren…'
          : lastSynced
            ? `Gesynct ${dayjs(lastSynced).fromNow()}`
            : 'Niet gesynct';
    const detailLabel = online && !syncing ? detailProgressLabel(detail) : null;
    const title = [
        lastSynced ? `Laatst gesynct: ${new Date(lastSynced).toLocaleString('nl-NL')}` : null,
        detailProgressTitle(detail),
    ]
        .filter(Boolean)
        .join('\n');

    return (
        <span
            className={`sync-status${!online ? ' offline' : ''}`}
            title={title || undefined}
        >
            <Icon size={13} className={syncing ? 'spin' : undefined} />
            <span className="sync-status-label">{detailLabel ? `${label} · ${detailLabel}` : label}</span>
        </span>
    );
}
