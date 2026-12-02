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
import { redactSecrets } from '../../redact';

suite('redactSecrets (unit)', () => {
    const SESSION = '00D5g000001AbCdEFG!AQEAQabcdefghijklmnopqrstuvwxyz0123456789.abc_DEF';

    test('masks JSON secret fields', () => {
        const text = JSON.stringify({ result: { accessToken: SESSION, refreshToken: 'REFRESH123', sfdxAuthUrl: 'force://PlatformCLI::x@y.com', username: 'u@x.com' } });
        const out = redactSecrets(text);
        assert.ok(!out.includes(SESSION));
        assert.ok(!out.includes('REFRESH123'));
        assert.ok(!out.includes('PlatformCLI'));
        assert.ok(out.includes('u@x.com'), 'non secret data is preserved');
    });

    test('masks frontdoor sid, Authorization values and raw session ids', () => {
        assert.ok(!redactSecrets(`https://x.my.salesforce.com/secur/frontdoor.jsp?sid=${SESSION}&x=1`).includes(SESSION));
        assert.ok(redactSecrets(`https://x.my.salesforce.com/secur/frontdoor.jsp?sid=${SESSION}&x=1`).includes('&x=1'));
        assert.ok(!redactSecrets(`Authorization: OAuth ${SESSION}`).includes(SESSION));
        assert.ok(!redactSecrets('Authorization: Bearer abcdefghijklmnop1234').includes('abcdefghijklmnop1234'));
        assert.ok(!redactSecrets(`OAuth Token: '${SESSION}`).includes(SESSION));
        assert.ok(!redactSecrets(`token is ${SESSION} ok`).includes(SESSION));
    });

    test('leaves ordinary text untouched and tolerates non-strings', () => {
        assert.strictEqual(redactSecrets('sf org list --json'), 'sf org list --json');
        assert.strictEqual(redactSecrets(''), '');
        assert.strictEqual(redactSecrets(undefined as any), undefined);
    });
});
