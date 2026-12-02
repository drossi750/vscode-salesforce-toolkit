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
import { prepareRestCall, sendRestCall } from '../../orginfo/restService';
import { prepareQuery, queryArgs, MAX_QUERY_LIMIT } from '../../orginfo/queryService';
import { fetchLatestRelease } from '../../orginfo/releaseService';
import { replaceAlias, setAliasArgs, unsetAliasArgs } from '../../orginfo/aliasService';
import { deployArgs, isOverwrite, retrieveArgs } from '../../orginfo/sourceService';

const INSTANCE = 'https://acme.my.salesforce.com';

function respondWith(sandbox: sinon.SinonSandbox, status: number, body: string) {
    return sandbox.stub(require('https'), 'request').callsFake(((_u: any, _o: any, cb: Function) => {
        const req: any = new EventEmitter();
        req.destroy = () => { };
        req.end = () => { const res: any = new EventEmitter(); res.statusCode = status; cb(res); if (body) { res.emit('data', Buffer.from(body)); } res.emit('end'); };
        return req;
    }) as any);
}

suite('Org info services (unit)', () => {
    let sandbox: sinon.SinonSandbox;
    setup(() => { sandbox = sinon.createSandbox(); });
    teardown(() => { sandbox.restore(); });

    // ------------------------------------------------------------------ rest
    test('prepareRestCall — accepts a valid call and keeps the body only for POST/PUT/PATCH', () => {
        const post = prepareRestCall(INSTANCE, { method: 'POST', url: '/services/data/v60.0/sobjects/Account', body: '{"a":1}' });
        assert.ok(post.ok);
        if (post.ok) {
            assert.strictEqual(post.method, 'POST');
            assert.strictEqual(post.url.href, `${INSTANCE}/services/data/v60.0/sobjects/Account`);
            assert.strictEqual(post.body, '{"a":1}');
        }
        const get = prepareRestCall(INSTANCE, { method: 'GET', url: '/services/data', body: '{"ignored":1}' });
        assert.ok(get.ok && get.body === undefined);
    });

    test('prepareRestCall — rejects bad method, url and body with a reason', () => {
        const cases: Array<Record<string, unknown>> = [
            { method: 'TRACE', url: '/services/data' }, { method: undefined, url: '/services/data' },
            { method: 'GET', url: '@evil.example/x' }, { method: 'GET', url: '/other' }, { method: 'GET' },
            { method: 'POST', url: '/services/data', body: '{bad' }
        ];
        for (const c of cases) {
            const r = prepareRestCall(INSTANCE, c);
            assert.ok(!r.ok && r.reason.length > 0, JSON.stringify(c));
        }
        assert.ok(!prepareRestCall('http://acme.my.salesforce.com', { method: 'GET', url: '/services/data' }).ok);
    });

    test('sendRestCall — JSON, empty and non JSON responses', async () => {
        const call = { method: 'GET', url: new URL(`${INSTANCE}/services/data`), body: undefined };
        respondWith(sandbox, 200, '{"ok":true}');
        assert.deepStrictEqual(await sendRestCall(call, 'T'), { body: { ok: true } });
        sandbox.restore();
        respondWith(sandbox, 204, '');
        assert.deepStrictEqual(await sendRestCall(call, 'T'), { body: { statusCode: 204 } });
        sandbox.restore();
        respondWith(sandbox, 502, '<html>' + 'x'.repeat(5000));
        const bad = await sendRestCall(call, 'T');
        assert.ok('error' in bad && bad.error.includes('HTTP 502') && bad.error.length < 2200);
    });

    test('sendRestCall — sends the token only in the Authorization header', async () => {
        const stub = respondWith(sandbox, 200, '{}');
        await sendRestCall({ method: 'POST', url: new URL(`${INSTANCE}/services/data/v60.0/x`), body: '{"a":1}' }, 'TOKEN123');
        const [url, options] = stub.firstCall.args;
        assert.strictEqual(String(url.href).includes('TOKEN123'), false);
        assert.strictEqual(options.headers.Authorization, 'OAuth TOKEN123');
        assert.strictEqual(options.method, 'POST');
    });

    // ------------------------------------------------------------------ query
    test('prepareQuery / queryArgs — valid input becomes a single -q argument', () => {
        const q = prepareQuery({ soql: ' SELECT Id FROM Account ', limit: '10', format: 'csv' });
        assert.ok(q.ok);
        if (q.ok) {
            assert.deepStrictEqual(queryArgs('u@x.com', q), ['data', 'query', '-o', 'u@x.com', '-q', 'SELECT Id FROM Account LIMIT 10', '-r', 'csv']);
        }
    });

    test('prepareQuery — each invalid field has its own message', () => {
        const reasons = [
            prepareQuery({ soql: 'DELETE', limit: '1', format: 'json' }), prepareQuery({ soql: 'SELECT Id', limit: String(MAX_QUERY_LIMIT + 1), format: 'json' }),
            prepareQuery({ soql: 'SELECT Id', limit: '1', format: 'xml' })
        ].map(r => (r.ok ? '' : r.reason));
        assert.strictEqual(new Set(reasons).size, 3);
        reasons.forEach(r => assert.ok(r.length > 0));
    });

    // ------------------------------------------------------------------ release
    test('fetchLatestRelease — picks the highest numeric version', async () => {
        respondWith(sandbox, 200, JSON.stringify([{ label: 'A', version: '9.0', url: '/u9' }, { label: 'B', version: '60.0', url: '/u60' }, { label: 'C', version: '59.0', url: '/u59' }]));
        assert.deepStrictEqual(await fetchLatestRelease(INSTANCE), { release: 'B', apiVersion: '60.0', restUrl: '/u60' });
    });

    test('fetchLatestRelease — rejects non https, bad status, bad JSON and empty lists', async () => {
        await assert.rejects(fetchLatestRelease('http://acme.my.salesforce.com'), /https/);
        for (const [status, body] of [[500, '[]'], [200, 'nope'], [200, '[]'], [200, '{"a":1}']] as Array<[number, string]>) {
            respondWith(sandbox, status, body);
            await assert.rejects(fetchLatestRelease(INSTANCE), /Unexpected response/, `${status} ${body}`);
            sandbox.restore();
        }
    });

    // ------------------------------------------------------------------ alias
    test('alias args', () => {
        assert.deepStrictEqual(unsetAliasArgs('old'), ['alias', 'unset', 'old']);
        assert.deepStrictEqual(setAliasArgs('new', 'u@x.com'), ['alias', 'set', 'new=u@x.com']);
    });

    test('replaceAlias — unsets the old alias first, sets the new one, logs each command', async () => {
        const calls: string[][] = [];
        sandbox.stub(require('child_process'), 'execFile').callsFake((...a: any[]) => { calls.push(a[1]); a[a.length - 1](null, '', ''); });
        const logged: string[][] = [];
        assert.deepStrictEqual(await replaceAlias('old', 'fresh', 'u@x.com', '/tmp', a => logged.push(a)), { ok: true });
        assert.deepStrictEqual(calls, [['alias', 'unset', 'old'], ['alias', 'set', 'fresh=u@x.com']]);
        assert.deepStrictEqual(logged, calls);
    });

    test('replaceAlias — no old alias, option-like old alias, and failure stages', async () => {
        const calls: string[][] = [];
        const exec = sandbox.stub(require('child_process'), 'execFile').callsFake((...a: any[]) => { calls.push(a[1]); a[a.length - 1](null, '', ''); });
        await replaceAlias(undefined, 'a', 'u@x.com', '', () => { });
        await replaceAlias('-rf', 'a', 'u@x.com', '', () => { });
        assert.deepStrictEqual(calls, [['alias', 'set', 'a=u@x.com'], ['alias', 'set', 'a=u@x.com']], 'unset is skipped');
        exec.callsFake((...a: any[]) => { calls.push(a[1]); a[a.length - 1](new Error('x'), '', 'denied'); });
        calls.length = 0;
        const unsetFails = await replaceAlias('old', 'a', 'u@x.com', '', () => { });
        assert.ok(!unsetFails.ok && unsetFails.stage === 'unset');
        assert.strictEqual(calls.length, 1, 'set is not attempted after a failed unset');
        const setFails = await replaceAlias(undefined, 'a', 'u@x.com', '', () => { });
        assert.ok(!setFails.ok && setFails.stage === 'set' && setFails.result.stderr === 'denied');
    });

    // ------------------------------------------------------------------ source
    test('deploy / retrieve args and overwrite flag', () => {
        assert.deepStrictEqual(deployArgs('u@x.com', false), ['project', 'deploy', 'start', '-o', 'u@x.com', '--json']);
        assert.deepStrictEqual(deployArgs('u@x.com', true), ['project', 'deploy', 'start', '--ignore-conflicts', '-o', 'u@x.com', '--json']);
        assert.deepStrictEqual(retrieveArgs('u@x.com', true), ['project', 'retrieve', 'start', '--ignore-conflicts', '-o', 'u@x.com', '--json']);
        assert.ok(isOverwrite({ overwrite: 'overwrite' }));
        for (const v of ['standard', 'Overwrite', 'overwrite; id', true, 1, undefined]) {
            assert.ok(!isOverwrite({ overwrite: v }), String(v));
        }
    });
});
