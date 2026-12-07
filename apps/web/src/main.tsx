import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router';
import { toast, Toaster } from 'sonner';
import { AuthProvider } from './lib/auth';
import { persistOptions, queryClient } from './lib/offline';
import { isNative } from './lib/platform';
import { startNative } from './native';
import { router } from './router';
import './index.css';

// Native shells swap in the OS keystore before the first session refresh, so wait for them.
// They also ship the files themselves: no service worker there.
const ready = isNative() ? startNative(router).catch((err: unknown) => console.error('native start failed', err)) : Promise.resolve();

if (!isNative() && 'serviceWorker' in navigator && import.meta.env.PROD) {
    void import('virtual:pwa-register').then(({ registerSW }) => {
        const update = registerSW({
            onNeedRefresh() {
                toast('A new version of FairShare is ready', { duration: Infinity, action: { label: 'Reload', onClick: () => void update(true) } });
            }
        });
    });
}

void ready.then(() =>
    createRoot(document.getElementById('root')!).render(
        <StrictMode>
            <PersistQueryClientProvider
                client={queryClient}
                persistOptions={persistOptions}
                // Expenses added while offline are sent once the cache is back.
                onSuccess={() => void queryClient.resumePausedMutations()}
            >
                <AuthProvider>
                    <RouterProvider router={router} />
                    <Toaster position="top-center" richColors closeButton />
                </AuthProvider>
            </PersistQueryClientProvider>
        </StrictMode>
    )
);
