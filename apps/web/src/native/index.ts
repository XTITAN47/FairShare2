import type { createBrowserRouter } from 'react-router';
import { toast } from 'sonner';
import { API_URL } from '../lib/api';
import { getPlatform } from '../lib/platform';

export type AppRouter = ReturnType<typeof createBrowserRouter>;

/**
 * Native glue for the Android (Capacitor) and Windows (Tauri) builds of the same web app.
 * Loaded lazily, so browsers never download any of it.
 */
export async function startNative(router: AppRouter) {
    const platform = getPlatform();
    if (platform === 'android') (await import('./android')).start(router);
    if (platform === 'windows') (await import('./windows')).start(router);
    void checkVersion();
}

/** Installed apps can lag behind the API; ask for an update when this build is too old. */
async function checkVersion() {
    try {
        const res = await fetch(`${API_URL}/config`);
        const { minAppVersion } = (await res.json()) as { minAppVersion: string };
        if (isOlder(APP_VERSION, minAppVersion)) {
            toast.warning('This version of FairShare is out of date. Please update the app.', { duration: Infinity });
        }
    } catch {
        // Offline: check again next launch.
    }
}

export const APP_VERSION = import.meta.env.VITE_APP_VERSION ?? '2.0.0';

export function isOlder(version: string, min: string) {
    const a = version.replace(/^v/, '').split('.').map(Number);
    const b = min.split('.').map(Number);
    for (let i = 0; i < 3; i++) {
        if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0);
    }
    return false;
}

/** Turns an https://…/join/abc link (or fairshare://join/abc) into an in-app path. */
export function pathFromLink(url: string): string | null {
    try {
        const u = new URL(url);
        const path = u.protocol === 'fairshare:' ? `/${u.host}${u.pathname}` : u.pathname;
        return /^\/(join|groups|activity|profile|reset-password|verify-email)\b/.test(path) ? path + u.search : null;
    } catch {
        return null;
    }
}
