import type { createBrowserRouter } from 'react-router';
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
