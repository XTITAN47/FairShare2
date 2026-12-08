/** Where the app is running. The same web build ships inside the Windows shell. */
export type Platform = 'web' | 'windows';

declare global {
    interface Window {
        __TAURI_INTERNALS__?: unknown;
    }
}

export function getPlatform(): Platform {
    if (typeof window === 'undefined') return 'web';
    if (window.__TAURI_INTERNALS__) return 'windows';
    return 'web';
}

export const isNative = () => getPlatform() !== 'web';

/**
 * The Windows app can't rely on third-party cookies, so it keeps the refresh token
 * itself. It replaces this store with the OS keystore (see apps/desktop); the localStorage fallback keeps development simple.
 */
export interface SecretStore {
    get(): Promise<string | null>;
    set(token: string | null): Promise<void>;
}

const KEY = 'fs-refresh';
let store: SecretStore = {
    async get() {
        return localStorage.getItem(KEY);
    },
    async set(token) {
        if (token) localStorage.setItem(KEY, token);
        else localStorage.removeItem(KEY);
    }
};

export const refreshStore = {
    get: () => store.get(),
    set: (t: string | null) => store.set(t),
    use(custom: SecretStore) {
        store = custom;
    }
};

