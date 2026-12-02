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
import { pathToFileURL } from 'url';
import * as vm from 'vm';
import { JSDOM } from 'jsdom';
import { renderOrgInfoHtml } from '../../orginfo/orgInfoHtml';
import { loadFromTemplate } from '../../template';

/**
 * Runs the real webview scripts (org_info.js, results_explorer.js, renderjson.js) in jsdom against the rendered templates.
 */
const root = path.join(__dirname, '..', '..', '..');
const htmlDir = path.join(root, 'resources', 'html');
const scriptsDir = path.join(htmlDir, 'scripts');

function orgInfo(overrides: object = {}): any {
    return {
        orgId: '00D000000000001', instanceUrl: 'https://acme.my.salesforce.com', loginUrl: 'https://test.salesforce.com', username: 'scratch@test.com',
        isDevHub: false, alias: 'my-scratch', connectedStatus: 'Connected', accessToken: 'SECRET', snapshot: '', isExpired: false,
        expirationDate: '2030-01-01', signupUsername: '', defaultMarker: '', isDefaultDevHubUsername: false, devHubUsername: 'hub@test.com', devHubOrgId: '00D', ...overrides
    };
}

interface Page {
    window: any;
    document: Document;
    posted: any[];
    receive(data: unknown): void;
    $(selector: string): any;
    click(selector: string): void;
}

function open(html: string, scripts: string[]): Page {
    const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'https://localhost/' });
    const window: any = dom.window;
    const posted: any[] = [];
    window.acquireVsCodeApi = () => ({ postMessage: (m: unknown) => posted.push(JSON.parse(JSON.stringify(m))) });
    const context = dom.getInternalVMContext();
    for (const file of scripts) {
        // the file URL as script name lets V8 attribute coverage to the real file
        new vm.Script(fs.readFileSync(path.join(scriptsDir, file), 'utf8'), { filename: pathToFileURL(path.join(scriptsDir, file)).href }).runInContext(context);
    }
    const $ = (selector: string) => window.document.querySelector(selector);
    return {
        window, document: window.document, posted, $,
        receive: data => window.dispatchEvent(new window.MessageEvent('message', { data })),
        click: selector => {
            const el = $(selector);
            assert.ok(el, `${selector} not found`);
            el.click();
        }
    };
}

function orgInfoPage(info: object = {}, adminActions = false): Page {
    const html = renderOrgInfoHtml({ orgInfo: orgInfo(info), htmlDir, resource: (...s) => `vscode-resource:/${s.join('/')}`, cspSource: 'vscode-webview://x', adminActions });
    return open(html, ['renderjson.js', 'org_info.js']);
}

function resultsPage(): Page {
    const html = loadFromTemplate(path.join(htmlDir, 'results-explorer-template.html'), { nonce: 'n', csp: 'c', cssFile: 'a.css', renderjsonFile: 'r.js', jsFile: 'j.js', operation: 'sf project deploy start' });
    return open(html, ['renderjson.js', 'results_explorer.js']);
}

suite('Webview scripts (jsdom)', () => {
    // ------------------------------------------------------------------ org info page
    test('org info — requests the release version on load', () => {
        assert.deepStrictEqual(orgInfoPage().posted, [{ command: 'fetchReleaseVersion' }]);
    });

    test('org info — standard buttons post their command', () => {
        const page = orgInfoPage();
        page.posted.length = 0;
        for (const command of ['open', 'setup', 'deploymentStatus', 'logout', 'delete']) {
            page.click(`[data-action="command"][data-command="${command}"]`);
        }
        assert.deepStrictEqual(page.posted.map(m => m.command), ['open', 'setup', 'deploymentStatus', 'logout', 'delete']);
    });

    test('org info — deploy / retrieve send the selected overwrite option', () => {
        const page = orgInfoPage();
        page.posted.length = 0;
        page.click('[data-action="source"][data-command="deploy"]');
        page.click('#radio-overwrite');
        page.click('[data-action="source"][data-command="retrieve"]');
        assert.deepStrictEqual(page.posted, [{ command: 'deploy', overwrite: 'standard' }, { command: 'retrieve', overwrite: 'overwrite' }]);
    });

    test('org info — admin buttons exist only when enabled', () => {
        assert.strictEqual(orgInfoPage({}, false).$('[data-command="runLocalTests"]'), null);
        const page = orgInfoPage({}, true);
        page.posted.length = 0;
        page.click('[data-command="runLocalTests"]');
        page.click('[data-command="deploySpecific"]');
        assert.deepStrictEqual(page.posted.map(m => m.command), ['runLocalTests', 'deploySpecific']);
    });

    test('org info — the alias is sanitised before it is sent', () => {
        const page = orgInfoPage();
        page.posted.length = 0;
        page.$('#orgAlias').value = 'my org; touch x!';
        page.click('[data-action="setAlias"]');
        assert.deepStrictEqual(page.posted, [{ command: 'setAlias', alias: 'my_org__touch_x_' }]);
        assert.strictEqual(page.$('#orgAlias').value, 'my_org__touch_x_');
    });

    test('org info — the access token is not in the page until the host sends it on request', () => {
        const page = orgInfoPage();
        assert.ok(!page.document.documentElement.outerHTML.includes('SECRET'));
        assert.ok(page.$('#accessToken').classList.contains('hidden'));
        page.posted.length = 0;
        page.click('[data-action="showAccessToken"]');
        assert.deepStrictEqual(page.posted, [{ command: 'getAccessToken' }]);
        assert.strictEqual(page.$('#accessTokenTextArea').value, 'Loading...');
        page.receive({ command: 'showAccessToken', token: '00D!tok' });
        assert.strictEqual(page.$('#accessTokenTextArea').value, '00D!tok');
        assert.ok(!page.$('#accessToken').classList.contains('hidden'));
        assert.ok(page.$('#showTokenButton').classList.contains('hidden'));
    });

    test('org info — access link flow', () => {
        const page = orgInfoPage();
        page.posted.length = 0;
        page.click('[data-action="retrieveAccessLink"]');
        assert.deepStrictEqual(page.posted, [{ command: 'accessLink' }]);
        assert.strictEqual(page.$('#accessLinkTextArea').value, 'Loading...');
        page.receive({ command: 'showAccessLink', accessLinkUrl: 'https://x/secur/frontdoor.jsp?sid=1' });
        assert.strictEqual(page.$('#accessLinkTextArea').value, 'https://x/secur/frontdoor.jsp?sid=1');
    });

    test('org info — SOQL query message and result display', () => {
        const page = orgInfoPage();
        page.posted.length = 0;
        page.$('#queryTextArea').value = 'SELECT Id FROM Account';
        page.$('#queryLimit').value = '25';
        page.click('#radio-json');
        page.click('[data-action="executeQuery"]');
        assert.deepStrictEqual(page.posted, [{ command: 'query', soql: 'SELECT Id FROM Account', limit: '25', format: 'json' }]);
        assert.strictEqual(page.$('#queryResultsTextArea').value, 'Executing query...');
        page.receive({ command: 'showQueryResults', data: '<b>row</b>\n1' });
        assert.strictEqual(page.$('#queryResultsTextArea').value, '<b>row</b>\n1');
    });

    test('org info — REST body area follows the method and the call carries method, url and body', () => {
        const page = orgInfoPage();
        assert.ok(page.$('#restBody').classList.contains('hidden'));
        page.click('#radio-post');
        assert.ok(!page.$('#restBody').classList.contains('hidden'));
        assert.ok(!page.$('#restBodyTextArea').classList.contains('hidden'));
        page.$('#restCallUrl').value = '/services/data/v60.0/sobjects/Account';
        page.$('#restBodyTextArea').value = '{"Name":"Acme"}';
        page.posted.length = 0;
        page.click('[data-action="executeRestCall"]');
        assert.deepStrictEqual(page.posted, [{ command: 'restCall', url: '/services/data/v60.0/sobjects/Account', method: 'POST', body: '{"Name":"Acme"}' }]);
        assert.strictEqual(page.$('#restResults').textContent, 'Loading...');
        page.click('#radio-get');
        assert.ok(page.$('#restBody').classList.contains('hidden'));
        page.click('[data-action="clearRestResults"]');
        assert.strictEqual(page.$('#restResults').textContent, '');
        assert.ok(page.$('#restResultsLabel').classList.contains('hidden'));
    });

    test('org info — REST results are rendered as data, errors included, never as HTML', () => {
        const page = orgInfoPage();
        page.receive({ command: 'showRestCallResults', body: { error: '<img src=x onerror=alert(1)>', html: '</script><b>x</b>', nested: { deep: '<img src=y onerror=alert(2)>' } } });
        const results = page.$('#restResults');
        assert.strictEqual(results.querySelectorAll('img, b, script').length, 0);
        assert.ok(results.textContent.includes('<img src=x onerror=alert(1)>'));
        assert.ok(results.textContent.includes('</script><b>x</b>'));
        // nested nodes are built lazily: expanding them must stay inert as well
        results.querySelector('a.disclosure').click();
        results.querySelectorAll('a.disclosure').forEach((a: any) => a.click());
        assert.strictEqual(results.querySelectorAll('img, b, script').length, 0);
        assert.ok(results.textContent.includes('<img src=y onerror=alert(2)>'));
        page.receive({ command: 'showRestCallResults', body: [1, 2, 3] });
        assert.ok(!page.$('#restResults').textContent.includes('onerror'), 'previous results are replaced');
    });

    test('org info — hostile release labels never create elements', () => {
        const page = orgInfoPage();
        const hostile = '<img src=x onerror="window.pwned=1">';
        page.receive({ command: 'setRelease', release: hostile, apiVersion: hostile, restUrl: '/services/data/v60.0' });
        assert.strictEqual(page.$('#orgRelease').querySelectorAll('img').length, 0);
        assert.strictEqual(page.$('#orgRelease').textContent, hostile);
        assert.strictEqual(page.$('#apiVersion').textContent, hostile);
        assert.strictEqual(page.$('#restCallUrl').value, '/services/data/v60.0');
        assert.strictEqual(page.window.pwned, undefined);
    });

    test('org info — a release message without url keeps the current url (N/A case)', () => {
        const page = orgInfoPage();
        page.$('#restCallUrl').value = '/services/data/v59.0';
        page.receive({ command: 'setRelease', release: 'N/A', apiVersion: 'N/A' });
        assert.strictEqual(page.$('#restCallUrl').value, '/services/data/v59.0');
    });

    test('org info — malformed or unknown inbound messages are ignored', () => {
        const page = orgInfoPage();
        const before = page.document.body.innerHTML;
        for (const m of [undefined, null, 'x', 5, {}, { command: 5 }, { command: 'nope' }, { command: '__proto__' }]) {
            page.receive(m);
        }
        assert.strictEqual(page.document.body.innerHTML, before);
    });

    test('org info — clicks on elements without a known action do nothing', () => {
        const page = orgInfoPage();
        page.posted.length = 0;
        const button = page.document.createElement('button');
        button.dataset.action = 'constructor';
        page.document.body.appendChild(button);
        button.click();
        page.document.body.click();
        assert.deepStrictEqual(page.posted, []);
    });

    test('org info — non scratch orgs have no scratch-only controls', () => {
        const page = orgInfoPage({ devHubUsername: '' });
        assert.strictEqual(page.$('[data-command="delete"]'), null);
        assert.strictEqual(page.$('[data-action="retrieveAccessLink"]'), null);
        assert.ok(page.$('details[hidden]'), 'REST section is hidden');
    });

    // ------------------------------------------------------------------ results page
    test('results — asks the host for the results when loaded', () => {
        assert.deepStrictEqual(resultsPage().posted, [{ command: 'ready' }]);
    });

    test('results — JSON is rendered as an explorable tree', () => {
        const page = resultsPage();
        page.receive({ command: 'updateResults', results: JSON.stringify({ status: 0, result: { success: true, items: [1, 2] } }) });
        const text = page.$('#results').textContent;
        assert.ok(text.includes('"status"') && text.includes('"result"'), text);
        const toggles = page.$('#results').querySelectorAll('a.disclosure');
        assert.ok(toggles.length > 0, 'collapsible nodes');
        toggles.forEach((a: any) => a.click());
        assert.ok(page.$('#results').textContent.includes('"success"'), 'nested content appears when expanded');
    });

    test('results — non JSON output is shown as plain text, never parsed as HTML', () => {
        const page = resultsPage();
        page.receive({ command: 'updateResults', results: 'Error <img src=x onerror=alert(1)> in <script>x</script>' });
        const results = page.$('#results');
        assert.strictEqual(results.querySelectorAll('img, script').length, 0);
        assert.strictEqual(results.textContent, 'Error <img src=x onerror=alert(1)> in <script>x</script>');
    });

    test('results — JSON strings containing markup stay text; new results replace old ones', () => {
        const page = resultsPage();
        page.receive({ command: 'updateResults', results: JSON.stringify({ message: '</pre><script>alert(1)</script>' }) });
        assert.strictEqual(page.$('#results').querySelectorAll('script').length, 0);
        assert.ok(page.$('#results').textContent.includes('</pre><script>alert(1)</script>'));
        page.receive({ command: 'updateResults', results: '{"second":1}' });
        assert.ok(!page.$('#results').textContent.includes('alert'));
        assert.ok(page.$('#results').textContent.includes('second'));
    });

    test('results — other messages are ignored', () => {
        const page = resultsPage();
        page.receive({ command: 'updateResults', results: '{"a":1}' });
        const before = page.$('#results').innerHTML;
        for (const m of [undefined, null, 'x', {}, { command: 'other', results: '{"b":2}' }]) {
            page.receive(m);
        }
        assert.strictEqual(page.$('#results').innerHTML, before);
    });
});
