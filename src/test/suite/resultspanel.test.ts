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
import * as path from 'path';
import * as sinon from 'sinon';
import * as vscode from 'vscode';
import * as context from '../../context';
import { ResultsPanel } from '../../resultspanel';

const REPO_ROOT = path.join(__dirname, '..', '..', '..');

suite('ResultsPanel Test Suite', () => {
    let sandbox: sinon.SinonSandbox;
    let posted: any[];
    let handler: any;
    let fakePanel: any;
    let viewStateHandler: any;
    let messageDisposables: any[] | undefined;
    let messageDisposable: any;
    let contextSubscriptions: any[];

    setup(() => {
        sandbox = sinon.createSandbox();
        ResultsPanel.currentPanel = undefined;
        posted = [];
        fakePanel = {
            webview: {
                html: '', cspSource: 'vscode-webview://test', asWebviewUri: (u: vscode.Uri) => u,
                postMessage: (m: any) => { posted.push(m); return Promise.resolve(true); },
                onDidReceiveMessage: (fn: any, _thisArg?: any, disposables?: any[]) => { handler = fn; messageDisposables = disposables; const d = { dispose: sinon.spy() }; if (disposables) { disposables.push(d); } messageDisposable = d; return d; }
            },
            visible: true, reveal() { }, dispose: sinon.spy(), onDidDispose: () => ({ dispose() { } }), onDidChangeViewState: (fn: any) => { viewStateHandler = fn; return { dispose() { } }; }
        };
        sandbox.stub(vscode.window, 'createWebviewPanel').returns(fakePanel);
        sandbox.stub(context, 'getExtensionPath').returns(REPO_ROOT);
        contextSubscriptions = [];
        sandbox.stub(context, 'getContext').returns({ subscriptions: contextSubscriptions } as any);
    });

    teardown(() => {
        ResultsPanel.currentPanel = undefined;
        sandbox.restore();
    });

    test('createOrShow — results are NOT interpolated into the HTML, the operation is escaped', () => {
        const hostile = '{"message":"</pre><script>alert(1)</script>"}';
        ResultsPanel.createOrShow('sf project deploy <b>start</b>', hostile);
        const html = fakePanel.webview.html;
        assert.ok(!html.includes('alert(1)'), 'results must not be in the HTML');
        assert.ok(!html.includes('<b>start</b>'), 'operation must be escaped');
        assert.ok(html.includes('&lt;b&gt;start&lt;/b&gt;'));
    });

    test('createOrShow — CSP with nonce on every script, no inline handlers', () => {
        ResultsPanel.createOrShow('op', '{}');
        const html: string = fakePanel.webview.html;
        const nonce = /nonce-(\w+)/.exec(html.replace(/&#39;/g, "'"));
        assert.ok(nonce);
        (html.match(/<script\b[^>]*>/g) || []).forEach(s => assert.ok(s.includes(`nonce="${nonce![1]}"`), s));
        assert.ok(!/\sonclick=/.test(html));
        assert.ok(html.includes("default-src &#39;none&#39;"));
    });

    test('webview "ready" message receives the results (and only that)', async () => {
        ResultsPanel.createOrShow('op', '{"a":1}');
        assert.strictEqual(posted.length, 0, 'nothing is pushed before the webview asks');
        await handler({ command: 'ready' });
        assert.deepStrictEqual(posted, [{ command: 'updateResults', results: '{"a":1}' }]);
    });

    test('unsupported or malformed messages are ignored', async () => {
        ResultsPanel.createOrShow('op', '{}');
        for (const m of [undefined, null, 'ready', 5, [], {}, { command: 'deploy' }, { command: 5 }, { command: '__proto__' }]) {
            await handler(m);
        }
        assert.strictEqual(posted.length, 0);
    });

    test('createOrShow — replaces a previous panel', () => {
        ResultsPanel.createOrShow('one', '{}');
        const first = ResultsPanel.currentPanel;
        ResultsPanel.createOrShow('two', '{}');
        assert.notStrictEqual(ResultsPanel.currentPanel, first);
    });

    test('message listener is owned by the panel and disposed with it (no leak into context subscriptions)', () => {
        ResultsPanel.createOrShow('op', '{}');
        assert.ok(messageDisposables);
        assert.strictEqual(contextSubscriptions.length, 0);
        ResultsPanel.currentPanel!.dispose();
        assert.ok(messageDisposable.dispose.calledOnce);
    });

    test('becoming visible again re-renders the page; hidden panels are left alone', () => {
        ResultsPanel.createOrShow('op', '{}');
        const nonce = () => /nonce="(\w+)"/.exec(fakePanel.webview.html)![1];
        const before = nonce();
        viewStateHandler();
        assert.notStrictEqual(nonce(), before);
        fakePanel.webview.html = '';
        fakePanel.visible = false;
        viewStateHandler();
        assert.strictEqual(fakePanel.webview.html, '');
    });

    test('disposeIfVisible — disposes the current panel and is safe without one', () => {
        ResultsPanel.disposeIfVisible();
        ResultsPanel.createOrShow('op', '{}');
        ResultsPanel.disposeIfVisible();
        assert.ok(fakePanel.dispose.calledOnce);
    });
});
