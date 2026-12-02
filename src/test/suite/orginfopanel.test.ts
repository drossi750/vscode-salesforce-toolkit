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
import * as path from 'path';
import * as sinon from 'sinon';
import * as vscode from 'vscode';
import * as context from '../../context';
import * as cliCommands from '../../cliCommands';
import * as utilities from '../../utilities';
import { OrgInfoPanel } from '../../orginfopanel';

const REPO_ROOT = path.join(__dirname, '..', '..', '..');
const TOKEN = '00D5g000001AbCdEFG!AQEAQsecrettokensecrettokensecrettoken1234567890';
const INSTANCE = 'https://acme.my.salesforce.com';

function makeOrgInfo(overrides: any = {}): any {
    return {
        orgId: '00D000000000001', instanceUrl: INSTANCE, loginUrl: 'https://test.salesforce.com', username: 'scratch@test.com',
        isDevHub: false, alias: 'my-scratch', connectedStatus: 'Connected', accessToken: TOKEN, snapshot: '', isExpired: false,
        expirationDate: '2030-01-01', signupUsername: '', defaultMarker: '', isDefaultDevHubUsername: false,
        devHubUsername: 'hub@test.com', devHubOrgId: '00D000000000000', ...overrides
    };
}

function makeFakePanel() {
    const state: any = { posted: [], handler: undefined };
    const webview = {
        html: '', cspSource: 'vscode-webview://test',
        asWebviewUri: (u: vscode.Uri) => u,
        postMessage: (m: any) => { state.posted.push(m); return Promise.resolve(true); },
        onDidReceiveMessage: (fn: any, _thisArg?: any, disposables?: any[]) => {
            const disposable = { dispose: sinon.spy() };
            state.handler = fn;
            state.messageDisposable = disposable;
            state.messageDisposables = disposables;
            if (disposables) { disposables.push(disposable); }
            return disposable;
        }
    };
    const panel: any = {
        webview, visible: true, reveal: sinon.spy(), dispose: sinon.spy(),
        onDidDispose: (fn: any) => { state.disposeHandler = fn; return { dispose() { } }; },
        onDidChangeViewState: (fn: any) => { state.viewStateHandler = fn; return { dispose() { } }; }
    };
    state.panel = panel;
    return { panel, state };
}

suite('OrgInfoPanel Test Suite', () => {
    let sandbox: sinon.SinonSandbox;
    let execFileStub: sinon.SinonStub;
    let createPanelStub: sinon.SinonStub;
    let refreshStub: sinon.SinonStub;
    let providerStub: sinon.SinonStub;
    let httpsStub: sinon.SinonStub;
    let state: any;
    let panelHtml: () => string;
    let config: { [key: string]: any };
    let contextSubscriptions: any[];

    function send(message: any) { return state.handler(message); }
    function cliCalls(): string[][] { return execFileStub.getCalls().map(c => c.args[1]); }

    function open(orgInfo: any = makeOrgInfo()) {
        const fake = makeFakePanel();
        state = fake.state;
        createPanelStub.returns(fake.panel);
        OrgInfoPanel.createOrShow(orgInfo);
        panelHtml = () => fake.panel.webview.html;
    }

    setup(() => {
        sandbox = sinon.createSandbox();
        OrgInfoPanel.currentPanel = undefined;
        config = {};
        createPanelStub = sandbox.stub(vscode.window, 'createWebviewPanel');
        sandbox.stub(vscode.workspace, 'getConfiguration').returns({ get: (k: string) => config[k] } as any);
        sandbox.stub(context, 'getExtensionPath').returns(REPO_ROOT);
        contextSubscriptions = [];
        sandbox.stub(context, 'getContext').returns({ subscriptions: contextSubscriptions } as any);
        providerStub = sandbox.stub(context, 'getOrgDataProvider').returns({ getOrgByUsername: () => undefined } as any);
        refreshStub = sandbox.stub(cliCommands, 'refreshOrgList');
        sandbox.stub(utilities, 'getWorkspaceRoot').returns('/tmp');
        execFileStub = sandbox.stub(require('child_process'), 'execFile').callsFake((...a: any[]) => {
            const cb = a[a.length - 1];
            const args: string[] = a[1];
            if (args.includes('display')) {
                cb(null, JSON.stringify({ status: 0, result: { accessToken: TOKEN, instanceUrl: INSTANCE, username: 'scratch@test.com' } }), '');
            } else {
                cb(null, JSON.stringify({ status: 0, result: {} }), '');
            }
        });
        httpsStub = sandbox.stub(require('https'), 'request').callsFake(((_url: any, _opts: any, cb: Function) => {
            const req: any = new EventEmitter();
            req.destroy = () => { };
            req.end = () => {
                const res: any = new EventEmitter();
                res.statusCode = 200;
                cb(res);
                res.emit('data', Buffer.from(JSON.stringify([{ label: 'Spring', version: '9.0', url: '/services/data/v9.0' }, { label: 'Winter', version: '60.0', url: '/services/data/v60.0' }])));
                res.emit('end');
            };
            return req;
        }) as any);
    });

    teardown(() => {
        OrgInfoPanel.currentPanel = undefined;
        sandbox.restore();
    });

    // ---------------------------------------------------------------- HTML rendering
    test('html — hostile org values are escaped, CSP + nonce present, token not rendered', () => {
        open(makeOrgInfo({ alias: '"><img src=x onerror=alert(1)>', username: '<script>alert(1)</script>@x.com', expirationDate: '</td><script>x</script>', snapshot: '<svg onload=1>' }));
        const html = panelHtml();
        assert.ok(!html.includes('<img src=x'), 'alias breakout');
        assert.ok(!html.includes('<script>alert'), 'username breakout');
        assert.ok(!html.includes('<svg onload'), 'snapshot breakout');
        assert.ok(!html.includes(TOKEN), 'access token must not be in the HTML');
        const csp = /Content-Security-Policy" content="([^"]+)"/.exec(html);
        assert.ok(csp, 'CSP meta present');
        const nonce = /nonce-(\w+)/.exec(csp![1].replace(/&#39;/g, "'"));
        assert.ok(nonce, 'nonce in CSP');
        const scripts = html.match(/<script\b[^>]*>/g) || [];
        assert.ok(scripts.length >= 2);
        scripts.forEach(s => assert.ok(s.includes(`nonce="${nonce![1]}"`), s));
        assert.ok(!/\sonclick=/.test(html), 'no inline handlers');
    });

    test('html — nonce differs between renders', () => {
        open();
        const first = /nonce="(\w+)"/.exec(panelHtml())![1];
        OrgInfoPanel.currentPanel = undefined;
        open();
        assert.notStrictEqual(first, /nonce="(\w+)"/.exec(panelHtml())![1]);
    });

    test('html — scratch fragments only for scratch orgs; admin fragment only when enabled', () => {
        open(makeOrgInfo({ devHubUsername: '' }));
        assert.ok(!panelHtml().includes('Scratch Org actions'));
        assert.ok(!panelHtml().includes('Advanced Actions'));
        OrgInfoPanel.currentPanel = undefined;
        config['sftk.enableSysAdminActions'] = true;
        open();
        assert.ok(panelHtml().includes('Scratch Org actions'));
        assert.ok(panelHtml().includes('Advanced Actions'));
    });

    // ---------------------------------------------------------------- message validation
    test('malformed webview messages are ignored without side effects', async () => {
        open();
        const executeCommand = sandbox.stub(vscode.commands, 'executeCommand');
        for (const m of [undefined, null, 'open', 5, [], ['open'], {}, { command: 5 }, { command: {} }, { command: '__proto__' }, { command: 'rm -rf /' }, { command: 'constructor' }]) {
            await send(m);
        }
        assert.ok(execFileStub.notCalled);
        assert.ok(httpsStub.notCalled);
        assert.ok(executeCommand.notCalled);
    });

    test('scratch-only commands are refused for non-scratch orgs', async () => {
        open(makeOrgInfo({ devHubUsername: '' }));
        const executeCommand = sandbox.stub(vscode.commands, 'executeCommand');
        sandbox.stub(vscode.window, 'showWarningMessage').resolves('Deploy' as any);
        for (const command of ['delete', 'accessLink', 'deploy', 'retrieve', 'restCall']) {
            await send({ command, url: '/services/data', method: 'GET' });
        }
        assert.ok(execFileStub.notCalled);
        assert.ok(httpsStub.notCalled);
        assert.ok(executeCommand.notCalled);
    });

    test('admin commands are refused unless sftk.enableSysAdminActions is on', async () => {
        open();
        const warn = sandbox.stub(vscode.window, 'showWarningMessage').resolves('Yes' as any);
        await send({ command: 'runLocalTests' });
        await send({ command: 'deploySpecific' });
        assert.ok(warn.notCalled);
        assert.ok(execFileStub.notCalled);
    });

    // ---------------------------------------------------------------- SOQL
    test('query — hostile SOQL stays a single argv element', async () => {
        open();
        const soql = 'SELECT Id FROM Account WHERE Name = "a$(touch /tmp/pwn)`id`"; rm -rf /';
        await send({ command: 'query', soql, limit: '25', format: 'json' });
        assert.strictEqual(execFileStub.callCount, 1);
        assert.deepStrictEqual(cliCalls()[0], ['data', 'query', '-o', 'scratch@test.com', '-q', `${soql} LIMIT 25`, '-r', 'json']);
        assert.strictEqual(state.posted[0].command, 'showQueryResults');
    });

    test('query — invalid soql / limit / format never reach the CLI', async () => {
        open();
        const cases: any[] = [
            { soql: 'DELETE FROM Account', limit: '5', format: 'json' },
            { soql: '--json', limit: '5', format: 'json' },
            { soql: 'SELECT Id FROM Account', limit: '5; id', format: 'json' },
            { soql: 'SELECT Id FROM Account', limit: '0', format: 'json' },
            { soql: 'SELECT Id FROM Account', limit: '999999', format: 'json' },
            { soql: 'SELECT Id FROM Account', limit: '5', format: 'json; id' },
            { soql: 'SELECT Id FROM Account', limit: '5', format: undefined },
            { soql: { toString: () => 'SELECT Id' }, limit: '5', format: 'json' },
            { limit: '5', format: 'json' }
        ];
        for (const c of cases) {
            await send({ command: 'query', ...c });
        }
        assert.ok(execFileStub.notCalled);
        assert.strictEqual(state.posted.length, cases.length, 'user gets feedback for each invalid request (no endless "Executing...")');
    });

    test('query — CLI failure is reported to the webview', async () => {
        open();
        sandbox.stub(vscode.window, 'showErrorMessage');
        execFileStub.callsFake((...a: any[]) => a[a.length - 1](new Error('x'), '', 'MALFORMED_QUERY: unexpected token'));
        await send({ command: 'query', soql: 'SELECT x', limit: '1', format: 'human' });
        assert.ok(String(state.posted[0].data).includes('MALFORMED_QUERY'));
    });

    // ---------------------------------------------------------------- alias
    test('setAlias — valid alias uses an argv element, hostile ones are rejected', async () => {
        open(makeOrgInfo({ alias: '' }));
        const showError = sandbox.stub(vscode.window, 'showErrorMessage');
        sandbox.stub(vscode.window, 'withProgress').callsFake((async (_o: any, task: any) => task({ report() { } }, {})) as any);
        for (const alias of ['a b', 'a;touch x', '$(id)', '-rf', '--json', '', undefined, 5, {}, 'x'.repeat(100)]) {
            await send({ command: 'setAlias', alias });
        }
        assert.ok(execFileStub.notCalled);
        assert.strictEqual(showError.callCount, 10);
        await send({ command: 'setAlias', alias: 'new-alias' });
        assert.deepStrictEqual(cliCalls(), [['alias', 'set', 'new-alias=scratch@test.com']]);
    });

    test('setAlias — existing alias is unset first, in order', async () => {
        open(makeOrgInfo({ alias: 'old' }));
        sandbox.stub(vscode.window, 'withProgress').callsFake((async (_o: any, task: any) => task({ report() { } }, {})) as any);
        await send({ command: 'setAlias', alias: 'fresh' });
        assert.deepStrictEqual(cliCalls(), [['alias', 'unset', 'old'], ['alias', 'set', 'fresh=scratch@test.com']]);
    });

    // ---------------------------------------------------------------- REST
    test('restCall — token exfiltration payloads never reach the network or the CLI', async () => {
        open();
        for (const url of ['@evil.example/x', '.evil.example', '//evil.example/services/data', 'https://evil.example/services/data', '/other', '/services/../secur/x', undefined, 5]) {
            await send({ command: 'restCall', url, method: 'GET' });
        }
        assert.ok(httpsStub.notCalled);
        assert.ok(execFileStub.notCalled, 'token must not even be fetched for a rejected URL');
        assert.strictEqual(state.posted.length, 8);
        state.posted.forEach((m: any) => assert.ok(m.body.error));
    });

    test('restCall — disallowed methods are rejected', async () => {
        open();
        for (const method of ['TRACE', 'CONNECT', 'get', '', undefined, 'GET; x']) {
            await send({ command: 'restCall', url: '/services/data', method });
        }
        assert.ok(httpsStub.notCalled);
    });

    test('restCall — valid call goes to the instance host with the token, and the token is never logged', async () => {
        open();
        const logSpy = sandbox.spy(utilities.loggingChannel, 'appendLine');
        httpsStub.callsFake(((_url: any, _opts: any, cb: Function) => {
            const req: any = new EventEmitter();
            req.destroy = () => { };
            req.end = () => { const res: any = new EventEmitter(); res.statusCode = 200; cb(res); res.emit('data', Buffer.from('{"ok":true}')); res.emit('end'); };
            return req;
        }) as any);
        await send({ command: 'restCall', url: '/services/data/v60.0/limits', method: 'GET' });
        assert.strictEqual(httpsStub.callCount, 1);
        const [url, opts] = httpsStub.firstCall.args;
        assert.strictEqual(url.origin, INSTANCE);
        assert.strictEqual(url.pathname, '/services/data/v60.0/limits');
        assert.strictEqual(opts.method, 'GET');
        assert.strictEqual(opts.headers.Authorization, `OAuth ${TOKEN}`);
        assert.deepStrictEqual(state.posted[0], { command: 'showRestCallResults', body: { ok: true } });
        logSpy.getCalls().forEach(c => assert.ok(!String(c.args[0]).includes(TOKEN) && !String(c.args[0]).includes('secrettoken'), `token leaked in log: ${c.args[0]}`));
    });

    test('restCall — non JSON and empty responses are reported instead of hanging', async () => {
        open();
        sandbox.stub(vscode.window, 'showErrorMessage');
        const respond = (body: string, status: number) => httpsStub.callsFake(((_u: any, _o: any, cb: Function) => {
            const req: any = new EventEmitter(); req.destroy = () => { };
            req.end = () => { const res: any = new EventEmitter(); res.statusCode = status; cb(res); if (body) { res.emit('data', Buffer.from(body)); } res.emit('end'); };
            return req;
        }) as any);
        respond('<html>nope</html>', 502);
        await send({ command: 'restCall', url: '/services/data', method: 'GET' });
        assert.ok(state.posted[0].body.error.includes('502'));
        respond('', 204);
        await send({ command: 'restCall', url: '/services/data', method: 'DELETE' });
        assert.deepStrictEqual(state.posted[1].body, { statusCode: 204 });
    });

    test('restCall — network error is reported to the webview', async () => {
        open();
        sandbox.stub(utilities, 'promptAndShowErrorLog');
        httpsStub.callsFake(((_u: any, _o: any, _cb: Function) => {
            const req: any = new EventEmitter(); req.destroy = () => { };
            req.end = () => req.emit('error', new Error('ECONNRESET'));
            return req;
        }) as any);
        await send({ command: 'restCall', url: '/services/data', method: 'GET' });
        assert.ok(state.posted[0].body.error.includes('ECONNRESET'));
    });

    test('restCall — POST/PUT/PATCH send the validated JSON body; GET/DELETE ignore it', async () => {
        open();
        const sentBodies: any[] = [];
        httpsStub.callsFake(((_u: any, _o: any, cb: Function) => {
            const req: any = new EventEmitter(); req.destroy = () => { };
            req.end = (payload: any) => { sentBodies.push(payload === undefined ? undefined : payload.toString()); const res: any = new EventEmitter(); res.statusCode = 200; cb(res); res.emit('data', Buffer.from('{"id":"001"}')); res.emit('end'); };
            return req;
        }) as any);
        await send({ command: 'restCall', url: '/services/data/v60.0/sobjects/Account', method: 'POST', body: '{"Name":"Acme"}' });
        await send({ command: 'restCall', url: '/services/data/v60.0/sobjects/Account/001', method: 'PATCH', body: '{"Name":"B"}' });
        await send({ command: 'restCall', url: '/services/data/v60.0/sobjects/Account/001', method: 'GET', body: '{"Name":"ignored"}' });
        await send({ command: 'restCall', url: '/services/data/v60.0/sobjects/Account/001', method: 'DELETE', body: 'ignored' });
        await send({ command: 'restCall', url: '/services/data/v60.0/sobjects/Account', method: 'POST', body: '' });
        assert.deepStrictEqual(sentBodies, ['{"Name":"Acme"}', '{"Name":"B"}', undefined, undefined, undefined]);
        assert.strictEqual(httpsStub.firstCall.args[1].headers['Content-Length'], String('{"Name":"Acme"}'.length));
        assert.strictEqual(httpsStub.getCall(2).args[1].headers['Content-Length'], undefined);
    });

    test('restCall — invalid JSON body is rejected before the token is fetched', async () => {
        open();
        for (const body of ['{not json', 5, {}, 'x'.repeat(1024 * 1024 + 1)]) {
            await send({ command: 'restCall', url: '/services/data/v60.0/sobjects/Account', method: 'POST', body });
        }
        assert.ok(httpsStub.notCalled);
        assert.ok(execFileStub.notCalled);
        assert.strictEqual(state.posted.length, 4);
        state.posted.forEach((m: any) => assert.ok(m.body.error));
    });

    // ---------------------------------------------------------------- routing of the simple commands
    test('simple commands are routed to the matching extension command with the org', async () => {
        open();
        const executeCommand = sandbox.stub(vscode.commands, 'executeCommand');
        for (const command of ['open', 'setup', 'logout', 'deploymentStatus', 'delete']) {
            await send({ command });
        }
        assert.deepStrictEqual(executeCommand.getCalls().map(c => c.args[0]),
            ['sftk.openOrg', 'sftk.openOrgSetup', 'sftk.logout', 'sftk.openOrgDeploymentStatus', 'sftk.deleteScratch']);
        executeCommand.getCalls().forEach(c => assert.strictEqual(c.args[1], OrgInfoPanel.currentPanel!['_orgInfo']));
    });

    test('admin commands run once enabled', async () => {
        config['sftk.enableSysAdminActions'] = true;
        open();
        const warn = sandbox.stub(vscode.window, 'showWarningMessage').resolves(undefined as any);
        await send({ command: 'runLocalTests' });
        await send({ command: 'deploySpecific' });
        assert.strictEqual(warn.callCount, 2, 'both reach the confirmation dialog of the deployment command');
    });

    // ---------------------------------------------------------------- alias: default scratch org and failures
    function aliasProgress() {
        sandbox.stub(vscode.window, 'withProgress').callsFake((async (_o: any, task: any) => task({ report() { } }, {})) as any);
    }

    test('setAlias — default scratch org: the tree item is renamed and re-selected as default', async () => {
        open(makeOrgInfo({ alias: 'old', defaultMarker: '(U)' }));
        aliasProgress();
        const treeOrg: any = { alias: 'old', username: 'scratch@test.com' };
        providerStub.returns({ getOrgByUsername: () => treeOrg });
        const setScratch = sandbox.stub(cliCommands, 'setScratch').resolves();
        await send({ command: 'setAlias', alias: 'fresh' });
        assert.strictEqual(treeOrg.alias, 'fresh');
        assert.ok(setScratch.calledOnceWith(treeOrg));
        assert.ok(refreshStub.notCalled);
        assert.strictEqual(OrgInfoPanel.currentPanel!['_orgInfo'].alias, 'fresh');
    });

    test('setAlias — default scratch org missing from the tree is reported', async () => {
        open(makeOrgInfo({ alias: 'old', defaultMarker: '(U)' }));
        aliasProgress();
        const showError = sandbox.stub(vscode.window, 'showErrorMessage');
        const setScratch = sandbox.stub(cliCommands, 'setScratch').resolves();
        await send({ command: 'setAlias', alias: 'fresh' });
        assert.ok(showError.calledOnce);
        assert.ok(setScratch.notCalled);
    });

    test('setAlias — other orgs just refresh the tree; same alias is a no-op', async () => {
        open(makeOrgInfo({ alias: 'same' }));
        aliasProgress();
        await send({ command: 'setAlias', alias: 'same' });
        assert.ok(execFileStub.notCalled);
        await send({ command: 'setAlias', alias: 'other' });
        assert.ok(refreshStub.calledOnce);
    });

    test('setAlias — failures are reported by stage and the alias is not changed', async () => {
        open(makeOrgInfo({ alias: 'old' }));
        aliasProgress();
        const showError = sandbox.stub(vscode.window, 'showErrorMessage');
        execFileStub.callsFake((...a: any[]) => a[a.length - 1](new Error('x'), '', 'denied'));
        await send({ command: 'setAlias', alias: 'fresh' });
        assert.ok(String(showError.firstCall.args[0]).includes('unsetting'));
        assert.strictEqual(cliCalls().length, 1, 'set is not attempted after a failed unset');
        execFileStub.resetHistory();
        execFileStub.callsFake((...a: any[]) => a[a.length - 1](a[1][1] === 'set' ? new Error('x') : null, '', 'denied'));
        await send({ command: 'setAlias', alias: 'fresh' });
        assert.ok(String(showError.secondCall.args[0]).includes('setting alias'));
        assert.strictEqual(OrgInfoPanel.currentPanel!['_orgInfo'].alias, 'old');
        assert.ok(refreshStub.notCalled);
    });

    // ---------------------------------------------------------------- panel lifecycle
    test('createOrShow — same org reveals the existing panel, another org replaces it', () => {
        const info = makeOrgInfo();
        open(info);
        const first = state.panel;
        OrgInfoPanel.createOrShow(info);
        assert.ok(first.reveal.calledOnce);
        assert.strictEqual(createPanelStub.callCount, 1);
        open(makeOrgInfo({ username: 'other@test.com' }));
        assert.ok(first.dispose.calledOnce, 'previous panel is disposed');
        assert.strictEqual(createPanelStub.callCount, 2);
    });

    test('becoming visible again re-renders the page with a fresh nonce', () => {
        open();
        const before = /nonce="(\w+)"/.exec(panelHtml())![1];
        state.panel.webview.html = '';
        state.viewStateHandler();
        const after = /nonce="(\w+)"/.exec(panelHtml())![1];
        assert.notStrictEqual(before, after);
        state.panel.webview.html = '';
        state.panel.visible = false;
        state.viewStateHandler();
        assert.strictEqual(panelHtml(), '', 'hidden panels are not re-rendered');
    });

    test('closing the panel disposes it and stops all webview messaging', async () => {
        open();
        state.disposeHandler();
        assert.ok(state.panel.dispose.calledOnce);
        await send({ command: 'fetchReleaseVersion' });
        assert.strictEqual(state.posted.length, 0);
    });

    test('disposeIfVisible — closes the current panel and is safe without one', () => {
        OrgInfoPanel.disposeIfVisible();
        open();
        OrgInfoPanel.disposeIfVisible();
        assert.ok(state.panel.dispose.calledOnce);
    });

    // ---------------------------------------------------------------- lifecycle
    test('message listener is owned by the panel and disposed with it (no leak into context subscriptions)', () => {
        open();
        assert.ok(state.messageDisposables, 'listener registered with a disposables array');
        assert.strictEqual(contextSubscriptions.length, 0, 'extension context subscriptions must stay untouched');
        OrgInfoPanel.currentPanel!.dispose();
        assert.ok(state.messageDisposable.dispose.calledOnce, 'listener disposed with the panel');
        assert.strictEqual(state.messageDisposables.length, 0);
    });

    test('messages posted after the panel was disposed are not sent to the webview', async () => {
        open();
        const panel = OrgInfoPanel.currentPanel!;
        panel.dispose();
        await send({ command: 'getAccessToken' });
        assert.strictEqual(state.posted.length, 0);
    });

    // ---------------------------------------------------------------- release version
    test('fetchReleaseVersion — picks the numerically highest version', async () => {
        open();
        await send({ command: 'fetchReleaseVersion' });
        assert.deepStrictEqual(state.posted[0], { command: 'setRelease', release: 'Winter', apiVersion: '60.0', restUrl: '/services/data/v60.0' });
        assert.strictEqual(httpsStub.firstCall.args[0].href, `${INSTANCE}/services/data`);
        assert.strictEqual(httpsStub.firstCall.args[1].headers.Authorization, undefined, 'unauthenticated call');
    });

    test('fetchReleaseVersion — non-https instance URL is refused', async () => {
        open(makeOrgInfo({ instanceUrl: 'http://acme.my.salesforce.com' }));
        await send({ command: 'fetchReleaseVersion' });
        assert.ok(httpsStub.notCalled);
        assert.strictEqual(state.posted[0].release, 'N/A');
    });

    test('fetchReleaseVersion — bad responses show N/A instead of loading forever', async () => {
        open();
        sandbox.stub(utilities, 'promptAndShowErrorLog');
        httpsStub.callsFake(((_u: any, _o: any, cb: Function) => {
            const req: any = new EventEmitter(); req.destroy = () => { };
            req.end = () => { const res: any = new EventEmitter(); res.statusCode = 200; cb(res); res.emit('data', Buffer.from('not json')); res.emit('end'); };
            return req;
        }) as any);
        await send({ command: 'fetchReleaseVersion' });
        assert.strictEqual(state.posted[0].apiVersion, 'N/A');
    });

    // ---------------------------------------------------------------- token / access link
    test('getAccessToken — token is sent on demand only', async () => {
        open();
        assert.strictEqual(state.posted.length, 0);
        await send({ command: 'getAccessToken' });
        assert.deepStrictEqual(state.posted[0], { command: 'showAccessToken', token: TOKEN });
    });

    test('accessLink — frontdoor link on the instance origin; nothing logged', async () => {
        open();
        const logSpy = sandbox.spy(utilities.loggingChannel, 'appendLine');
        await send({ command: 'accessLink' });
        const link: string = state.posted[0].accessLinkUrl;
        assert.ok(link.startsWith(`${INSTANCE}/secur/frontdoor.jsp?sid=`));
        assert.strictEqual(new URL(link).searchParams.get('sid'), TOKEN);
        logSpy.getCalls().forEach(c => assert.ok(!String(c.args[0]).includes('secrettoken'), String(c.args[0])));
    });

    test('accessLink — CLI failure does not throw on non JSON output', async () => {
        open();
        const showError = sandbox.stub(vscode.window, 'showErrorMessage');
        execFileStub.callsFake((...a: any[]) => a[a.length - 1](new Error('x'), '', 'sf: command not found'));
        await send({ command: 'accessLink' });
        assert.ok(showError.calledOnce);
        assert.strictEqual(state.posted.length, 0);
    });

    // ---------------------------------------------------------------- deploy / retrieve
    test('deploy — requires confirmation; cancel runs nothing', async () => {
        open();
        const warn = sandbox.stub(vscode.window, 'showWarningMessage').resolves(undefined as any);
        await send({ command: 'deploy', overwrite: 'standard' });
        assert.ok(warn.calledOnce);
        assert.ok(execFileStub.notCalled);
    });

    test('deploy — confirmed run builds argv; overwrite adds --ignore-conflicts only for the exact value', async () => {
        open();
        sandbox.stub(vscode.window, 'showWarningMessage').resolves('Deploy' as any);
        sandbox.stub(vscode.window, 'withProgress').callsFake((async (_o: any, task: any) => task({ report() { } }, {})) as any);
        sandbox.stub(utilities, 'promptAndShowInfoResultsPanel');
        await send({ command: 'deploy', overwrite: 'overwrite' });
        await send({ command: 'deploy', overwrite: 'overwrite; touch x' });
        assert.deepStrictEqual(cliCalls(), [
            ['project', 'deploy', 'start', '--ignore-conflicts', '-o', 'scratch@test.com', '--json'],
            ['project', 'deploy', 'start', '-o', 'scratch@test.com', '--json']
        ]);
    });

    test('retrieve — plain retrieve needs no confirmation, overwrite does', async () => {
        open();
        const warn = sandbox.stub(vscode.window, 'showWarningMessage').resolves(undefined as any);
        sandbox.stub(vscode.window, 'withProgress').callsFake((async (_o: any, task: any) => task({ report() { } }, {})) as any);
        sandbox.stub(utilities, 'promptAndShowInfoResultsPanel');
        await send({ command: 'retrieve', overwrite: 'standard' });
        assert.ok(warn.notCalled);
        assert.deepStrictEqual(cliCalls(), [['project', 'retrieve', 'start', '-o', 'scratch@test.com', '--json']]);
        await send({ command: 'retrieve', overwrite: 'overwrite' });
        assert.ok(warn.calledOnce);
        assert.strictEqual(execFileStub.callCount, 1, 'declined overwrite retrieve is not executed');
    });

    test('deploy — error output goes to the results panel prompt (stdout fallback)', async () => {
        open();
        sandbox.stub(vscode.window, 'showWarningMessage').resolves('Deploy' as any);
        sandbox.stub(vscode.window, 'withProgress').callsFake((async (_o: any, task: any) => task({ report() { } }, {})) as any);
        const prompt = sandbox.stub(utilities, 'promptAndShowErrorResultsPanel');
        execFileStub.callsFake((...a: any[]) => a[a.length - 1](new Error('x'), '{"message":"from stdout"}', ''));
        await send({ command: 'deploy', overwrite: 'standard' });
        assert.ok(prompt.calledOnce);
        assert.strictEqual(prompt.firstCall.args[2], '{"message":"from stdout"}');
    });

    test('invalid org username is never passed to the CLI', async () => {
        open(makeOrgInfo({ username: 'x@y.com; touch /tmp/pwn' }));
        sandbox.stub(vscode.window, 'showErrorMessage');
        sandbox.stub(vscode.window, 'showWarningMessage').resolves('Deploy' as any);
        await send({ command: 'query', soql: 'SELECT Id FROM Account', limit: '1', format: 'json' });
        await send({ command: 'getAccessToken' });
        await send({ command: 'deploy' });
        await send({ command: 'retrieve' });
        assert.ok(execFileStub.notCalled);
    });
});
