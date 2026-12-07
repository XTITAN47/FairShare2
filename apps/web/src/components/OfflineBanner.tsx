import { useMutationState } from '@tanstack/react-query';
import { CloudOff } from 'lucide-react';
import { useOnline } from '../lib/offline';

/** Shown while offline: the cached data is still browsable, new expenses wait in a queue. */
export function OfflineBanner() {
    const online = useOnline();
    const queued = useMutationState({ filters: { mutationKey: ['expense', 'create'], status: 'pending' } }).length;
    if (online && queued === 0) return null;
    return (
        <div role="status" className="flex items-center justify-center gap-2 bg-warn-soft px-4 py-2 text-sm text-warn">
            <CloudOff className="h-4 w-4 shrink-0" />
            {online
                ? `Sending ${queued} saved ${queued === 1 ? 'expense' : 'expenses'}…`
                : `You're offline. Showing saved data${queued ? `; ${queued} ${queued === 1 ? 'expense' : 'expenses'} will be sent when you're back` : ''}.`}
        </div>
    );
}
