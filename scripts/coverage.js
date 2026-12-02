// Runs the whole test suite (it includes the pure unit tests) with V8 coverage and enforces the thresholds.
// Usage: npm run coverage   -> text summary on screen, lcov + json-summary in coverage/ (gitignored, not published)
'use strict';

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const coverageDir = path.join(root, 'coverage');
const rawDir = path.join(coverageDir, 'raw');
const bin = (...parts) => path.join(root, 'node_modules', ...parts);
const run = (args, env) => execFileSync(process.execPath, args, { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } });

const THRESHOLDS = { lines: 90, branches: 85, functions: 90 };

fs.rmSync(coverageDir, { recursive: true, force: true });
fs.mkdirSync(rawDir, { recursive: true });

run([bin('typescript', 'bin', 'tsc'), '-p', './']);
// the VS Code test host inherits NODE_V8_COVERAGE, so extension code and webview scripts are both recorded
run([bin('mocha', 'bin', 'mocha.js'), 'out/test/runtest.js', '--ui', 'tdd'], { NODE_V8_COVERAGE: rawDir });

run([
    bin('c8', 'bin', 'c8.js'), 'report',
    '--temp-directory', rawDir, '--reports-dir', coverageDir,
    '--include', 'out/**', '--include', 'resources/html/scripts/**',
    '--exclude', 'out/test/**', '--exclude', 'resources/html/scripts/renderjson.js',
    '--reporter', 'text', '--reporter', 'lcov', '--reporter', 'json-summary',
    '--check-coverage', '--lines', String(THRESHOLDS.lines), '--branches', String(THRESHOLDS.branches), '--functions', String(THRESHOLDS.functions)
]);
