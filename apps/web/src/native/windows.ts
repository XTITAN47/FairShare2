import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { refreshStore } from '../lib/platform';
import { pathFromLink, type AppRouter } from './index';

/**
 * Windows (Tauri). The refresh token goes to Windows Credential Manager through the
 * secret_* commands in apps/desktop/src-tauri/src/lib.rs.
 */
export function start(router: AppRouter) {
    refreshStore.use({
        get: () => invoke<string | null>('secret_get', { key: 'refresh-token' }),
        set: async (token) => {
            if (token) await invoke('secret_set', { key: 'refresh-token', value: token });
            else await invoke('secret_delete', { key: 'refresh-token' });
        }
    });

    // fairshare://join/<token> links: the one the app started with, then any while it is open.
    const open = (url: string | null) => {
        const path = url && pathFromLink(url);
        if (path) void router.navigate(path);
    };
    void invoke<string | null>('launch_link').then(open);
    void listen<string>('deep-link', (e) => open(e.payload));
}
