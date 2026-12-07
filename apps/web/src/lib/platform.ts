/** Where the app is running. The same web build ships inside the Android and Windows shells. */
export type Platform = 'web' | 'android' | 'windows';

declare global {
    interface Window {
        Capacitor?: { getPlatform(): string; isNativePlatform(): boolean };
        __TAURI_INTERNALS__?: unknown;
    }
}

export function getPlatform(): Platform {
    if (typeof window === 'undefined') return 'web';
    if (window.Capacitor?.isNativePlatform()) return 'android';
    if (window.__TAURI_INTERNALS__) return 'windows';
    return 'web';
}

export const isNative = () => getPlatform() !== 'web';

/**
 * Native shells can't rely on third-party cookies, so they keep the refresh token
 * themselves. The shells replace this store with the OS keystore (see apps/mobile and
 * apps/desktop); the localStorage fallback keeps development simple.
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

/** Run (and awaited) by signOut before the session ends, e.g. to unregister push. */
export const beforeSignOut = new Set<() => Promise<void>>();
