import { toast } from 'sonner';
import { getPlatform, isNative, refreshStore } from './platform';

/**
 * The free hosting plan puts the API to sleep when nobody uses it, and the first request then
 * takes up to a minute. Say so once instead of leaving people staring at a spinner.
 */
let wakingShown = false;
function fetchWithNotice(input: string, init: RequestInit) {
    const timer = setTimeout(() => {
        if (wakingShown) return;
        wakingShown = true;
        toast.loading('Waking up the server. The first visit after a while can take up to a minute.', { id: 'waking', duration: 60_000 });
    }, 4000);
    return fetch(input, init).finally(() => {
        clearTimeout(timer);
        if (wakingShown) toast.dismiss('waking');
    });
}

/**
 * Where people open shared links. Built apps always use the public site: the Windows app's own
 * address (tauri.localhost) and one-off Vercel deployment addresses don't work for anyone else.
 */
export const PUBLIC_URL = (import.meta.env.VITE_PUBLIC_URL || (import.meta.env.PROD ? 'https://fair-share2.vercel.app' : window.location.origin)).replace(/\/+$/, '');

export const API_URL = apiBase(import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api/v1');

/** Accepts the API's address with or without the /api/v1 path (a common deploy mistake). */
export function apiBase(url: string) {
    const base = url.trim().replace(/\/+$/, '');
    return /\/api\/v\d+$/.test(base) ? base : `${base}/api/v1`;
}

export class ApiError extends Error {
    constructor(
        readonly status: number,
        readonly code: string,
        message: string,
        readonly details: Record<string, unknown> = {}
    ) {
        super(message);
    }
}

export interface Profile {
    id: string;
    name: string;
    email: string | null;
    emailVerifiedAt: string | null;
    phone: string | null;
    phoneVerifiedAt: string | null;
    avatarUrl: string | null;
    upiId: string | null;
    paymentQrUrl: string | null;
    defaultCurrency: string;
    role: 'USER' | 'ADMIN';
    hasPassword: boolean;
    hasGoogle: boolean;
    createdAt: string;
}

export interface AuthResponse {
    accessToken: string;
    expiresIn: number;
    refreshToken?: string;
    isNewUser?: boolean;
    user: Profile;
}

let accessToken: string | null = null;
let refreshing: Promise<AuthResponse | null> | null = null;
const listeners = new Set<(user: Profile | null) => void>();

/** AuthProvider subscribes so a failed refresh anywhere signs the UI out. */
export function onSessionChange(fn: (user: Profile | null) => void) {
    listeners.add(fn);
    return () => {
        listeners.delete(fn);
    };
}

export const getAccessToken = () => accessToken;

export async function acceptSession(res: AuthResponse) {
    accessToken = res.accessToken;
    if (res.refreshToken) await refreshStore.set(res.refreshToken);
    listeners.forEach((l) => l(res.user));
    return res;
}

export async function clearSession() {
    accessToken = null;
    await refreshStore.set(null);
    listeners.forEach((l) => l(null));
}

function clientHeaders(): Record<string, string> {
    const p = getPlatform();
    return p === 'web' ? {} : { 'X-FairShare-Client': p };
}

async function parse(res: Response) {
    const text = await res.text();
    const body = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    if (!res.ok) {
        const { code, message, ...rest } = body as { code?: string; message?: string | string[] };
        const msg = Array.isArray(message) ? message.join(', ') : message;
        throw new ApiError(res.status, code ?? `HTTP_${res.status}`, msg ?? 'Something went wrong', rest);
    }
    return body;
}

/** Exchanges the refresh token (cookie on web, stored token on native) for a new access token. */
export function refreshSession(): Promise<AuthResponse | null> {
    refreshing ??= (async () => {
        try {
            const stored = isNative() ? await refreshStore.get() : null;
            if (isNative() && !stored) return null;
            const res = await fetchWithNotice(`${API_URL}/auth/refresh`, {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json', ...clientHeaders() },
                body: JSON.stringify(stored ? { refreshToken: stored } : {})
            });
            if (res.status === 409) {
                // Another tab refreshed at the same moment; its cookie is already newer, so try once more.
                await new Promise((r) => setTimeout(r, 300));
                const retry = await fetch(`${API_URL}/auth/refresh`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', ...clientHeaders() }, body: '{}' });
                if (!retry.ok) return null;
                return acceptSession((await parse(retry)) as unknown as AuthResponse);
            }
            if (!res.ok) {
                if (res.status === 401) await clearSession();
                return null;
            }
            return acceptSession((await parse(res)) as unknown as AuthResponse);
        } catch {
            return null;
        } finally {
            setTimeout(() => (refreshing = null), 0);
        }
    })();
    return refreshing;
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export async function api<T = unknown>(path: string, opts: { method?: Method; body?: unknown; auth?: boolean } = {}): Promise<T> {
    const send = () =>
        fetchWithNotice(`${API_URL}${path}`, {
            method: opts.method ?? (opts.body === undefined ? 'GET' : 'POST'),
            credentials: 'include',
            headers: {
                ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
                ...(accessToken && opts.auth !== false ? { Authorization: `Bearer ${accessToken}` } : {}),
                ...clientHeaders()
            },
            body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined
        });

    let res: Response;
    try {
        res = await send();
    } catch {
        throw new ApiError(0, 'OFFLINE', "Can't reach FairShare. Check your connection.");
    }
    if (res.status === 401 && opts.auth !== false) {
        const renewed = await refreshSession();
        if (renewed) res = await send();
    }
    return (await parse(res)) as T;
}

export const get = <T>(path: string) => api<T>(path);
export const post = <T>(path: string, body: unknown = {}) => api<T>(path, { method: 'POST', body });
export const put = <T>(path: string, body: unknown) => api<T>(path, { method: 'PUT', body });
export const patch = <T>(path: string, body: unknown) => api<T>(path, { method: 'PATCH', body });
export const del = <T>(path: string) => api<T>(path, { method: 'DELETE' });

/** Human message for any thrown value. */
export function errorMessage(err: unknown) {
    if (err instanceof ApiError) {
        const issues = err.details.issues as { message: string }[] | undefined;
        return issues?.[0]?.message ?? err.message;
    }
    return 'Something went wrong. Please try again.';
}
