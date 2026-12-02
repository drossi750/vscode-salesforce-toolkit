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

import * as vscode from 'vscode';
import * as path from 'path';
import * as utilities from './utilities';
import { getExtensionPath, refreshOrgList, setScratch, executeLocalTests, executeDeployment } from './extension';
import { getContext, getOrgDataProvider } from './extension';
import { OrgInfo, UserDetailResult, ReleaseVersionResult } from './interfaces';
import { window, ProgressLocation } from 'vscode';
import { loadFromTemplate, raw } from './utilities';
import * as sfcli from './sfcli';
import { buildCsp, createNonce } from './html';
import { httpsRequest } from './http';
import { resolveRestUrl } from './salesforceUrl';
import { isAllowedHttpMethod, isAllowedQueryFormat, isPlainObject, isSafeAlias, isSafeUsername, parseBoundedInt, validateRestBody, validateSoql } from './validators';

const MAX_QUERY_LIMIT = 50000;
const MAX_RAW_RESPONSE_CHARS = 2000;

/**
 * Manages Org Info webpanels
 */
export class OrgInfoPanel {
    public static currentPanel: OrgInfoPanel | undefined;
    public static readonly viewType = 'orgInfo';
    private readonly _panel: vscode.WebviewPanel;
    private readonly _orgInfo: OrgInfo;
    private _disposables: vscode.Disposable[] = [];
    private panelDisposed = true;

    /**
     * Entry point for instantiation
     * @param orgInfo Org Information to whow in the webview
     */
    public static createOrShow(orgInfo: OrgInfo) {
        const column = vscode.window.activeTextEditor
            ? vscode.window.activeTextEditor.viewColumn
            : undefined;

        // Try to reuse current panel, if built on the same org
        if (OrgInfoPanel.currentPanel?._orgInfo === orgInfo) {
            OrgInfoPanel.currentPanel._panel.reveal(column);
            return;
        }

        OrgInfoPanel.currentPanel?.dispose();

        const panel = vscode.window.createWebviewPanel(
            OrgInfoPanel.viewType,
            'Org Info',
            column || vscode.ViewColumn.One,
            {
                enableScripts: true,
                enableFindWidget: true,
                retainContextWhenHidden: true,
                localResourceRoots: [vscode.Uri.file(path.join(getExtensionPath(), 'resources'))]
            }
        );

        OrgInfoPanel.currentPanel = new OrgInfoPanel(panel, orgInfo);
    }

    /**
     * Private constructor. Instantiation through static createOrShow() method.
     * @param panel
     * @param orgInfo
     */
    private constructor(panel: vscode.WebviewPanel, orgInfo: OrgInfo) {
        this._panel = panel;
        this._orgInfo = orgInfo;

        // Set the webview's initial html content
        this._panel.webview.html = this._getHtmlForWebview(this._panel.webview, orgInfo);

        // Listen for when the panel is disposed
        this._panel.onDidDispose(() => this.dispose(), null, this._disposables);

        // Update the content based on view changes
        this._panel.onDidChangeViewState(
            _e => {
                if (this._panel.visible) {
                    this._panel.webview.html = this._getHtmlForWebview(this._panel.webview, orgInfo);
                }
            },
            null,
            this._disposables
        );

        // Handle messages from the webview
        this._panel.webview.onDidReceiveMessage(async message => this.processReceivedMessage(message), null, this._disposables);

        // Track the disposed status of the panel
        this.panelDisposed = false;
    }

    /**
     * Make sure to dispose related disposables
     */
    public dispose() {
        this.panelDisposed = true;
        this._panel.dispose();
        while (this._disposables.length) {
            const x = this._disposables.pop();
            if (x) {
                x.dispose();
            }
        }
    }

    /**
     * Dispose if any panel
     */
    public static disposeIfVisible() {
        if (OrgInfoPanel.currentPanel) {
            OrgInfoPanel.currentPanel.dispose();
        }
    }

    /**
     * Process and return the html to be rendered in the webview.
     * All values are HTML-escaped by the template engine; only the fragments built here are marked as raw.
     * @param webview Used to generate URIs for static resources
     * @param orgInfo Org Info to expand in the webview
     */
    private _getHtmlForWebview(webview: vscode.Webview, orgInfo: OrgInfo) {
        const resource = (...segments: string[]) => webview.asWebviewUri(vscode.Uri.file(path.join(getExtensionPath(), 'resources', ...segments))).toString();
        const htmlDir = path.join(getExtensionPath(), 'resources', 'html');
        const imgAttributes = 'width="16" height="16" align="baseline"';
        const redCircleImg = `<img alt="Org expired!" src="${resource('red.png')}" ${imgAttributes}/>`;
        const greenCircleImg = `<img alt="Not yet expired" src="${resource('green.png')}" ${imgAttributes}/>`;
        const activeSpan = `<span class="active">&nbsp;Active</span>`;
        const expiredSpan = `<span class="expired">&nbsp;Expired</span>`;
        const nonce = createNonce();

        let varWrapper: any = {
            nonce: nonce,
            csp: buildCsp(webview.cspSource, nonce),
            cssFile: resource('html', 'scripts', 'styles.css'),
            jsFile: resource('html', 'scripts', 'org_info.js'),
            renderjsonFile: resource('html', 'scripts', 'renderjson.js'),
            // The access token is deliberately NOT rendered: the webview requests it on demand.
            orgInfo: { ...orgInfo, accessToken: '' },
            orgType: orgInfo?.isDevHub ? 'Dev Hub' : orgInfo?.devHubUsername ? 'Scratch Org' : 'Sandbox',
            orgLabelClass: orgInfo?.isDevHub ? 'label-red' : orgInfo?.devHubUsername ? 'label-blue' : 'label-green',
            sourceSnapshot: orgInfo.snapshot ? orgInfo.snapshot : 'N/A',
            expirationStatus: raw(orgInfo.isExpired ? redCircleImg + expiredSpan : greenCircleImg + activeSpan),
            scratchOrgInfoFragment: raw(''),
            scratchOrgActionsFragment: raw(''),
            adminActionsFragment: raw(''),
            restApiSection: raw(orgInfo?.devHubUsername ? '' : 'hidden')
        };

        if (orgInfo?.devHubUsername) {
            varWrapper.scratchOrgInfoFragment = raw(loadFromTemplate(path.join(htmlDir, '_scratch-org-info.html'), varWrapper));
            varWrapper.scratchOrgActionsFragment = raw(loadFromTemplate(path.join(htmlDir, '_scratch-org-actions.html'), varWrapper));
        }

        if (this.adminActionsEnabled()) {
            varWrapper.adminActionsFragment = raw(loadFromTemplate(path.join(htmlDir, '_admin-actions.html'), varWrapper));
        }

        return loadFromTemplate(path.join(htmlDir, 'org-info-template.html'), varWrapper);
    }

    private adminActionsEnabled(): boolean {
        return !!vscode.workspace.getConfiguration().get('sftk.enableSysAdminActions');
    }

    private isScratchOrg(): boolean {
        return !!this._orgInfo.devHubUsername;
    }

    /**
     * Posts a message to the webview, unless the panel has been closed in the meantime.
     */
    private post(message: any) {
        if (!this.panelDisposed) {
            this._panel.webview.postMessage(message);
        }
    }

    /**
     * Returns the validated username of the org shown in this panel, or undefined (with an error notification).
     */
    private username(): string | undefined {
        if (isSafeUsername(this._orgInfo.username)) {
            return this._orgInfo.username;
        }
        vscode.window.showErrorMessage('The org username has an unexpected format and cannot be used with the Salesforce CLI.');
        return undefined;
    }

    /**
     * Process messages sent from the Webview. The message comes from a script context and is therefore untrusted:
     * shape, command and every payload field are validated here before anything is executed.
     * @param message JSON Message from the Webview
     */
    private async processReceivedMessage(message: unknown) {
        if (!isPlainObject(message) || typeof message.command !== 'string') {
            utilities.log('Ignored malformed message from the webview.');
            return;
        }
        let orgname = this._orgInfo.alias ? this._orgInfo.alias : this._orgInfo.username;
        switch (message.command) {
            case 'open':
                vscode.commands.executeCommand('sftk.openOrg', this._orgInfo);
                return;
            case 'setup':
                vscode.commands.executeCommand('sftk.openOrgSetup', this._orgInfo);
                return;
            case 'logout':
                vscode.commands.executeCommand('sftk.logout', this._orgInfo);
                return;
            case 'delete':
                if (this.isScratchOrg()) {
                    vscode.commands.executeCommand('sftk.deleteScratch', this._orgInfo);
                }
                return;
            case 'accessLink':
                if (this.isScratchOrg()) {
                    await this.generateAndShowAccessLink();
                }
                return;
            case 'getAccessToken':
                await this.sendAccessToken();
                return;
            case 'query':
                await this.executeQueryAndShowResults(message);
                return;
            case 'deploy':
                if (this.isScratchOrg()) {
                    await this.deploySource(orgname, message);
                }
                return;
            case 'retrieve':
                if (this.isScratchOrg()) {
                    await this.retrieveSource(orgname, message);
                }
                return;
            case 'fetchReleaseVersion':
                await this.fetchReleaseVersion(orgname);
                return;
            case 'setAlias':
                await this.setOrgAlias(message);
                return;
            case 'restCall':
                if (this.isScratchOrg()) {
                    await this.executeRestCall(message);
                }
                return;
            case 'deploymentStatus':
                vscode.commands.executeCommand('sftk.openOrgDeploymentStatus', this._orgInfo);
                return;
            case 'runLocalTests':
                if (this.adminActionsEnabled()) {
                    await executeLocalTests(this._orgInfo);
                }
                return;
            case 'deploySpecific':
                if (this.adminActionsEnabled()) {
                    await executeDeployment(this._orgInfo, false);
                }
                return;
            default:
                utilities.log(`Ignored unknown webview command '${String(message.command).substring(0, 40)}'.`);
        }
    }

    /**
     * Sets the alias for the current org.
     *
     * @param message JSON message from the webview. Holds the org alias to set.
     */
    private async setOrgAlias(message: Record<string, unknown>) {
        const oldAlias = this._orgInfo.alias;
        const newAlias = message.alias;
        const username = this.username();

        if (!username) {
            return;
        }
        if (!isSafeAlias(newAlias)) {
            vscode.window.showErrorMessage('Invalid alias: use letters, digits, "_" and "-" (max 80 characters, must not start with "-").');
            return;
        }
        if (oldAlias === newAlias) {
            return;
        }

        const isDefaultScratch = this._orgInfo.defaultMarker === '(U)';
        let currentOrg = getOrgDataProvider().getOrgByUsername(this._orgInfo.username);
        await window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: `Updating alias...`,
            cancellable: false
        }, async (_progress, _token) => {
            if (oldAlias && !oldAlias.startsWith('-')) {
                const unsetArgs = ['alias', 'unset', oldAlias];
                utilities.log(sfcli.formatCommand(unsetArgs));
                const unset = await sfcli.run(unsetArgs, { cwd: utilities.getWorkspaceRoot() });
                if (unset.error) {
                    vscode.window.showErrorMessage('Error unsetting old alias. Check debug log.');
                    utilities.log(unset.stderr);
                    return;
                }
            }
            const setArgs = ['alias', 'set', `${newAlias}=${username}`];
            utilities.log(sfcli.formatCommand(setArgs));
            const set = await sfcli.run(setArgs, { cwd: utilities.getWorkspaceRoot() });
            if (set.error) {
                vscode.window.showErrorMessage('Error setting alias. Check debug log.');
                utilities.log(set.stderr);
                return;
            }
            this._orgInfo.alias = newAlias;
            if (isDefaultScratch) {
                if (currentOrg) {
                    currentOrg.alias = newAlias;
                    setScratch(currentOrg);
                } else {
                    vscode.window.showErrorMessage(`Unexpected error: org ${this._orgInfo.username} not found.`);
                }
            } else {
                refreshOrgList();
            }
        });
    }

    /**
     * Retrieves the org details (including a fresh access token) from the CLI. The output is never logged.
     */
    private async fetchOrgDetail(): Promise<UserDetailResult | undefined> {
        const username = this.username();
        if (!username) {
            return undefined;
        }
        const args = ['org', 'display', '-o', username, '--verbose', '--json'];
        utilities.log(sfcli.formatCommand(args));
        const result = await sfcli.run(args, { cwd: utilities.getWorkspaceRoot() });
        const detail = result.error ? undefined : sfcli.parseJsonSafe<UserDetailResult>(result.stdout);
        if (!detail?.result?.accessToken) {
            const errorMessage = sfcli.cliErrorMessage(result, 'Unable to retrieve the org details.');
            vscode.window.showErrorMessage(errorMessage);
            utilities.log(errorMessage);
            return undefined;
        }
        return detail;
    }

    /**
     * Sends the access token to the webview, on explicit user request only.
     */
    private async sendAccessToken() {
        const detail = await this.fetchOrgDetail();
        if (detail) {
            this.post({ command: 'showAccessToken', token: detail.result.accessToken });
        }
    }

    /**
     * Executes a REST API call against the org and posts the result to the webview.
     * The target is restricted to https://<instance host>/services/...: the OAuth token can not be sent anywhere else.
     *
     * @param message JSON message from the webview: url (path), method and, for POST/PUT/PATCH, an optional JSON body
     */
    private async executeRestCall(message: Record<string, unknown>) {
        const fail = (reason: string) => this.post({ command: 'showRestCallResults', body: { error: reason } });
        if (!isAllowedHttpMethod(message.method)) {
            fail('HTTP method not allowed.');
            return;
        }
        const target = resolveRestUrl(this._orgInfo.instanceUrl, message.url);
        if (!target.ok) {
            fail(target.reason);
            return;
        }
        const requestBody = validateRestBody(message.method, message.body);
        if (!requestBody.ok) {
            fail(requestBody.reason);
            return;
        }
        const detail = await this.fetchOrgDetail();
        if (!detail) {
            fail('Unable to retrieve the access token.');
            return;
        }
        utilities.log(`Executing REST call ${message.method} - ${target.url.pathname}`);
        try {
            const response = await httpsRequest(target.url, {
                method: message.method,
                headers: {
                    'Authorization': `OAuth ${detail.result.accessToken}`,
                    'Content-Type': 'application/json; charset=UTF-8',
                    'Accept': 'application/json'
                },
                body: requestBody.body
            });
            const parsed = response.body.trim() === '' ? { statusCode: response.statusCode } : sfcli.parseJsonSafe<any>(response.body);
            if (parsed === undefined) {
                utilities.log(`REST call returned a non-JSON response (HTTP ${response.statusCode}).`);
                fail(`The response (HTTP ${response.statusCode}) is not JSON: ${response.body.substring(0, MAX_RAW_RESPONSE_CHARS)}`);
                return;
            }
            this.post({ command: 'showRestCallResults', body: parsed });
        } catch (e) {
            utilities.log(`REST call failed: ${(e as Error).message}`);
            fail((e as Error).message);
            utilities.promptAndShowErrorLog(`REST API call ended with an error.\nCheck output logs.`);
        }
    }

    /**
     * Execute a REST API call to retrieve all the versions available. Then, retrieve the highest version available (latest release) and posts
     * a message back to the webview to populate the corresponding label. This call doesn't need authentication header...
     *
     * @param orgname username of the org for which to retrieve the Release Version
     */
    private async fetchReleaseVersion(orgname: string) {
        const unavailable = () => this.post({ command: 'setRelease', release: 'N/A', apiVersion: 'N/A' });
        const target = resolveRestUrl(this._orgInfo.instanceUrl, '/services/data');
        if (!target.ok) {
            utilities.log(`Release version not retrieved: ${target.reason}`);
            unavailable();
            return;
        }
        utilities.log(`Executing REST call GET - ${target.url.href}`);
        try {
            const response = await httpsRequest(target.url, {
                method: 'GET',
                headers: { 'Content-Type': 'application/json; charset=UTF-8', 'Accept': 'application/json' }
            });
            const body = sfcli.parseJsonSafe<ReleaseVersionResult[]>(response.body);
            if (response.statusCode !== 200 || !Array.isArray(body) || body.length === 0) {
                throw new Error(`Unexpected response (HTTP ${response.statusCode}).`);
            }
            const lastVersion = body.reduce((a, b) => (parseFloat(a.version) > parseFloat(b.version) ? a : b));
            this.post({ command: 'setRelease', release: String(lastVersion.label), apiVersion: String(lastVersion.version), restUrl: String(lastVersion.url) });
        } catch (e) {
            utilities.log(`Error retrieving release version: ${(e as Error).message}`);
            unavailable();
            utilities.promptAndShowErrorLog(`REST API call to ${orgname} ended with an error.\nCheck output logs.`);
        }
    }

    /**
     * Asks the user to confirm a state-changing operation.
     */
    private async confirm(question: string, action: string): Promise<boolean> {
        return (await vscode.window.showWarningMessage(question, { modal: true }, action)) === action;
    }

    /**
     * Retrieve the source from the given org.
     *
     * @param orgname username of the source org from which to retrieve the code
     * @param message JSON message from the webview. Holds additional options (e.g. overwrite toggle)
     */
    private async retrieveSource(orgname: string, message: Record<string, unknown>) {
        const username = this.username();
        if (!username) {
            return;
        }
        const overwrite = message.overwrite === 'overwrite';
        if (overwrite && !await this.confirm(`Retrieve source from ${orgname} and overwrite conflicting local changes?`, 'Retrieve')) {
            return;
        }
        const args = ['project', 'retrieve', 'start', ...(overwrite ? ['--ignore-conflicts'] : []), '-o', username, '--json'];
        await this.runSourceCommand(args, `Retrieving source from ${orgname}`, `Source retrieval from ${orgname}`, false);
    }

    /**
     * Deploy the source to the target org.
     *
     * @param orgname username of the target org for the deployment
     * @param message JSON message from the webview. Holds additional options (e.g. overwrite toggle)
     */
    private async deploySource(orgname: string, message: Record<string, unknown>) {
        const username = this.username();
        if (!username) {
            return;
        }
        const overwrite = message.overwrite === 'overwrite';
        const question = `Deploy the local source to ${orgname}${overwrite ? ', overwriting conflicts' : ''}?`;
        if (!await this.confirm(question, 'Deploy')) {
            return;
        }
        const args = ['project', 'deploy', 'start', ...(overwrite ? ['--ignore-conflicts'] : []), '-o', username, '--json'];
        await this.runSourceCommand(args, `Deploying source to ${orgname}`, `Source deployment to ${orgname}`, true);
    }

    /**
     * Runs a deploy/retrieve command with progress and shows the outcome with the option to open the results panel.
     */
    private async runSourceCommand(args: string[], progressTitle: string, label: string, errorMayBeOnStdout: boolean) {
        await window.withProgress({
            location: ProgressLocation.Notification,
            title: progressTitle,
            cancellable: false
        }, async (_progress, _token) => {
            const command = sfcli.formatCommand(args);
            utilities.log(command);
            const result = await sfcli.run(args, { cwd: utilities.getWorkspaceRoot() });
            if (result.error) {
                // Salesforce CLI sometimes sends errors over stdout..... ¯\_(ツ)_/¯
                const output = errorMayBeOnStdout && !result.stderr ? result.stdout : result.stderr;
                utilities.promptAndShowErrorResultsPanel(`${label} ended with an error.`, command, output);
                utilities.log(result.stdout);
                utilities.log(result.stderr);
            } else {
                utilities.promptAndShowInfoResultsPanel(`${label} executed.`, command, result.stdout);
                utilities.log(result.stdout);
            }
        });
    }

    /**
     * Executes the query from the webview, and when done, sends the message back to the webview with th results to render.
     *
     * @param message Message from the webview, contains the query to execute and additional options.
     */
    private async executeQueryAndShowResults(message: Record<string, unknown>) {
        const showResults = (data: string) => this.post({ command: 'showQueryResults', data });
        const soql = validateSoql(message.soql);
        const limit = parseBoundedInt(message.limit, 1, MAX_QUERY_LIMIT);
        const format = message.format;
        const username = this.username();
        if (!soql) {
            showResults('Invalid query: only SELECT statements are supported.');
            return;
        }
        if (limit === undefined) {
            showResults(`Invalid limit: use a whole number between 1 and ${MAX_QUERY_LIMIT}.`);
            return;
        }
        if (!isAllowedQueryFormat(format)) {
            showResults('Invalid output format.');
            return;
        }
        if (!username) {
            return;
        }
        const args = ['data', 'query', '-o', username, '-q', `${soql} LIMIT ${limit}`, '-r', format];
        utilities.log(sfcli.formatCommand(args));
        const result = await sfcli.run(args, { cwd: utilities.getWorkspaceRoot() });
        if (result.error) {
            vscode.window.showErrorMessage('Error in SOQL execution, check the query');
            utilities.log(result.stderr);
            showResults(sfcli.cliErrorMessage(result, 'The query failed.'));
        } else {
            utilities.log(`Query executed successfully.`);
            showResults(result.stdout);
        }
    }

    /**
     * Generates the access link using the session id. When done, posts the callback message to the webview for rendering.
     */
    private async generateAndShowAccessLink() {
        const detail = await this.fetchOrgDetail();
        if (!detail) {
            return;
        }
        const target = resolveRestUrl(detail.result.instanceUrl, '/services/');
        if (!target.ok) {
            vscode.window.showErrorMessage(`Unable to generate the access link: ${target.reason}`);
            return;
        }
        const accessLinkUrl = `${target.url.origin}/secur/frontdoor.jsp?sid=${encodeURIComponent(detail.result.accessToken)}`;
        this.post({ command: 'showAccessLink', accessLinkUrl: accessLinkUrl });
    }
}
