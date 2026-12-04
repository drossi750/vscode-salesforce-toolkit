// Copyright (C) 2020 Davide Rossi
// 
// This file is part of vscode-salesforce-toolkit.
// 
// vscode-salesforce-toolkit is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
// 
// vscode-salesforce-toolkit is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU General Public License for more details.
// 
// You should have received a copy of the GNU General Public License
// along with vscode-salesforce-toolkit.  If not, see <http://www.gnu.org/licenses/>.

import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';

/**
 * Guard-rail tests: they read the repository files and fail if a previously fixed class of vulnerability is reintroduced.
 */
const root = path.join(__dirname, '..', '..', '..');
const read = (...p: string[]) => fs.readFileSync(path.join(root, ...p), 'utf8');

function walk(dir: string, filter: (f: string) => boolean): string[] {
    let result: string[] = [];
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, e.name);
        result = result.concat(e.isDirectory() ? walk(full, filter) : filter(full) ? [full] : []);
    }
    return result;
}

const sourceFiles = walk(path.join(root, 'src'), f => f.endsWith('.ts') && !f.includes(`${path.sep}test${path.sep}`));
const htmlFiles = walk(path.join(root, 'resources', 'html'), f => f.endsWith('.html'));
const ownScripts = walk(path.join(root, 'resources', 'html', 'scripts'), f => f.endsWith('.js') && !f.endsWith('renderjson.js'));

suite('Static security guard-rails (unit)', () => {
    test('no shell-based child_process APIs and no eval/Function in the extension sources', () => {
        for (const f of sourceFiles) {
            const text = read(path.relative(root, f));
            assert.ok(!/\.exec\s*\(/.test(text.replace(/\.execFile\s*\(/g, '')), `${f}: use sfcli.run (execFile) instead of exec`);
            assert.ok(!/\bexecSync\s*\(|\bspawnSync\s*\(|shell\s*:\s*true/.test(text.replace(/options\.shell = true/, '')), `${f}: shell usage`);
            assert.ok(!/\beval\s*\(|new Function\s*\(/.test(text), `${f}: eval/new Function`);
        }
    });

    test('only sfcli.ts spawns processes', () => {
        const offenders = sourceFiles.filter(f => /child_process/.test(fs.readFileSync(f, 'utf8')) && path.basename(f) !== 'sfcli.ts');
        assert.deepStrictEqual(offenders, []);
    });

    test('no deprecated url.parse', () => {
        for (const f of sourceFiles) {
            assert.ok(!/\burl(Mod)?\.parse\s*\(/.test(fs.readFileSync(f, 'utf8')), `${f}: use WHATWG URL`);
        }
    });

    test('webview templates: CSP meta, nonce on every script, no inline handlers/scripts/styles', () => {
        for (const f of htmlFiles) {
            const text = fs.readFileSync(f, 'utf8');
            const name = path.basename(f);
            assert.ok(!/\son[a-z]+\s*=/i.test(text), `${name}: inline event handler`);
            assert.ok(!/\sstyle\s*=/i.test(text), `${name}: inline style attribute`);
            assert.ok(!/<style[\s>]/i.test(text), `${name}: <style> block`);
            for (const tag of text.match(/<script\b[^>]*>/gi) || []) {
                assert.ok(/\bsrc\s*=/.test(tag), `${name}: inline script`);
                assert.ok(/nonce="\$\{nonce\}"/.test(tag), `${name}: script without nonce`);
            }
            if (!name.startsWith('_')) {
                assert.ok(/http-equiv="Content-Security-Policy"\s+content="\$\{csp\}"/.test(text), `${name}: missing CSP`);
            }
        }
    });

    test('webview scripts never use innerHTML / outerHTML / insertAdjacentHTML / document.write / eval', () => {
        assert.ok(ownScripts.length >= 2);
        for (const f of ownScripts) {
            assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\s*\(|new Function/.test(fs.readFileSync(f, 'utf8')), `${path.basename(f)}`);
        }
    });

    test('the access token is never rendered into the org info template', () => {
        for (const f of htmlFiles) {
            assert.ok(!/\$\{[^}]*accessToken[^}]*\}/.test(fs.readFileSync(f, 'utf8')), path.basename(f));
        }
    });

    test('secrets are not written to the log: no direct logging of tokens or raw display output', () => {
        const panel = read('src', 'orginfopanel.ts');
        assert.ok(!/OAuth Token/.test(panel));
        assert.ok(!/User detail retrieved/.test(panel));
        assert.ok(!/Generated \$\{/.test(panel));
        for (const f of sourceFiles) {
            assert.ok(!/loggingChannel\.appendLine/.test(read(path.relative(root, f))) || path.basename(f) === 'logger.ts', `${f}: use log() from logger.ts (redacting)`);
        }
    });

    test('package.json: workspace trust declared, exact version pins, no runtime dependencies', () => {
        const pkg = JSON.parse(read('package.json'));
        assert.strictEqual(pkg.capabilities.untrustedWorkspaces.supported, false);
        assert.strictEqual(pkg.capabilities.virtualWorkspaces.supported, false);
        for (const section of ['dependencies', 'devDependencies', 'overrides']) {
            const flat = JSON.stringify(pkg[section] || {});
            const versions: string[] = flat.match(/"[^"]+":"[^"]*"/g) || [];
            for (const entry of versions) {
                const value = entry.split('":"')[1].replace(/"$/, '');
                assert.ok(/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(value), `${section}: ${entry} must be an exact version`);
            }
        }
        assert.deepStrictEqual(Object.keys(pkg.dependencies || {}), []);
    });

    test('.vscodeignore keeps local-only files out of the published package', () => {
        const ignore = read('.vscodeignore').split('\n').map(l => l.trim());
        ['.kiro/**', '.vscode-test/**', '.nyc_output/**', 'src/**', '*.vsix', '.env', 'node_modules/**'].forEach(e => assert.ok(ignore.includes(e), `${e} missing from .vscodeignore`));
    });

    test('the test scripts propagate failures (the VS Code launcher is run directly, not wrapped in mocha)', () => {
        const pkg = JSON.parse(read('package.json'));
        assert.strictEqual(pkg.scripts.test, 'node out/test/runtest.js');
        assert.ok(!/mocha/.test(read('scripts/coverage.js').split('\n').filter(l => l.includes('runtest')).join('')), 'coverage must run the launcher directly');
    });
});
