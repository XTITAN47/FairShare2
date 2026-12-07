import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const sharedSrc = fileURLToPath(new URL('../../packages/shared/src/', import.meta.url));

export default defineConfig({
    plugins: [react(), tailwindcss()],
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
