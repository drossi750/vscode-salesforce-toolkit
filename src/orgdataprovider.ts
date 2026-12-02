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
import {OrgInfo, OrgListResult} from "./interfaces";
import * as sfcli from "./sfcli";

const hubIcon = '../resources/org.png';
const sbxIcon = '../resources/sbx.png';
const scratchIcon = '../resources/scratch-ok.png';
const scratchExpiredIcon = '../resources/scratch-ko.png';
const scratchDefaultIcon = '../resources/scratch-default.png';

/**
 * Data provider for the Connected Orgs Treeview
 */
export class OrgDataProvider implements vscode.TreeDataProvider<Org> {
    private _onDidChangeTreeData: vscode.EventEmitter<Org | undefined> = new vscode.EventEmitter<Org | undefined>();
    readonly onDidChangeTreeData: vscode.Event<Org | undefined> = this._onDidChangeTreeData.event;
    private scratchOrgs: Org[] = [];
    private orgList: Org[] = [];
    private defaultDevHub: Org | undefined = undefined;

    constructor(private workspaceRoot: string, private readonly extensionPath: string) {
        this.extensionPath = extensionPath;
        this.populateOrgList();
    }

    refresh(): void {
        this._onDidChangeTreeData.fire(undefined);
    }

    getTreeItem(element: Org): vscode.TreeItem {
        return element;
    }

    getChildren(element?: Org): Promise<Org[]> {
        if (!this.workspaceRoot) {
            vscode.window.showInformationMessage('Not in a workspace root');
            return Promise.resolve([]);
        }
        if (element) {
            return Promise.resolve(this.scratchOrgs.filter(s => { return (s.orgInfo.devHubOrgId === element.orgInfo.orgId); }));
        } else {
            return Promise.resolve(this.orgList);
        }
    }

    /**
     * Returns all the scratch orgs currently known (expired ones only when 'showExpiredScratchOrgs' is on).
     */
    getScratchOrgs(): Org[] {
        return this.scratchOrgs.slice();
    }

    getDefaultDevHub(): Org | undefined {
        return this.defaultDevHub;
    }

    /**
     * Pre-sets the new selected default, while waiting the refresh operation in the background.
     */
    async setNewDefault(org: Org): Promise<void> {
        this.orgList.forEach(o => {
            if (org.type === o.type) {
                o.isDefault = org.username === o.username;
                o.updateContextValue();
            }
        });
        this.refresh();
    }

    /**
     * Pre-removes the given org from the treeview, while waiting the refresh operation in the background.
     */
    async removeFromTree(org: Org): Promise<void> {
        // The org may be a different object with the same username (e.g. coming from the info panel)
        const isSame = (o: Org) => o === org || o.username === org.username;
        this.orgList = this.orgList.filter(o => !isSame(o));
        this.scratchOrgs = this.scratchOrgs.filter(o => !isSame(o));
        this.refresh();
    }

    async populateOrgList(): Promise<void> {
        const showExpired = vscode.workspace.getConfiguration().get('sftk.showExpiredScratchOrgs');
        const args = ['org', 'list', ...(showExpired ? ['--all'] : []), '--json'];
        utilities.log(sfcli.formatCommand(args));
        const result = await sfcli.run(args, { cwd: this.workspaceRoot });
        const orgs = result.error ? undefined : sfcli.parseJsonSafe<OrgListResult>(result.stdout);
        if (result.error || !orgs || !Array.isArray(orgs.result?.nonScratchOrgs) || !Array.isArray(orgs.result?.scratchOrgs)) {
            const message = sfcli.cliErrorMessage(result, 'Unable to read the org list from the Salesforce CLI.');
            vscode.window.showErrorMessage(message);
            utilities.log(message);
        } else {
            utilities.log('Org list retrieved');
            this.loadOrgs(orgs);
        }
        this.orgList.sort((a, b) => (a.position > b.position ? 1 : -1));
        this.refresh();
    }

    /**
     * Replaces the tree content with the orgs returned by the CLI.
     */
    private loadOrgs(orgs: OrgListResult) {
        const mediaPath = path.join(this.extensionPath, 'dist');
        const icons = new IconBuilder(mediaPath);
        const newOrg = (info: OrgInfo) => new Org(info, mediaPath, { command: 'sftk.showOrgInfo', title: 'Show Org Info', arguments: [info] });
        this.orgList = [];
        this.scratchOrgs = [];
        this.defaultDevHub = undefined;
        orgs.result.nonScratchOrgs.forEach(info => {
            const org = newOrg(info);
            if (info.isDevHub) {
                org.type = Org.Type.DEV_HUB;
                org.iconPath = icons.getIconFor(IconBuilder.Type.DEVHUB);
                org.position = 1;
                org.isDefault = info.isDefaultDevHubUsername;
                org.collapsibleState = vscode.TreeItemCollapsibleState.Expanded;
                if (org.isDefault) {
                    this.defaultDevHub = org;
                }
            } else {
                org.type = Org.Type.SANDBOX;
                org.iconPath = icons.getIconFor(IconBuilder.Type.SANDBOX);
                org.position = 5;
            }
            org.updateContextValue();
            this.orgList.push(org);
        });
        orgs.result.scratchOrgs.forEach(info => {
            const org = newOrg(info);
            org.type = Org.Type.SCRATCH;
            const isDefaultScratch = !info.isExpired && info.defaultMarker === '(U)';
            const [iconType, position] = info.isExpired ? [IconBuilder.Type.SCRATCH_EXPIRED, 10]
                : isDefaultScratch ? [IconBuilder.Type.SCRATCH_DEFAULT, 20] : [IconBuilder.Type.SCRATCH, 15];
            org.iconPath = icons.getIconFor(iconType as string);
            org.position = position as number;
            org.isDefault = isDefaultScratch;
            org.updateContextValue();
            this.scratchOrgs.push(org);
        });
    }

    /**
     * Returns the authorized org identified by the alias, if any, or undefined.
     * @param alias org alias to search for
     */
    getOrgByAlias(alias: string): Org | undefined {
        const allOrgs = this.scratchOrgs.concat(this.orgList);
        return allOrgs.find(s => {
            return alias !== undefined && s.alias === alias;
        });
    }

    /**
     * Returns the authorized org identified by the username, if any, or undefined.
     * @param username org username to search for
     */
    getOrgByUsername(username: string): Org | undefined {
        const allOrgs = this.scratchOrgs.concat(this.orgList);
        return allOrgs.find(s => {
            return s.username === username;
        });
    }
}

export class Org extends vscode.TreeItem {
    public static Type = { SCRATCH: 'scratch', SANDBOX: 'sandbox', DEV_HUB: 'devhub' };
    private static STAR_MARKER = '⭐';
    alias: string;
    readonly username: string;

    constructor(
        public readonly orgInfo: OrgInfo,
        readonly mediaPath: string,
        public readonly command?: vscode.Command,
    ) {
        super(orgInfo.alias, vscode.TreeItemCollapsibleState.None);
        this.alias = orgInfo.alias;
        this.tooltip = orgInfo.alias;
        this.mediaPath = mediaPath;
        this.username = orgInfo.username;
        this.description = `[${this.username}]`;
    }
    
    updateContextValue(): void {
        let context;
        switch (this.type) {
            case Org.Type.DEV_HUB:
                context = 'devhub';
                break;
            case Org.Type.SANDBOX:
                context = 'sandbox';
                break;
            case Org.Type.SCRATCH:
                context = 'scratch';
                break;
        }
        this.contextValue = context + (this.isDefault ? '.selected' : '');
        // The default Dev Hub is flagged with a star; this must run after isDefault is known
        this.description = (this.contextValue === 'devhub.selected' ? Org.STAR_MARKER + ' ' : '') + `[${this.username}]`;
    }

    type = Org.Type.SCRATCH;
    isDefault = false;
    position = 100;
    contextValue = '';
}

class IconBuilder {
    public static Type = { SCRATCH: 'scratch', SANDBOX: 'sandbox', DEVHUB: 'devhub', SCRATCH_DEFAULT: 'scratch_default', SCRATCH_EXPIRED: 'scratch_expired' };

    constructor(private readonly mediaPath: string) {
        this.mediaPath = mediaPath;
    }

    public getIconFor(type: string): { light: string; dark: string } {
        let icon: { light: string; dark: string };
        switch (type) {
            case IconBuilder.Type.SCRATCH:
                icon = {
                    light: path.join(this.mediaPath, scratchIcon),
                    dark: path.join(this.mediaPath, scratchIcon)
                };
                break;
            case IconBuilder.Type.SCRATCH_EXPIRED:
                icon = {
                    light: path.join(this.mediaPath, scratchExpiredIcon),
                    dark: path.join(this.mediaPath, scratchExpiredIcon)
                };
                break;
            case IconBuilder.Type.SCRATCH_DEFAULT:
                icon = {
                    light: path.join(this.mediaPath, scratchDefaultIcon),
                    dark: path.join(this.mediaPath, scratchDefaultIcon)
                };
                break;
            case IconBuilder.Type.SANDBOX:
                icon = {
                    light: path.join(this.mediaPath, sbxIcon),
                    dark: path.join(this.mediaPath, sbxIcon)
                };
                break;
            case IconBuilder.Type.DEVHUB:
                icon = {
                    light: path.join(this.mediaPath, hubIcon),
                    dark: path.join(this.mediaPath, hubIcon)
                };
                break;
            default:
                icon = {
                    light: path.join(this.mediaPath, scratchExpiredIcon),
                    dark: path.join(this.mediaPath, scratchExpiredIcon)
                };
                break;
        }
        return icon;
    }
}