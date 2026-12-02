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
import { raw, renderTemplate } from '../../template';

suite('renderTemplate (unit)', () => {
    test('substitutes simple and nested placeholders', () => {
        assert.strictEqual(renderTemplate('<b>${a}</b><i>${b.c}</i>', { a: 'A', b: { c: 'C' } }), '<b>A</b><i>C</i>');
    });

    test('escapes values in text and attribute positions', () => {
        const hostile = '"><img src=x onerror=alert(1)>';
        const out = renderTemplate('<input value="${alias}"><td>${alias}</td>', { alias: hostile });
        const escaped = '&quot;&gt;&lt;img src=x onerror=alert(1)&gt;';
        assert.strictEqual(out, `<input value="${escaped}"><td>${escaped}</td>`);
    });

    test('escapes a token trying to leave a textarea', () => {
        const out = renderTemplate('<textarea>${t}</textarea>', { t: '</textarea><script>alert(1)</script>' });
        assert.strictEqual(out, '<textarea>&lt;/textarea&gt;&lt;script&gt;alert(1)&lt;/script&gt;</textarea>');
    });

    test('raw() fragments are inserted as-is, everything else is escaped', () => {
        assert.strictEqual(renderTemplate('${f}|${t}', { f: raw('<b>x</b>'), t: '<b>x</b>' }), '<b>x</b>|&lt;b&gt;x&lt;/b&gt;');
    });

    test('replacement patterns in values ($&, $1, $$) are literal', () => {
        assert.strictEqual(renderTemplate('${v}', { v: '$& $1 $$ $`' }), '$&amp; $1 $$ $&#96;');
    });

    test('substituted values are not re-expanded as placeholders', () => {
        assert.strictEqual(renderTemplate('${a}', { a: '${b}', b: 'SECRET' }), '${b}');
    });

    test('missing values render as empty string; no prototype access', () => {
        assert.strictEqual(renderTemplate('[${missing}][${a.b.c}][${constructor}][${a.__proto__}][${toString}]', { a: {} }), '[][][][][]');
    });

    test('cannot execute code through placeholders', () => {
        (global as any).__pwned = false;
        const out = renderTemplate('${process.exit(1)} ${a;global.__pwned=true} ${constructor.constructor("return 1")()}', { a: 1 });
        assert.strictEqual((global as any).__pwned, false);
        assert.ok(out.includes('process.exit'), 'non-matching placeholders are left untouched');
    });
});
