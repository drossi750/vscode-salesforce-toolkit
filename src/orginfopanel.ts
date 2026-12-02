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
import { getExtensionPath, getOrgDataProvider } from './context';
import { refreshOrgList, setScratch, executeLocalTests, executeDeployment } from './cliCommands';
import { OrgInfo, UserDetailResult } from './interfaces';
import { window, ProgressLocation } from 'vscode';
import * as sfcli from './sfcli';
import { isPlainObject, isSafeAlias, isSafeUsername } from './validators';
import { resolveRestUrl } from './salesforceUrl';
import { renderOrgInfoHtml } from './orginfo/orgInfoHtml';
import { prepareRestCall, sendRestCall } from './orginfo/restService';
import { prepareQuery, queryArgs } from './orginfo/queryService';
import { fetchLatestRelease } from './orginfo/releaseService';
import { replaceAlias } from './orginfo/aliasService';
import { deployArgs, isOverwrite, retrieveArgs } from './orginfo/sourceService';

/** A message posted from the extension host to the webview. */
type WebviewMessage = { command: string; [key: string]: unknown };

/** Handler of a message sent by the webview. Gating flags are enforced here, never trusted to the webview. */
interface CommandSpec {
    scratchOnly?: boolean;
    adminOnly?: boolean;
    run: (message: Record<string, unknown>) => unknown;
}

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
     * @param webview Used to generate URIs for static resources
     * @param orgInfo Org Info to expand in the webview
     */
    private _getHtmlForWebview(webview: vscode.Webview, orgInfo: OrgInfo) {
        return renderOrgInfoHtml({
            orgInfo,
            htmlDir: path.join(getExtensionPath(), 'resources', 'html'),
            resource: (...segments: string[]) => webview.asWebviewUri(vscode.Uri.file(path.join(getExtensionPath(), 'resources', ...segments))).toString(),
            cspSource: webview.cspSource,
            adminActions: this.adminActionsEnabled()
        });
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
    private post(message: WebviewMessage) {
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
     * The commands the webview may request. A command that is not in this table is ignored.
     */
    private commands(): { [command: string]: CommandSpec } {
        const run = (command: string) => () => vscode.commands.executeCommand(command, this._orgInfo);
        return {
            open: { run: run('sftk.openOrg') },
            setup: { run: run('sftk.openOrgSetup') },
            logout: { run: run('sftk.logout') },
            deploymentStatus: { run: run('sftk.openOrgDeploymentStatus') },
            delete: { scratchOnly: true, run: run('sftk.deleteScratch') },
            accessLink: { scratchOnly: true, run: () => this.generateAndShowAccessLink() },
            getAccessToken: { run: () => this.sendAccessToken() },
            query: { run: message => this.executeQueryAndShowResults(message) },
            deploy: { scratchOnly: true, run: message => this.deploySource(message) },
            retrieve: { scratchOnly: true, run: message => this.retrieveSource(message) },
            fetchReleaseVersion: { run: () => this.fetchReleaseVersion() },
            setAlias: { run: message => this.setOrgAlias(message) },
            restCall: { scratchOnly: true, run: message => this.executeRestCall(message) },
            runLocalTests: { adminOnly: true, run: () => executeLocalTests(this._orgInfo) },
            deploySpecific: { adminOnly: true, run: () => executeDeployment(this._orgInfo, false) }
        };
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
        const table = this.commands();
        const spec = Object.prototype.hasOwnProperty.call(table, message.command) ? table[message.command] : undefined;
        if (!spec) {
            utilities.log(`Ignored unknown webview command '${message.command.substring(0, 40)}'.`);
            return;
        }
        if ((spec.scratchOnly && !this.isScratchOrg()) || (spec.adminOnly && !this.adminActionsEnabled())) {
            return;
        }
        await spec.run(message);
    }

    /** Name used in notifications: the alias when there is one. */
    private orgName(): string {
        return this._orgInfo.alias ? this._orgInfo.alias : this._orgInfo.username;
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
        const currentOrg = getOrgDataProvider()?.getOrgByUsername(this._orgInfo.username);
        await window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: `Updating alias...`,
            cancellable: false
        }, async (_progress, _token) => {
            const outcome = await replaceAlias(oldAlias, newAlias, username, utilities.getWorkspaceRoot(), args => utilities.log(sfcli.formatCommand(args)));
            if (!outcome.ok) {
                vscode.window.showErrorMessage(outcome.stage === 'unset' ? 'Error unsetting old alias. Check debug log.' : 'Error setting alias. Check debug log.');
                utilities.log(outcome.result.stderr);
                return;
            }
            this._orgInfo.alias = newAlias;
            if (!isDefaultScratch) {
                refreshOrgList();
            } else if (currentOrg) {
                currentOrg.alias = newAlias;
                setScratch(currentOrg);
            } else {
                vscode.window.showErrorMessage(`Unexpected error: org ${this._orgInfo.username} not found.`);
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
        const call = prepareRestCall(this._orgInfo.instanceUrl, message);
        if (!call.ok) {
            fail(call.reason);
            return;
        }
        const detail = await this.fetchOrgDetail();
        if (!detail) {
            fail('Unable to retrieve the access token.');
            return;
        }
        utilities.log(`Executing REST call ${call.method} - ${call.url.pathname}`);
        try {
            const outcome = await sendRestCall(call, detail.result.accessToken);
            if ('error' in outcome) {
                utilities.log(outcome.error.substring(0, 120));
                fail(outcome.error);
            } else {
                this.post({ command: 'showRestCallResults', body: outcome.body });
            }
        } catch (e) {
            utilities.log(`REST call failed: ${(e as Error).message}`);
            fail((e as Error).message);
            utilities.promptAndShowErrorLog(`REST API call ended with an error.\nCheck output logs.`);
        }
    }

    /**
     * Retrieves the highest API version published by the org and posts it to the webview to populate the release labels.
     */
    private async fetchReleaseVersion() {
        utilities.log(`Fetching the release version from ${this._orgInfo.instanceUrl}`);
        try {
            const release = await fetchLatestRelease(this._orgInfo.instanceUrl);
            this.post({ command: 'setRelease', ...release });
        } catch (e) {
            utilities.log(`Error retrieving release version: ${(e as Error).message}`);
            this.post({ command: 'setRelease', release: 'N/A', apiVersion: 'N/A' });
            utilities.promptAndShowErrorLog(`REST API call to ${this.orgName()} ended with an error.\nCheck output logs.`);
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
     * @param message JSON message from the webview. Holds additional options (e.g. overwrite toggle)
     */
    private async retrieveSource(message: Record<string, unknown>) {
        const username = this.username();
        if (!username) {
            return;
        }
        const overwrite = isOverwrite(message);
        const orgname = this.orgName();
        if (overwrite && !await this.confirm(`Retrieve source from ${orgname} and overwrite conflicting local changes?`, 'Retrieve')) {
            return;
        }
        await this.runSourceCommand(retrieveArgs(username, overwrite), `Retrieving source from ${orgname}`, `Source retrieval from ${orgname}`, false);
    }

    /**
     * Deploy the source to the target org.
     *
     * @param message JSON message from the webview. Holds additional options (e.g. overwrite toggle)
     */
    private async deploySource(message: Record<string, unknown>) {
        const username = this.username();
        if (!username) {
            return;
        }
        const overwrite = isOverwrite(message);
        const orgname = this.orgName();
        if (!await this.confirm(`Deploy the local source to ${orgname}${overwrite ? ', overwriting conflicts' : ''}?`, 'Deploy')) {
            return;
        }
        await this.runSourceCommand(deployArgs(username, overwrite), `Deploying source to ${orgname}`, `Source deployment to ${orgname}`, true);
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
        const query = prepareQuery(message);
        if (!query.ok) {
            showResults(query.reason);
            return;
        }
        const username = this.username();
        if (!username) {
            return;
        }
        const args = queryArgs(username, query);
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
