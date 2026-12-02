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
import {OrgInfo} from './interfaces';
import {OrgInfoPanel} from './orginfopanel';
import {setExtensionContext, setOrgDataProvider, getExtensionPath} from './context';
import * as commands from './cliCommands';

/**
 * Extension entry point: wires the commands of the Salesforce Toolkit to their implementations.
 */
export function activate(context: vscode.ExtensionContext) {
    utilities.loggingChannel.append("Initializing Salesforce Toolkit (SFTK) Extension...");
    setExtensionContext(context);
    // Org explorer data provider for treeview
    const orgDataProvider = new OrgDataProvider(utilities.getWorkspaceRoot(), getExtensionPath());
    setOrgDataProvider(orgDataProvider);
    vscode.window.registerTreeDataProvider('connected-orgs', orgDataProvider);

    const register = (command: string, handler: Parameters<typeof vscode.commands.registerCommand>[1]) => {
        context.subscriptions.push(vscode.commands.registerCommand(command, handler));
    };
    register('sftk.createScratch', commands.createScratch());
    register('sftk.createScratchPalette', commands.createScratch());
    register('sftk.deleteScratch', (node: Org) => commands.deleteScratch(node));
    register('sftk.deleteScratchPalette', () => commands.deleteScratchFromPalette());
    register('sftk.openOrg', (node: Org) => commands.openOrg(node));
    register('sftk.openOrgSetup', (node: Org) => commands.openOrg(node, '/lightning/setup/SetupOneHome/home'));
    register('sftk.openOrgDeploymentStatus', (node: Org) => commands.openOrg(node, '/lightning/setup/DeployStatus/home'));
    register('sftk.logout', async (node: Org) => {
        if (await commands.logout(node)) {
            OrgInfoPanel.disposeIfVisible();
        }
    });
    register('sftk.setScratch', (node: Org) => commands.setScratch(node));
    register('sftk.setDevHub', (node: Org) => commands.setDevHub(node));
    register('sftk.purgeExpiredScratchOrgs', commands.purgeScratchOrgs());
    register('sftk.showOrgInfo', (info: OrgInfo) => OrgInfoPanel.createOrShow(info));
    register('sftk.refreshExplorer', async () => commands.refreshOrgList());
    // Activate the custom tree
    vscode.commands.executeCommand('setContext', 'sftkEnabled', true);
}

export function deactivate() {
}
