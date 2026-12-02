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
import { Org } from './orgdataprovider';
import { DeploymentResult, OrgInfo, OrgListResult } from './interfaces';
import * as sfcli from './sfcli';
import { requireOrgDataProvider } from './context';
import { isSafeAlias, isSafeConfigFileName, isSafeRelativePath, isSafeUsername, parseBoundedInt } from './validators';

/**
 * Commands that drive the Salesforce CLI on behalf of the user. Every value that reaches the CLI is validated first and passed
 * as a separate argument (see sfcli.ts).
 */

const DEFAULT_SCRATCH_TIMEOUT_MINUTES = 5;
const MAX_SCRATCH_TIMEOUT_MINUTES = 120;
const MAX_SCRATCH_DURATION_DAYS = 30;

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
export async function runSf(args: string[]): Promise<sfcli.SfResult> {
    utilities.log(sfcli.formatCommand(args));
    return sfcli.run(args, { cwd: utilities.getWorkspaceRoot() });
}

/**
 * Runs a CLI command that only needs an error notification on failure and a follow-up on success.
 *
 * @returns true when the command succeeded
 */
async function runAndNotify(args: string[], messages: { failure: string; success?: string }, onSuccess?: (result: sfcli.SfResult) => void): Promise<boolean> {
    const result = await runSf(args);
    if (result.error) {
        vscode.window.showErrorMessage(messages.failure);
        utilities.log(result.stderr);
        return false;
    }
    if (messages.success) {
        vscode.window.showInformationMessage(messages.success);
    }
    onSuccess?.(result);
    return true;
}

/**
 * Triggers the refresh of the treeview, using the data already in the orgdataprovider (no new dx execution)
 */
export function refreshOrgList() {
    requireOrgDataProvider().populateOrgList();
}

/**
 * Select configuration file
 */
export async function selectConfigFile(configFiles: string[] | Thenable<string[]>) {
    return vscode.window.showQuickPick(configFiles, {
        placeHolder: 'Scratch org configuration file...'
    });
}

/**
 * Asks for a scratch org alias until a valid, unused one is entered. Returns undefined when the user cancels.
 */
async function promptForAlias(): Promise<string | undefined> {
    for (; ;) {
        const input = await utilities.promptUserInput('Scratch Org Alias');
        if (!input) {
            return undefined;
        }
        const candidate = input.replace(/[^A-Za-z0-9-]/g, '_');
        const orgByAlias = requireOrgDataProvider().getOrgByAlias(candidate);
        if (!isSafeAlias(candidate)) {
            vscode.window.showErrorMessage('The alias must start with a letter or a digit and be at most 80 characters long.');
        } else if (orgByAlias !== undefined) {
            vscode.window.showErrorMessage(`Alias ${candidate} is already in use for '${orgByAlias.username}'.`);
        } else {
            return candidate;
        }
    }
}

/** What the user has to provide to create a scratch org. */
interface ScratchOrgRequest {
    configFile: string;
    alias: string;
    durationDays: number;
}

/**
 * Collects the scratch org definition file, alias and duration. Returns undefined when the user cancels or enters an invalid value
 * (after telling them why).
 */
async function promptForScratchOrgRequest(): Promise<ScratchOrgRequest | undefined> {
    const scratchOrgConfigFiles = await vscode.workspace.findFiles('config/*', '', 5);
    const configFiles: string[] = (scratchOrgConfigFiles || [])
        .map(f => f.path.substring(f.path.lastIndexOf('/') + 1))
        .filter(isSafeConfigFileName);
    if (configFiles.length === 0) {
        utilities.log('No scratch org configuration files found.');
        vscode.window.showInformationMessage('No scratch org definition files (*.json) found in the config/ folder.');
        return undefined;
    }
    const configFile = await selectConfigFile(configFiles);
    if (!configFile) {
        return undefined;
    }
    const alias = await promptForAlias();
    if (!alias) {
        return undefined;
    }
    const durationInput = await utilities.promptUserInput('Duration (in days)');
    if (!durationInput) {
        return undefined;
    }
    const durationDays = parseBoundedInt(durationInput, 1, MAX_SCRATCH_DURATION_DAYS);
    if (durationDays === undefined) {
        vscode.window.showErrorMessage(`The duration must be a whole number of days between 1 and ${MAX_SCRATCH_DURATION_DAYS}.`);
        return undefined;
    }
    return { configFile, alias, durationDays };
}

/**
 * Create a new Scratch Org from. Requires user input.
 */
export function createScratch(): () => Promise<void> {
    return async () => {
        const timeout = parseBoundedInt(vscode.workspace.getConfiguration().get('sftk.scratchOrgTimeoutOnCreate'), 1, MAX_SCRATCH_TIMEOUT_MINUTES) ?? DEFAULT_SCRATCH_TIMEOUT_MINUTES;
        const request = await promptForScratchOrgRequest();
        if (!request) {
            return;
        }
        const args = ['org', 'create', 'scratch', '-f', `config/${request.configFile}`, '-a', request.alias, '-y', String(request.durationDays), '--json', '-w', String(timeout)];
        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: `Creating Scratch Org from config/${request.configFile}`,
            cancellable: true
        }, async (_progress, _token) => {
            const result = await runSf(args);
            if (result.error) {
                utilities.log(sfcli.cliErrorMessage(result, 'Scratch Org creation failed.'));
                utilities.promptAndShowErrorLog('Error during Scratch Org creation.');
            } else {
                const parsed = sfcli.parseJsonSafe<OrgListResult>(result.stdout);
                utilities.log('' + parsed?.status);
                requireOrgDataProvider().populateOrgList();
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
    const userChoice: string | undefined = await vscode.window.showWarningMessage(`Execution of Test or Deployment on a shared sandbox will impact the queue.\nThis may have side effects CI/CD systems using that org. Are you sure you want to proceed?`, { modal: true }, 'Yes');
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
        _progress.report({ message: `Executing ${testOnly ? 'Unit Test' : 'Deployment'}...` });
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
export async function deleteScratch(org: Org): Promise<void> {
    const username = validUsername(org);
    if (!username) {
        return;
    }
    const userChoice: string | undefined = await vscode.window.showWarningMessage(`Are you sure you want to delete the org ${org.alias} [${org.username}]?`, { modal: true }, 'Delete');
    if (userChoice !== 'Delete') {
        return;
    }
    utilities.log(`Deleted ${org.username}`);
    const provider = requireOrgDataProvider();
    await provider.removeFromTree(org);
    await runAndNotify(['org', 'delete', 'scratch', '--target-org', username, '-p', '--json'], {
        failure: `Error during deletion of Scratch Org '${org.username}'.`,
        success: `Scratch Org '${org.username}' deleted.`
    }, () => provider.populateOrgList());
}

/**
 * Command palette entry: lets the user pick one of the scratch orgs and deletes it (after the usual confirmation).
 */
export async function deleteScratchFromPalette(): Promise<void> {
    const scratchOrgs = requireOrgDataProvider().getScratchOrgs();
    if (scratchOrgs.length === 0) {
        vscode.window.showInformationMessage('There are no scratch orgs to delete.');
        return;
    }
    const choice = await vscode.window.showQuickPick(
        scratchOrgs.map(org => ({ label: org.alias || org.username, description: org.username, org })),
        { placeHolder: 'Scratch org to delete...' }
    );
    if (choice) {
        await deleteScratch(choice.org);
    }
}

/**
 * Asynchronously delete all the expired scratch orgs
 */
export function purgeScratchOrgs(): () => Promise<void> {
    return async () => {
        const userChoice: string | undefined = await vscode.window.showWarningMessage(`This action will disconnect the scratch orgs marked as expired. Do you want to proceed?`, { modal: true }, 'Yes');
        if (userChoice === 'Yes') {
            await runAndNotify(['org', 'list', '--clean', '--json'], {
                failure: `Error during cleanup of expired Scratch Orgs.`,
                success: `Expired Scratch Orgs purged.`
            }, () => requireOrgDataProvider().populateOrgList());
        }
    };
}

/**
 * Open the org selected in the browser
 */
export async function openOrg(org: Org, path?: string): Promise<void> {
    const username = validUsername(org);
    if (!username) {
        return;
    }
    await runAndNotify(['org', 'open', '-o', username, ...(path ? ['--path', path] : [])], { failure: `Error opening Org '${org.username}'.` });
}

/**
 * Logout from the selected org
 *
 * @returns true when the logout succeeded
 */
export async function logout(org: Org): Promise<boolean> {
    const username = validUsername(org);
    if (!username) {
        return false;
    }
    return runAndNotify(['org', 'logout', '--no-prompt', '--target-org', username], { failure: `Error during logout for '${org.username}'.` }, result => {
        utilities.log(result.stdout);
        requireOrgDataProvider().populateOrgList();
    });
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
 * Makes the org the default for the given `sf config` key and refreshes the tree.
 */
async function setDefaultOrg(org: Org, configKey: 'target-org' | 'target-dev-hub', failure: string): Promise<void> {
    const target = configTarget(org);
    if (!target) {
        return;
    }
    const provider = requireOrgDataProvider();
    await provider.setNewDefault(org);
    const result = await runSf(['config', 'set', `${configKey}=${target}`]);
    if (result.error) {
        vscode.window.showErrorMessage(failure);
        utilities.log(result.stderr);
    }
    utilities.log(result.stdout);
    provider.populateOrgList();
}

/**
 * Set the scratch org selected as default org
 */
export async function setScratch(org: Org): Promise<void> {
    return setDefaultOrg(org, 'target-org', `Error setting default scratch org '${org.username}'.`);
}

/**
 * Set the Dev Hub selected as default Dev Hub org
 */
export async function setDevHub(org: Org): Promise<void> {
    return setDefaultOrg(org, 'target-dev-hub', `Error setting default dev hub '${org.username}'.`);
}
