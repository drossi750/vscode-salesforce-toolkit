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
import { resolveRestUrl } from '../../salesforceUrl';

const INSTANCE = 'https://acme.my.salesforce.com';

suite('resolveRestUrl (unit)', () => {
    test('accepts /services/ paths on the instance origin', () => {
        const r = resolveRestUrl(INSTANCE, '/services/data/v60.0/sobjects?x=1');
        assert.ok(r.ok);
        if (r.ok) {
            assert.strictEqual(r.url.origin, INSTANCE);
            assert.strictEqual(r.url.pathname, '/services/data/v60.0/sobjects');
            assert.strictEqual(r.url.search, '?x=1');
        }
        assert.ok(resolveRestUrl(INSTANCE + '/', '/services/data').ok);
    });

    test('rejects token exfiltration attempts (host confusion)', () => {
        [
            '@evil.example/services/data', '.evil.example', '//evil.example/services/data', '///evil.example/services/data',
            '\\\\evil.example\\services', '/\\evil.example/services/', 'https://evil.example/services/data',
            'evil.example/services/data', '/services/data@evil.example', ':443@evil.example/services/'
        ].forEach(p => {
            const r = resolveRestUrl(INSTANCE, p);
            if (r.ok) {
                assert.strictEqual(r.url.origin, INSTANCE, `origin changed for ${p}`);
                assert.ok(r.url.pathname.startsWith('/services/'), p);
                assert.strictEqual(r.url.username, '', p);
            }
        });
        // the plain host-confusion payloads must be refused outright
        ['@evil.example/x', '.evil.example', '//evil.example/services/data', 'https://evil.example/services/data', '\\\\evil.example\\x']
            .forEach(p => assert.ok(!resolveRestUrl(INSTANCE, p).ok, p));
    });

    test('rejects traversal out of /services/, control characters, whitespace and non-strings', () => {
        ['/services/../secur/frontdoor.jsp', '/services/%2e%2e/secur/x', '/other/path', '/', '/services', '/services/data\r\nX-Evil: 1', '/services/data x', '', undefined, null, 5, {}]
            .forEach(p => assert.ok(!resolveRestUrl(INSTANCE, p as any).ok, String(p)));
    });

    test('rejects non-https, credentials and invalid instance URLs', () => {
        ['http://acme.my.salesforce.com', 'ftp://x', 'https://user:pw@acme.my.salesforce.com', 'not a url', '', undefined, null]
            .forEach(i => assert.ok(!resolveRestUrl(i as any, '/services/data').ok, String(i)));
    });

    test('rejects oversized paths', () => {
        assert.ok(!resolveRestUrl(INSTANCE, '/services/' + 'a'.repeat(3000)).ok);
    });
});
