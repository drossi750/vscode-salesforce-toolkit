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
 * Architecture guard-rails: module boundaries, absence of import cycles and size ceilings.
 */
const srcDir = path.join(__dirname, '..', '..', '..', 'src');

function files(dir: string): string[] {
    let result: string[] = [];
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) {
            if (e.name !== 'test') { result = result.concat(files(full)); }
        } else if (e.name.endsWith('.ts')) {
            result.push(full);
        }
    }
    return result;
}

const modules = files(srcDir);
const rel = (f: string) => path.relative(srcDir, f).replace(/\\/g, '/');
const read = (f: string) => fs.readFileSync(f, 'utf8');

/** Runtime imports of a module (type-only imports are erased and do not count). */
function importsOf(file: string): string[] {
    const out: string[] = [];
    const re = /^(?:import|export)\s+(?!type\b)(?:[^'"]*?\sfrom\s+)?['"](\.[^'"]+)['"]/gm;
    let m: RegExpExecArray | null;
    while ((m = re.exec(read(file)))) {
        const target = path.resolve(path.dirname(file), m[1]);
        const resolved = [target + '.ts', path.join(target, 'index.ts')].find(fs.existsSync);
        if (resolved) { out.push(resolved); }
    }
    return out;
}

// Modules that must stay free of the VS Code API (and therefore trivially unit-testable)
const PURE = ['validators', 'redact', 'salesforceUrl', 'html', 'template', 'sfcli', 'http', 'interfaces',
    'orginfo/restService', 'orginfo/queryService', 'orginfo/releaseService', 'orginfo/aliasService', 'orginfo/sourceService', 'orginfo/orgInfoHtml'];

suite('Architecture guard-rails (unit)', () => {
    test('pure modules never import vscode or the UI layer', () => {
        const ui = ['extension', 'orginfopanel', 'resultspanel', 'cliCommands', 'orgdataprovider', 'utilities', 'context', 'logger'];
        for (const name of PURE) {
            const file = path.join(srcDir, `${name}.ts`);
            assert.ok(fs.existsSync(file), `${name}.ts listed as pure but missing`);
            assert.ok(!/from\s+['"]vscode['"]/.test(read(file)), `${name} imports vscode`);
            for (const dep of importsOf(file)) {
                assert.ok(!ui.includes(rel(dep).replace(/\.ts$/, '')), `${name} imports UI module ${rel(dep)}`);
            }
        }
    });

    test('no circular imports between modules', () => {
        const graph = new Map<string, string[]>(modules.map(f => [f, importsOf(f)]));
        const visiting: string[] = [];
        const done = new Set<string>();
        const visit = (f: string) => {
            if (done.has(f)) { return; }
            const at = visiting.indexOf(f);
            assert.strictEqual(at, -1, `import cycle: ${visiting.slice(at).concat(f).map(rel).join(' -> ')}`);
            visiting.push(f);
            (graph.get(f) || []).forEach(visit);
            visiting.pop();
            done.add(f);
        };
        modules.forEach(visit);
    });

    test('panels and commands do not depend on extension.ts', () => {
        const entry = path.join(srcDir, 'extension.ts');
        for (const f of modules.filter(m => m !== entry)) {
            assert.ok(!importsOf(f).includes(entry), `${rel(f)} imports extension.ts`);
        }
    });

    test('size ceilings: files <= 500 lines, functions <= 60 lines', () => {
        for (const f of modules) {
            const lines = read(f).split('\n');
            assert.ok(lines.length <= 500, `${rel(f)} has ${lines.length} lines`);
            lines.forEach((line, i) => {
                const m = /^(\s*)(?:export\s+)?(?:public\s+|private\s+|static\s+|async\s+)*(?:function\s+)?\w+\s*\([^)]*\)\s*(?::\s*[^{]+)?\{\s*$/.exec(line);
                if (!m || /^\s*(if|for|while|switch|catch)\b/.test(line)) { return; }
                const closing = lines.findIndex((l, j) => j > i && l === `${m[1]}}`);
                assert.ok(closing === -1 || closing - i + 1 <= 60, `${rel(f)}:${i + 1} function has ${closing - i + 1} lines`);
            });
        }
    });

    test('no explicit any in non-test code except the allow-list', () => {
        const allowed: string[] = [];
        for (const f of modules) {
            const hits = (read(f).match(/:\s*any\b|<any>|\bas any\b|any\[\]/g) || []).length;
            assert.ok(hits === 0 || allowed.includes(rel(f)), `${rel(f)} uses any ${hits}x`);
        }
    });
});
