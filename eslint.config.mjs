// Lint config for the TypeScript workspaces (apps/*, packages/*).
// The legacy client/ and server/ folders keep their own setup.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

export default tseslint.config(
    { ignores: ['**/dist/**', '**/node_modules/**', 'client/**', 'server/**', '**/generated/**', '**/src-tauri/**', '**/android/**', '**/dev-dist/**'] },
    js.configs.recommended,
    ...tseslint.configs.recommended,
    {
        languageOptions: { globals: { ...globals.node, ...globals.browser } },
        rules: {
            '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
            '@typescript-eslint/consistent-type-imports': 'off'
        }
    }
);
