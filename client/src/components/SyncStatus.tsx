import { Cloud, CloudOff, RefreshCw } from 'lucide-react';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import 'dayjs/locale/nl';

dayjs.extend(relativeTime);
dayjs.locale('nl');

interface Props {
    online: boolean;
    syncing: boolean;
    lastSynced?: number;
}

/** Small pill in the app bar: offline state + when the data was last synced. */
export default function SyncStatus({ online, syncing, lastSynced }: Props) {
    const Icon = !online ? CloudOff : syncing ? RefreshCw : Cloud;
    const label = !online
        ? 'Offline'
        : syncing
          ? 'Synchroniseren…'
          : lastSynced
            ? `Gesynct ${dayjs(lastSynced).fromNow()}`
            : 'Niet gesynct';

    return (
        <span
            className={`sync-status${!online ? ' offline' : ''}`}
            title={lastSynced ? `Laatst gesynct: ${new Date(lastSynced).toLocaleString('nl-NL')}` : undefined}
        >
            <Icon size={13} className={syncing ? 'spin' : undefined} />
            <span className="sync-status-label">{label}</span>
        </span>
    );
}
