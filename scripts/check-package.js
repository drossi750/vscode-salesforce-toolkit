// Fails when the files that vsce would publish include anything that must stay local (specs, tests, sources, secrets, ...).
'use strict';

const { execFileSync } = require('child_process');

const FORBIDDEN = [
    /^\.kiro\//, /^\.github\//, /^\.vscode\//, /^\.vscode-test\//, /^\.nyc_output\//, /^coverage\//,
    /^src\//, /^out\//, /^scripts\//, /^node_modules\//, /\.ts$/, /\.map$/, /(^|\/)\.env(\.|$)/, /\.vsix$/,
    /(^|\/)\.DS_Store$/, /^package-lock\.json$/, /^resources\/test\//, /^eslint\.config\.js$/, /^coverage\//
];
const REQUIRED = ['package.json', 'dist/extension.js', 'README.md', 'LICENSE'];

const output = execFileSync('npx', ['vsce', 'ls'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
// vsce prints build logs before the file list; file paths never contain spaces in this project
const files = output.split('\n').map(l => l.trim()).filter(l => l && !/\s/.test(l) && !l.startsWith('>'));

const forbidden = files.filter(f => FORBIDDEN.some(re => re.test(f)));
const missing = REQUIRED.filter(f => !files.includes(f));

if (forbidden.length > 0 || missing.length > 0) {
    forbidden.forEach(f => console.error(`FORBIDDEN in package: ${f}`));
    missing.forEach(f => console.error(`MISSING from package: ${f}`));
    process.exit(1);
}
console.log(`Package contents OK (${files.length} files).`);
