import { createSyncStoragePersister } from '@tanstack/query-sync-storage-persister';
import { onlineManager, QueryClient } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { ApiError, onSessionChange, type Profile } from './api';
import { expenseApi, keys } from './queries';

/**
 * Offline support. The query cache is saved to localStorage so the app opens instantly
 * with the last data it saw (and works on a train), and an expense added offline waits
 * in the mutation queue until the connection is back. Both are wiped on sign-out.
 */

const CACHE_KEY = 'fs-cache';
const PROFILE_KEY = 'fs-profile';

export const queryClient = new QueryClient({
    defaultOptions: {
        queries: {
            staleTime: 30_000,
            // Kept long enough to be worth persisting.
            gcTime: 1000 * 60 * 60 * 24,
            // Live updates invalidate what changed; no need to refetch on every focus.
            refetchOnWindowFocus: false,
            retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2
        }
    }
});

export interface CreateExpenseVars {
    groupId: string;
    body: Record<string, unknown>;
}

// Paused mutations survive a reload only if their function can be found again by key.
queryClient.setMutationDefaults(['expense', 'create'], {
    mutationFn: ({ groupId, body }: CreateExpenseVars) => expenseApi.create(groupId, body),
    onSuccess: (_res, { groupId }) =>
        Promise.all([
            queryClient.invalidateQueries({ queryKey: ['group', groupId] }),
            queryClient.invalidateQueries({ queryKey: keys.summary }),
            queryClient.invalidateQueries({ queryKey: keys.groups }),
            queryClient.invalidateQueries({ queryKey: ['activity'] })
        ])
});

export const persister = createSyncStoragePersister({ storage: typeof window === 'undefined' ? undefined : window.localStorage, key: CACHE_KEY, throttleTime: 2000 });

export const persistOptions = {
    persister,
    maxAge: 1000 * 60 * 60 * 24 * 7,
    // Bump when the API's response shapes change so old caches are dropped.
    buster: 'v2-1'
};

/** The profile of whoever is signed in, so the app can open offline. Not a credential. */
export function cachedProfile(): Profile | null {
    try {
        const raw = localStorage.getItem(PROFILE_KEY);
        return raw ? (JSON.parse(raw) as Profile) : null;
    } catch {
        return null;
    }
}

onSessionChange((user) => {
    const previous = cachedProfile();
    if (user) {
        // A different person signed in on this device: don't show them the last one's data.
        if (previous && previous.id !== user.id) wipe();
        localStorage.setItem(PROFILE_KEY, JSON.stringify(user));
    } else {
        wipe();
    }
});

function wipe() {
    queryClient.cancelQueries();
    queryClient.clear();
    localStorage.removeItem(CACHE_KEY);
    localStorage.removeItem(PROFILE_KEY);
}

const subscribe = (cb: () => void) => onlineManager.subscribe(cb);

export function useOnline() {
    return useSyncExternalStore(subscribe, () => onlineManager.isOnline(), () => true);
}
