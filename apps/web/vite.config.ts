import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

const sharedSrc = fileURLToPath(new URL('../../packages/shared/src/', import.meta.url));

export default defineConfig({
    plugins: [
        react(),
        tailwindcss(),
        VitePWA({
            // Registered from main.tsx, and only in browsers (the Android/Windows shells ship the files locally).
            injectRegister: null,
            registerType: 'prompt',
            includeAssets: ['icon.svg', 'favicon.ico', 'apple-touch-icon-180x180.png'],
            manifest: {
                id: '/',
                name: 'FairShare',
                short_name: 'FairShare',
                description: 'Split bills with friends, flatmates and trips. Settle up over UPI.',
                start_url: '/',
                scope: '/',
                display: 'standalone',
                orientation: 'portrait',
                background_color: '#0b1210',
                theme_color: '#0f766e',
                categories: ['finance', 'productivity'],
                icons: [
                    { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
                    { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
                    { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
                    { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
                ],
                shortcuts: [{ name: 'Activity', url: '/activity', icons: [{ src: 'pwa-192x192.png', sizes: '192x192' }] }]
            },
            workbox: {
                // App shell only. API data is kept by the query cache (cleared on sign-out), never by the service worker.
                globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
                // Native-only code never runs in a browser.
                globIgnores: ['**/android-*.js', '**/windows-*.js'],
                navigateFallback: '/index.html',
                navigateFallbackDenylist: [/^\/api\//],
                cleanupOutdatedCaches: true
            }
        })
    ],
    // Use the shared package's TypeScript source directly (it is published as CommonJS for Node).
    // Subpaths ("@fairshare/shared/money") keep zod out of the first load.
    resolve: {
        alias: [
            { find: /^@fairshare\/shared$/, replacement: `${sharedSrc}index.ts` },
            { find: /^@fairshare\/shared\/(.+)$/, replacement: `${sharedSrc}$1.ts` }
        ]
    },
    server: { port: 5174, strictPort: true },
    preview: { port: 5174 },
    build: {
        target: 'es2022',
        sourcemap: true,
        rolldownOptions: {
            output: {
                // Libraries change less often than the app: separate chunks stay cached across releases.
                codeSplitting: {
                    groups: [
                        { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler|react-router)[\\/]/ },
                        { name: 'data', test: /node_modules[\\/](@tanstack|socket\.io-client|engine\.io-client|@socket\.io)/ },
                        { name: 'ui', test: /node_modules[\\/](@radix-ui|sonner|lucide-react|react-remove-scroll)/ }
                    ]
                }
            }
        }
    },
    test: {
        environment: 'jsdom',
        include: ['src/**/*.test.{ts,tsx}'],
        setupFiles: ['src/test-setup.ts']
    }
});
