import { invoke } from '@tauri-apps/api/core';
import { refreshStore } from '../lib/platform';

/**
 * Windows (Tauri). The refresh token goes to Windows Credential Manager through the
 * secret_* commands in apps/desktop/src-tauri/src/lib.rs.
 */
export function start() {
    refreshStore.use({
        get: () => invoke<string | null>('secret_get', { key: 'refresh-token' }),
        set: async (token) => {
            if (token) await invoke('secret_set', { key: 'refresh-token', value: token });
            else await invoke('secret_delete', { key: 'refresh-token' });
        }
    });
}
