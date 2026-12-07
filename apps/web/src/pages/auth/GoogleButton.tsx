import { useEffect, useRef, useState } from 'react';
import { Button } from '../../components/ui/button';
import { post, type AuthResponse } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { getPlatform } from '../../lib/platform';

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID;

declare global {
    interface Window {
        google?: {
            accounts: {
                id: {
                    initialize(opts: { client_id: string; callback: (r: { credential: string }) => void; ux_mode?: string }): void;
                    renderButton(el: HTMLElement, opts: Record<string, unknown>): void;
                };
            };
        };
    }
}

let scriptPromise: Promise<void> | null = null;
function loadScript() {
    scriptPromise ??= new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'https://accounts.google.com/gsi/client';
        s.async = true;
        s.onload = () => resolve();
        s.onerror = () => reject(new Error('Google script failed'));
        document.head.appendChild(s);
    });
    return scriptPromise;
}

/** "Sign in with Google": Google's button on the web, the native account picker on Android. */
export function GoogleButton({ onError }: { onError: (msg: string) => void }) {
    if (getPlatform() === 'android') return CLIENT_ID ? <NativeGoogleButton clientId={CLIENT_ID} onError={onError} /> : null;
    return <WebGoogleButton onError={onError} />;
}

const GoogleG = () => (
    <svg viewBox="0 0 48 48" className="h-5 w-5" aria-hidden>
        <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.6l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.8 6C12.3 13.6 17.6 9.5 24 9.5z" />
        <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17.1z" />
        <path fill="#FBBC05" d="M10.4 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.2.8-4.7l-7.8-6C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.7l7.8-6z" />
        <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.4 0-11.7-4.1-13.6-9.8l-7.8 6C6.6 42.6 14.6 48 24 48z" />
    </svg>
);

const Divider = () => (
    <div className="my-5 flex items-center gap-3 text-xs text-subtle">
        <span className="h-px flex-1 bg-border" /> or <span className="h-px flex-1 bg-border" />
    </div>
);

function NativeGoogleButton({ clientId, onError }: { clientId: string; onError: (msg: string) => void }) {
    const { signIn } = useAuth();
    const [busy, setBusy] = useState(false);
    async function go() {
        setBusy(true);
        try {
            const { googleIdToken } = await import('../../native/android');
            const idToken = await googleIdToken(clientId);
            if (idToken) await signIn(await post<AuthResponse>('/auth/google', { idToken }));
        } catch (err) {
            if ((err as { code?: string }).code !== 'USER_CANCELLED') onError((err as Error).message);
        } finally {
            setBusy(false);
        }
    }
    return (
        <>
            <Button type="button" variant="outline" block size="lg" loading={busy} onClick={() => void go()}>
                <GoogleG /> Continue with Google
            </Button>
            <Divider />
        </>
    );
}

/** Windows (WebView2) has no Google button: Google blocks sign-in from embedded browsers. */
function WebGoogleButton({ onError }: { onError: (msg: string) => void }) {
    const ref = useRef<HTMLDivElement>(null);
    const { signIn } = useAuth();
    const [ready, setReady] = useState(false);

    useEffect(() => {
        if (!CLIENT_ID || getPlatform() !== 'web') return;
        let cancelled = false;
        loadScript()
            .then(() => {
                if (cancelled || !ref.current || !window.google) return;
                window.google.accounts.id.initialize({
                    client_id: CLIENT_ID,
                    callback: async ({ credential }) => {
                        try {
                            await signIn(await post<AuthResponse>('/auth/google', { idToken: credential }));
                        } catch (err) {
                            onError((err as Error).message);
                        }
                    }
                });
                const dark = document.documentElement.classList.contains('dark');
                window.google.accounts.id.renderButton(ref.current, {
                    theme: dark ? 'filled_black' : 'outline',
                    size: 'large',
                    shape: 'pill',
                    width: ref.current.offsetWidth || 320,
                    text: 'continue_with'
                });
                setReady(true);
            })
            .catch(() => undefined);
        return () => {
            cancelled = true;
        };
    }, [signIn, onError]);

    if (!CLIENT_ID || getPlatform() !== 'web') return null;
    return (
        <>
            <div ref={ref} className="flex min-h-11 w-full justify-center" aria-busy={!ready} />
            <Divider />
        </>
    );
}
