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
import { buildCsp, createNonce, escapeHtml } from '../../html';

suite('html helpers (unit)', () => {
    test('escapeHtml — escapes markup and attribute breakouts', () => {
        assert.strictEqual(escapeHtml('<script>alert(1)</script>'), '&lt;script&gt;alert(1)&lt;/script&gt;');
        assert.strictEqual(escapeHtml('"><img src=x onerror=alert(1)>'), '&quot;&gt;&lt;img src=x onerror=alert(1)&gt;');
        assert.strictEqual(escapeHtml("a'b`c&d"), 'a&#39;b&#96;c&amp;d');
        assert.strictEqual(escapeHtml('</textarea><script>x</script>').includes('<'), false);
    });

    test('escapeHtml — null/undefined become empty, other types are stringified', () => {
        assert.strictEqual(escapeHtml(undefined), '');
        assert.strictEqual(escapeHtml(null), '');
        assert.strictEqual(escapeHtml(0), '0');
        assert.strictEqual(escapeHtml(false), 'false');
    });

    test('createNonce — unique, alphanumeric, long enough', () => {
        const a = createNonce(), b = createNonce();
        assert.notStrictEqual(a, b);
        assert.ok(/^[A-Za-z0-9]{16,}$/.test(a), a);
    });

    test('buildCsp — locked down, nonce-only scripts, no unsafe-inline', () => {
        const csp = buildCsp('vscode-webview://abc', 'NONCE123');
        assert.ok(csp.includes("default-src 'none'"));
        assert.ok(csp.includes("script-src 'nonce-NONCE123'"));
        assert.ok(!csp.includes('unsafe-inline'));
        assert.ok(!csp.includes('unsafe-eval'));
        assert.ok(!/script-src[^;]*\*/.test(csp));
    });
});
