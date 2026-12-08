import { useEffect, useRef, useState } from 'react';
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

/** "Sign in with Google" with Google's own button. */
export function GoogleButton({ onError }: { onError: (msg: string) => void }) {
    return <WebGoogleButton onError={onError} />;
}

const Divider = () => (
    <div className="my-5 flex items-center gap-3 text-xs text-subtle">
        <span className="h-px flex-1 bg-border" /> or <span className="h-px flex-1 bg-border" />
    </div>
);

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
