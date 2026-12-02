// Minimal, security-minded ruleset. `npm run lint` is part of release:check and CI.
'use strict';

const js = require('@eslint/js');
const tseslint = require('typescript-eslint');

const nodeGlobals = { require: 'readonly', module: 'writable', process: 'readonly', __dirname: 'readonly', console: 'readonly' };
const browserGlobals = { window: 'readonly', document: 'readonly', acquireVsCodeApi: 'readonly', renderjson: 'readonly' };

module.exports = tseslint.config(
    { ignores: ['out/**', 'dist/**', 'coverage/**', 'node_modules/**', '.vscode-test/**', '.kiro/**', 'resources/html/scripts/renderjson.js'] },
    js.configs.recommended,
    ...tseslint.configs.recommended,
    {
        rules: {
            'eqeqeq': 'error',
            'no-eval': 'error',
            'no-implied-eval': 'error',
            'no-new-func': 'error',
            'no-throw-literal': 'error',
            '@typescript-eslint/no-explicit-any': 'error',
            '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
            // Only sfcli.ts may start processes (always without a shell)
            'no-restricted-imports': ['error', { paths: [{ name: 'child_process', message: 'Use sfcli.run' }] }],
            'no-restricted-syntax': ['error', { selector: "CallExpression[callee.name='require'][arguments.0.value='child_process']", message: 'Use sfcli.run' }]
        }
    },
    {
        // the two lazy requires exist so tests can stub the node modules
        files: ['src/sfcli.ts', 'src/http.ts'],
        rules: { '@typescript-eslint/no-require-imports': 'off', 'no-restricted-syntax': 'off', 'no-restricted-imports': 'off' }
    },
    {
        files: ['src/test/**/*.ts'],
        rules: {
            '@typescript-eslint/no-explicit-any': 'off', '@typescript-eslint/no-unsafe-function-type': 'off', '@typescript-eslint/no-require-imports': 'off', '@typescript-eslint/no-unused-expressions': 'off',
            'no-restricted-syntax': 'off', 'no-restricted-imports': 'off', 'no-throw-literal': 'off'
        }
    },
    {
        files: ['resources/html/scripts/*.js'],
        languageOptions: { sourceType: 'script', globals: browserGlobals }
    },
    {
        files: ['scripts/*.js', 'eslint.config.js', 'webpack.config.js'],
        languageOptions: { sourceType: 'commonjs', globals: nodeGlobals },
        rules: { '@typescript-eslint/no-require-imports': 'off', 'no-restricted-syntax': 'off' }
    }
);
