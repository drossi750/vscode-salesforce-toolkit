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
import * as os from 'os';
import * as path from 'path';
import * as sinon from 'sinon';
import * as sfcli from '../../sfcli';

suite('sfcli (unit)', () => {
    let sandbox: sinon.SinonSandbox;
    setup(() => { sandbox = sinon.createSandbox(); });
    teardown(() => { sandbox.restore(); });

    test('run — uses execFile with the argument vector untouched (no shell, no exec)', async () => {
        const cp = require('child_process');
        const execStub = sandbox.stub(cp, 'exec');
        const execFileStub = sandbox.stub(cp, 'execFile').callsFake((...a: any[]) => a[a.length - 1](null, 'out', 'err'));
        const args = ['data', 'query', '-q', 'SELECT Id FROM Account WHERE Name = "a$(id)`b`"; rm -rf /'];
        const result = await sfcli.run(args, { cwd: '/tmp' });
        assert.ok(execStub.notCalled);
        assert.strictEqual(execFileStub.callCount, 1);
        if (process.platform !== 'win32') {
            assert.strictEqual(execFileStub.firstCall.args[0], 'sf');
            assert.deepStrictEqual(execFileStub.firstCall.args[1], args);
            assert.ok(!execFileStub.firstCall.args[2].shell, 'shell must not be enabled');
        }
        assert.strictEqual(execFileStub.firstCall.args[2].cwd, '/tmp');
        assert.deepStrictEqual(result, { error: null, stdout: 'out', stderr: 'err' });
    });

    test('run — propagates failure without rejecting', async () => {
        const cp = require('child_process');
        sandbox.stub(cp, 'execFile').callsFake((...a: any[]) => a[a.length - 1](new Error('boom'), '', 'bad'));
        const result = await sfcli.run(['org', 'list']);
        assert.ok(result.error);
        assert.strictEqual(result.stderr, 'bad');
    });

    test('run — rejects non-string and NUL arguments before spawning anything', async () => {
        const cp = require('child_process');
        const execFileStub = sandbox.stub(cp, 'execFile');
        for (const bad of [['a', 5 as any], ['a\0b'], 'not-an-array' as any]) {
            const result = await sfcli.run(bad);
            assert.ok(result.error);
        }
        assert.ok(execFileStub.notCalled);
    });

    test('run — shell metacharacters stay inert with a real process', async function () {
        if (process.platform === 'win32') { return this.skip(); }
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sftk-'));
        const argsFile = path.join(dir, 'args.txt');
        const fakeSf = path.join(dir, 'sf');
        fs.writeFileSync(fakeSf, `#!/bin/sh\nfor a in "$@"; do printf '%s\\n' "$a" >> "${argsFile}"; done\n`, { mode: 0o755 });
        const oldPath = process.env.PATH;
        process.env.PATH = dir + path.delimiter + oldPath;
        const canary1 = path.join(dir, 'canary1');
        const canary2 = path.join(dir, 'canary2');
        try {
            const payloads = [`x; touch ${canary1}`, `$(touch ${canary2})`, '`touch ' + canary2 + '`', 'a && touch ' + canary1, '| touch ' + canary1, '"; touch ' + canary1 + '; "'];
            const result = await sfcli.run(['org', 'open', '-o', ...payloads]);
            assert.ok(!result.error, String(result.error));
            assert.ok(!fs.existsSync(canary1), 'canary1 must not exist');
            assert.ok(!fs.existsSync(canary2), 'canary2 must not exist');
            assert.deepStrictEqual(fs.readFileSync(argsFile, 'utf8').split('\n').slice(0, -1), ['org', 'open', '-o', ...payloads]);
        } finally {
            process.env.PATH = oldPath;
            (fs as any).rmSync(dir, { recursive: true, force: true });
        }
    });

    test('run — forwards the timeout option', async () => {
        const cp = require('child_process');
        const stub = sandbox.stub(cp, 'execFile').callsFake((...a: any[]) => a[a.length - 1](null, '', ''));
        await sfcli.run(['org', 'list'], { timeoutMs: 1234 });
        await sfcli.run(['org', 'list']);
        assert.strictEqual(stub.firstCall.args[2].timeout, 1234);
        assert.strictEqual(stub.secondCall.args[2].timeout, undefined);
    });

    suite('on Windows', () => {
        const realPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!;
        setup(() => Object.defineProperty(process, 'platform', { value: 'win32' }));
        teardown(() => Object.defineProperty(process, 'platform', realPlatform));

        test('uses sf.cmd through a shell with every argument quoted', async () => {
            const stub = sandbox.stub(require('child_process'), 'execFile').callsFake((...a: any[]) => a[a.length - 1](null, 'ok', ''));
            await sfcli.run(['data', 'query', '-q', "SELECT Id FROM Account WHERE Name = 'a & b | c'"]);
            assert.strictEqual(stub.firstCall.args[0], 'sf.cmd');
            assert.deepStrictEqual(stub.firstCall.args[1], ['"data"', '"query"', '"-q"', `"SELECT Id FROM Account WHERE Name = 'a & b | c'"`]);
            assert.strictEqual(stub.firstCall.args[2].shell, true);
        });

        test('refuses arguments that cannot be quoted safely for cmd.exe', async () => {
            const stub = sandbox.stub(require('child_process'), 'execFile');
            for (const bad of ['a"b', '50%', 'line\nbreak', 'carriage\rreturn', 'ends-with-backslash\\']) {
                const result = await sfcli.run(['x', bad]);
                assert.ok(result.error && /not supported on Windows/.test(result.error.message), JSON.stringify(bad));
            }
            assert.ok(stub.notCalled);
        });
    });

    test('parseJsonSafe — never throws', () => {
        assert.deepStrictEqual(sfcli.parseJsonSafe('{"a":1}'), { a: 1 });
        ['', 'not json', '<html>', undefined as any, '{'].forEach(t => assert.strictEqual(sfcli.parseJsonSafe(t), undefined));
    });

    test('cliErrorMessage — prefers JSON message, then first stderr line, then fallback; redacts and truncates', () => {
        assert.strictEqual(sfcli.cliErrorMessage({ error: new Error('e'), stdout: '', stderr: JSON.stringify({ message: 'Deploy failed' }) }, 'fb'), 'Deploy failed');
        assert.strictEqual(sfcli.cliErrorMessage({ error: new Error('e'), stdout: JSON.stringify({ message: 'From stdout' }), stderr: '' }, 'fb'), 'From stdout');
        assert.strictEqual(sfcli.cliErrorMessage({ error: new Error('e'), stdout: '', stderr: 'plain failure\nsecond line' }, 'fb'), 'plain failure');
        assert.strictEqual(sfcli.cliErrorMessage({ error: new Error('e'), stdout: '', stderr: '' }, 'fallback text'), 'fallback text');
        assert.ok(!sfcli.cliErrorMessage({ error: new Error('e'), stdout: '', stderr: 'failed sid=SECRETSESSION12345' }, 'fb').includes('SECRETSESSION12345'));
        assert.strictEqual(sfcli.cliErrorMessage({ error: new Error('e'), stdout: '', stderr: 'x'.repeat(2000) }, 'fb').length, 500);
    });

    test('cliErrorMessage — missing sf binary gets an actionable message', () => {
        const msg = sfcli.cliErrorMessage({ error: Object.assign(new Error('spawn sf ENOENT'), { code: 'ENOENT' }), stdout: '', stderr: '' }, 'fb');
        assert.ok(/not found/i.test(msg), msg);
    });

    test('formatCommand — redacts secrets', () => {
        assert.strictEqual(sfcli.formatCommand(['org', 'list', '--json']), 'sf org list --json');
        assert.ok(!sfcli.formatCommand(['x', 'sid=SECRETSESSION12345']).includes('SECRETSESSION12345'));
    });
});
