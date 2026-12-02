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
import { EventEmitter } from 'events';
import * as sinon from 'sinon';
import { URL } from 'url';
import { httpsRequest } from '../../http';

function fakeRequest(sandbox: sinon.SinonSandbox, behaviour: (res: EventEmitter & { statusCode?: number }, req: any, cb: Function) => void) {
    const https = require('https');
    return sandbox.stub(https, 'request').callsFake(((_url: any, _opts: any, cb: Function) => {
        const req: any = new EventEmitter();
        req.destroy = (err?: Error) => { if (err) { setImmediate(() => req.emit('error', err)); } };
        req.end = () => behaviour(new EventEmitter() as any, req, cb);
        return req;
    }) as any);
}

suite('httpsRequest (unit)', () => {
    let sandbox: sinon.SinonSandbox;
    setup(() => { sandbox = sinon.createSandbox(); });
    teardown(() => { sandbox.restore(); });

    test('refuses non-https URLs without opening a connection', async () => {
        const stub = fakeRequest(sandbox, () => { });
        await assert.rejects(httpsRequest(new URL('http://acme.my.salesforce.com/services/data'), { method: 'GET' }), /https/);
        assert.ok(stub.notCalled);
    });

    test('returns status code and body; forwards method, headers and timeout', async () => {
        const stub = fakeRequest(sandbox, (res, _req, cb) => {
            res.statusCode = 200;
            cb(res);
            res.emit('data', Buffer.from('{"a":'));
            res.emit('data', Buffer.from('1}'));
            res.emit('end');
        });
        const result = await httpsRequest(new URL('https://acme.my.salesforce.com/services/data'), { method: 'POST', headers: { Accept: 'application/json' }, timeoutMs: 1234 });
        assert.deepStrictEqual(result, { statusCode: 200, body: '{"a":1}' });
        const opts = stub.firstCall.args[1];
        assert.strictEqual(opts.method, 'POST');
        assert.strictEqual(opts.timeout, 1234);
        assert.deepStrictEqual(opts.headers, { Accept: 'application/json' });
        assert.strictEqual(stub.firstCall.args[0].host, 'acme.my.salesforce.com');
    });

    test('aborts when the response exceeds the size cap', async () => {
        fakeRequest(sandbox, (res, _req, cb) => {
            res.statusCode = 200;
            cb(res);
            res.emit('data', Buffer.alloc(11));
        });
        await assert.rejects(httpsRequest(new URL('https://a.salesforce.com/services/data'), { method: 'GET', maxBytes: 10 }), /too large/);
    });

    test('rejects on timeout and on connection errors', async () => {
        fakeRequest(sandbox, (_res, req) => { req.emit('timeout'); });
        await assert.rejects(httpsRequest(new URL('https://a.salesforce.com/services/data'), { method: 'GET' }), /timed out/);
        sandbox.restore();
        fakeRequest(sandbox, (_res, req) => { req.emit('error', new Error('ECONNRESET')); });
        await assert.rejects(httpsRequest(new URL('https://a.salesforce.com/services/data'), { method: 'GET' }), /ECONNRESET/);
    });
});
