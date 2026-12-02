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
import type { OrgDataProvider } from './orgdataprovider';

/**
 * Shared runtime state of the extension (set once in activate()). Lives in its own module so that panels and commands
 * do not have to import extension.ts, which would create circular dependencies.
 */
let extensionPath = '';
let extensionContext: vscode.ExtensionContext | undefined;
let orgDataProvider: OrgDataProvider | undefined;

export function setExtensionContext(context: vscode.ExtensionContext) {
    extensionContext = context;
    extensionPath = context.extensionPath;
}

export function getExtensionPath(): string {
    return extensionPath;
}

export function getContext(): vscode.ExtensionContext | undefined {
    return extensionContext;
}

export function setOrgDataProvider(provider: OrgDataProvider | undefined) {
    orgDataProvider = provider;
}

/** The tree data provider, or undefined before activation. */
export function getOrgDataProvider(): OrgDataProvider | undefined {
    return orgDataProvider;
}

/** The tree data provider; throws a descriptive error when the extension has not been activated. */
export function requireOrgDataProvider(): OrgDataProvider {
    if (!orgDataProvider) {
        throw new Error('The Salesforce Toolkit org explorer is not initialised.');
    }
    return orgDataProvider;
}
