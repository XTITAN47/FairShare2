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

if (isNative()) {
    // The Android and Windows shells ship the files themselves; no service worker there.
    void startNative(router);
} else if ('serviceWorker' in navigator && import.meta.env.PROD) {
    void import('virtual:pwa-register').then(({ registerSW }) => {
        const update = registerSW({
            onNeedRefresh() {
                toast('A new version of FairShare is ready', { duration: Infinity, action: { label: 'Reload', onClick: () => void update(true) } });
            }
        });
    });
}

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
);
