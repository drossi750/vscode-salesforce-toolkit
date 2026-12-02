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
import * as utilities from './utilities';
import {Org, OrgDataProvider} from './orgdataprovider';
import {DeploymentResult, OrgInfo, OrgListResult} from './interfaces';
import * as sfcli from './sfcli';
import {isSafeAlias, isSafeConfigFileName, isSafeRelativePath, isSafeUsername, parseBoundedInt} from './validators';
import {OrgInfoPanel} from './orginfopanel';

export var _extensionPath: string;
let orgDataProvider: OrgDataProvider;
let _context: vscode.ExtensionContext;

export function activate(context: vscode.ExtensionContext) {
    utilities.loggingChannel.append("Initializing Salesforce Toolkit (SFTK) Extension...");
    _extensionPath = context.extensionPath;
    _context = context;
    // Org explorer data provider for treeview
    orgDataProvider = new OrgDataProvider(utilities.getWorkspaceRoot(), getExtensionPath());
    vscode.window.registerTreeDataProvider('connected-orgs', orgDataProvider);
    let createScratchFromExplorer = vscode.commands.registerCommand('sftk.createScratch', createScratch());
    context.subscriptions.push(createScratchFromExplorer);
    let createScratchFromPalette = vscode.commands.registerCommand('sftk.createScratchPalette', createScratch());
    context.subscriptions.push(createScratchFromPalette);
    // Delete single scratch org
    let deleteScratchFromExplorer = vscode.commands.registerCommand('sftk.deleteScratch', (node: Org) => deleteScratch(node));
    context.subscriptions.push(deleteScratchFromExplorer);
    let deleteScratchFromPalette = vscode.commands.registerCommand('sftk.deleteScratchPalette', () => {
        vscode.window.showInformationMessage('Not yet implemented.\nUse the Org Explorer!', 'Accept it', 'Deal with it');
    });
    context.subscriptions.push(deleteScratchFromPalette);
    // Open org
    let openOrgFromExplorer = vscode.commands.registerCommand('sftk.openOrg', (node: Org) => openOrg(node));
    context.subscriptions.push(openOrgFromExplorer);
    let openOrgSetupFromExplorer = vscode.commands.registerCommand('sftk.openOrgSetup', (node: Org) => openOrg(node, '/lightning/setup/SetupOneHome/home'));
    context.subscriptions.push(openOrgSetupFromExplorer);
    // Logout from Org
    let logoutFromOrg = vscode.commands.registerCommand('sftk.logout', (node: Org) => logout(node));
    context.subscriptions.push(logoutFromOrg);
    // Open deployment status page
    let openOrgDeploymentStatusFromExplorer = vscode.commands.registerCommand('sftk.openOrgDeploymentStatus', (node: Org) => openOrg(node, '/lightning/setup/DeployStatus/home'));
    context.subscriptions.push(openOrgDeploymentStatusFromExplorer);
    // Set default scratch org and dev hub
    let setScratchFromExplorer = vscode.commands.registerCommand('sftk.setScratch', (node: Org) => setScratch(node));
    context.subscriptions.push(setScratchFromExplorer);
    let setDevHubFromExplorer = vscode.commands.registerCommand('sftk.setDevHub', (node: Org) => setDevHub(node));
    context.subscriptions.push(setDevHubFromExplorer);
    // Purge all expired scratch orgs
    let purgeExpiredScratchOrgs = vscode.commands.registerCommand('sftk.purgeExpiredScratchOrgs', purgeScratchOrgs());
    context.subscriptions.push(purgeExpiredScratchOrgs);
    let showOrgInfoFromView = vscode.commands.registerCommand('sftk.showOrgInfo', (info: OrgInfo) => showOrgInfo(info));
    context.subscriptions.push(showOrgInfoFromView);
    // Refresh tree view
    let refreshExplorer = vscode.commands.registerCommand('sftk.refreshExplorer', async () => {
        refreshOrgList();
    });
    context.subscriptions.push(refreshExplorer);
    // Activate the custom tree
    vscode.commands.executeCommand('setContext', 'sftkEnabled', true);
}

export function deactivate() {
}

export function getExtensionPath() {
    return _extensionPath;
}

export function getContext() {
    return _context;
}

/**
 * Triggers the refresh of the treeview, using the data already in the orgdataprovider (no new dx execution)
 */
export function refreshOrgList() {
    orgDataProvider.populateOrgList();
}

/**
 * Returns the OrgDataProvider instance
 */
export function getOrgDataProvider() {
    return orgDataProvider;
}

/**
 * Returns the validated username of the org, or shows an error and returns undefined.
 */
function validUsername(org: { username: string }): string | undefined {
    if (isSafeUsername(org?.username)) {
        return org.username;
    }
    vscode.window.showErrorMessage('The org username has an unexpected format and cannot be used with the Salesforce CLI.');
    return undefined;
}

/**
 * Runs an sf CLI command in the workspace root, logging the (redacted) command line.
 */
async function runSf(args: string[]): Promise<sfcli.SfResult> {
    utilities.log(sfcli.formatCommand(args));
    return sfcli.run(args, {cwd: utilities.getWorkspaceRoot()});
}

/**
 * Create a new Scratch Org from. Requires user input.
 */
function createScratch(): (...args: any[]) => any {
    return async () => {
        const timeout = parseBoundedInt(vscode.workspace.getConfiguration().get('sftk.scratchOrgTimeoutOnCreate'), 1, 120) ?? 5;
        const scratchOrgConfigFiles = await vscode.workspace.findFiles('config/*', '', 5);
        const configFiles: string[] = (scratchOrgConfigFiles || [])
            .map(f => f.path.substring(f.path.lastIndexOf('/') + 1))
            .filter(isSafeConfigFileName);
        if (configFiles.length === 0) {
            utilities.log('No scratch org configuration files found.');
            vscode.window.showInformationMessage('No scratch org definition files (*.json) found in the config/ folder.');
            return;
        }
        const configFile = await selectConfigFile(configFiles);
        if (!configFile) {
            return;
        }

        let alias: string | undefined;
        while (alias === undefined) {
            const input = await utilities.promptUserInput('Scratch Org Alias');
            if (!input) {
                return;
            }
            const candidate = input.replace(/[^A-Za-z0-9-]/g, '_');
            const orgByAlias = orgDataProvider.getOrgByAlias(candidate);
            if (!isSafeAlias(candidate)) {
                vscode.window.showErrorMessage('The alias must start with a letter or a digit and be at most 80 characters long.');
            } else if (orgByAlias !== undefined) {
                vscode.window.showErrorMessage(`Alias ${candidate} is already in use for '${orgByAlias.username}'.`);
            } else {
                alias = candidate;
            }
        }

        const durationInput = await utilities.promptUserInput('Duration (in days)');
        if (!durationInput) {
            return;
        }
        const durationDays = parseBoundedInt(durationInput, 1, 30);
        if (durationDays === undefined) {
            vscode.window.showErrorMessage('The duration must be a whole number of days between 1 and 30.');
            return;
        }

        const args = ['org', 'create', 'scratch', '-f', `config/${configFile}`, '-a', alias, '-y', String(durationDays), '--json', '-w', String(timeout)];
        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: `Creating Scratch Org from config/${configFile}`,
            cancellable: true
        }, async (_progress, _token) => {
            const result = await runSf(args);
            if (result.error) {
                utilities.log(sfcli.cliErrorMessage(result, 'Scratch Org creation failed.'));
                utilities.promptAndShowErrorLog('Error during Scratch Org creation.');
            } else {
                const parsed = sfcli.parseJsonSafe<OrgListResult>(result.stdout);
                utilities.log('' + parsed?.status);
                orgDataProvider.populateOrgList();
                utilities.promptAndShowInfoLog('Scratch Org created successfully.');
            }
        });
    };
}

/**
 * Executes unit tests "RunLocalTests" with a simulated deployment, against the target org.
 *
 * @param orgInfo the org against which execute the local tests.
 */
export async function executeLocalTests(orgInfo: OrgInfo): Promise<void> {
    return executeDeployment(orgInfo, true);
}

/**
 * Executes real or simulated deployment, against the target org.
 *
 * @param orgInfo the org against which execute the local tests.
 * @param testOnly whether to execute a real deployment or just simulate one
 */
export async function executeDeployment(orgInfo: OrgInfo, testOnly: boolean): Promise<void> {
    const userChoice: string | undefined = await vscode.window.showWarningMessage(`Execution of Test or Deployment on a shared sandbox will impact the queue.\nThis may have side effects CI/CD systems using that org. Are you sure you want to proceed?`, {modal: true}, 'Yes');
    if (userChoice !== 'Yes') {
        return;
    }
    const username = validUsername(orgInfo);
    if (!username) {
        return;
    }
    const packageDirectory = utilities.getDefaultPackageDirectory();
    if (!isSafeRelativePath(packageDirectory)) {
        vscode.window.showErrorMessage(`No valid default package directory found in ${utilities.sfdxProjectFile}.`);
        return;
    }
    const operationTitle = `${testOnly ? 'Unit Test' : 'Deployment'} -> ${orgInfo.alias ? orgInfo.alias : orgInfo.orgId}`;
    const args = ['project', 'deploy', 'start', '-d', packageDirectory, '-l', 'RunLocalTests', '-o', username, ...(testOnly ? ['-c'] : []), '-w', '90', '--json'];
    await vscode.window.withProgress({
        location: vscode.ProgressLocation.Notification,
        title: operationTitle,
        cancellable: false
    }, async (_progress, _token) => {
        utilities.log(`Executing RunLocalTests on org ${orgInfo.orgId} with user ${orgInfo.username}`);
        _progress.report({message: `Executing ${testOnly ? 'Unit Test' : 'Deployment'}...`});
        const result = await runSf(args);
        if (result.error) {
            utilities.log(sfcli.cliErrorMessage(result, 'Deployment failed.'));
            utilities.promptAndShowErrorLog('Error during Unit Test execution: Check logs.');
            return;
        }
        const parsed = sfcli.parseJsonSafe<DeploymentResult>(result.stdout);
        if (parsed?.result?.status === undefined) {
            utilities.promptAndShowErrorLog('Error during JSON output parsing.');
            utilities.log(result.stdout);
            return;
        }
        utilities.log('Test execution: ' + parsed.result.status);
        utilities.promptAndShowInfoLog(`Unit Tests result: ${parsed.result.status}`);
    });
}

/**
 * Delete a Scratch Org. May require input.
 */
async function deleteScratch(org: Org): Promise<void> {
    const username = validUsername(org);
    if (!username) {
        return;
    }
    const userChoice: string | undefined = await vscode.window.showWarningMessage(`Are you sure you want to delete the org ${org.alias} [${org.username}]?`, {modal: true}, 'Delete');
    if (userChoice === 'Delete') {
        utilities.log(`Deleted ${org.username}`);
        await orgDataProvider.removeFromTree(org);
        const result = await runSf(['org', 'delete', 'scratch', '--target-org', username, '-p', '--json']);
        if (result.error) {
            vscode.window.showErrorMessage(`Error during deletion of Scratch Org '${org.username}'.`);
            utilities.log(result.stderr);
        } else {
            vscode.window.showInformationMessage(`Scratch Org '${org.username}' deleted.`);
            orgDataProvider.populateOrgList();
        }
    }
}

/**
 * Asynchronously delete all the expired scratch orgs
 */
function purgeScratchOrgs(): (...args: any[]) => any {
    return async () => {
        const userChoice: string | undefined = await vscode.window.showWarningMessage(`This action will disconnect the scratch orgs marked as expired. Do you want to proceed?`, {modal: true}, 'Yes');
        if (userChoice === 'Yes') {
            const result = await runSf(['org', 'list', '--clean', '--json']);
            if (result.error) {
                vscode.window.showErrorMessage(`Error during cleanup of expired Scratch Orgs.`);
                utilities.log(result.stderr);
            } else {
                vscode.window.showInformationMessage(`Expired Scratch Orgs purged.`);
                orgDataProvider.populateOrgList();
            }
        }
    };
}

/**
 * Open the org selected in the browser
 */
async function openOrg(org: Org, path?: string): Promise<void> {
    const username = validUsername(org);
    if (!username) {
        return;
    }
    const result = await runSf(['org', 'open', '-o', username, ...(path ? ['--path', path] : [])]);
    if (result.error) {
        vscode.window.showErrorMessage(`Error opening Org '${org.username}'.`);
        utilities.log(result.stderr);
    }
}


/**
 * Logout from the selected org
 */
async function logout(org: Org): Promise<void> {
    const username = validUsername(org);
    if (!username) {
        return;
    }
    const result = await runSf(['org', 'logout', '--no-prompt', '--target-org', username]);
    if (result.error) {
        vscode.window.showErrorMessage(`Error during logout for '${org.username}'.`);
        utilities.log(result.stderr);
    } else {
        utilities.log(result.stdout);
        OrgInfoPanel.disposeIfVisible();
        orgDataProvider.populateOrgList();
    }
}

/**
 * Value to pass to `sf config set`: the alias when it is safe to use, otherwise the username.
 */
function configTarget(org: Org): string | undefined {
    const username = validUsername(org);
    if (!username) {
        return undefined;
    }
    return isSafeAlias(org.alias) ? org.alias : username;
}

/**
 * Set the scratch org selected as default org
 */
export async function setScratch(org: Org): Promise<void> {
    const target = configTarget(org);
    if (!target) {
        return;
    }
    await orgDataProvider.setNewDefault(org);
    const result = await runSf(['config', 'set', `target-org=${target}`]);
    if (result.error) {
        vscode.window.showErrorMessage(`Error setting default scratch org '${org.username}'.`);
        utilities.log(result.stderr);
    }
    utilities.log(result.stdout);
    orgDataProvider.populateOrgList();
}

/**
 * Set the Dev Hub selected as default Dev Hub org
 */
async function setDevHub(org: Org): Promise<void> {
    const target = configTarget(org);
    if (!target) {
        return;
    }
    await orgDataProvider.setNewDefault(org);
    const result = await runSf(['config', 'set', `target-dev-hub=${target}`]);
    if (result.error) {
        vscode.window.showErrorMessage(`Error setting default dev hub '${org.username}'.`);
        utilities.log(result.stderr);
    }
    utilities.log(result.stdout);
    orgDataProvider.populateOrgList();
}

/**
 * Show Org Info panel
 */
async function showOrgInfo(orgInfo: OrgInfo): Promise<void> {
    OrgInfoPanel.createOrShow(orgInfo);
}

/**
 * Select configuration file
 */
export async function selectConfigFile(configFiles: string[] | Thenable<string[]>) {
    const result = await vscode.window.showQuickPick(configFiles, {
        placeHolder: 'Scratch org configuration file...'
    });
    return result;
}
