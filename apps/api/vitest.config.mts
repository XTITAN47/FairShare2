import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// SWC keeps decorator metadata, which Nest's dependency injection needs.
export default defineConfig({
    plugins: [swc.vite({ module: { type: 'es6' } })],
    test: {
        include: ['test/**/*.test.ts'],
        testTimeout: 30000,
        hookTimeout: 60000,
        pool: 'forks',
        fileParallelism: false,
        maxWorkers: 1,
        // One reused process: each PGlite heap is large and this keeps peak memory to a single instance.
        isolate: false
    }
});
