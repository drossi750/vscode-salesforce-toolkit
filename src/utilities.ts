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
import {readFileSync} from 'fs';
import {renderTemplate, raw} from './template';
import {redactSecrets} from './redact';
import {ResultsPanel} from './resultspanel';

// Extension id
export const extensionId = 'drossi750.vscode-salesforce-toolkit';

export const sfdxProjectFile = 'sfdx-project.json';

// Logging channel for the extension
export const loggingChannel = vscode.window.createOutputChannel('Salesforce Toolkit Logs');

/**
 * Appends a line to the output channel, masking credentials.
 */
export function log(text: string) {
    loggingChannel.appendLine(redactSecrets(String(text)));
}

export { raw };

/**
 * Reads a template from the filesystem and substitutes the `${variable}` placeholders with the HTML-escaped values found in
 * the varWrapper. Use `raw()` for values that are trusted HTML fragments.
 *
 * @param templateFile filename of the template to read
 * @param _varWrapper wrapper with all variables needed for the template
 *
 * @returns the template populated with the values from the _varWrapper
 */
export function loadFromTemplate(templateFile: string, _varWrapper: any): string {
    return renderTemplate(readFileSync(templateFile).toString('utf8'), _varWrapper);
}

/**
 * Prompt for user input
 */
export async function promptUserInput(placeHolder: string) {
    return vscode.window.showInputBox({
        value: '',
        placeHolder: placeHolder
    });
}

/**
 * Show an Error message and asks to the user if to show the application log.
 */
export async function promptAndShowErrorLog(text: string) {
    let userChoice = await vscode.window.showErrorMessage(text, { modal: false }, 'Close', 'Show Logs');
    if (userChoice === 'Show Logs') {
        loggingChannel.show();
    }
}

/**
 * Show an Error message and asks to the user if to show the Results panel.
 */
export async function promptAndShowErrorResultsPanel(text: string, operation: string, results: string) {
    let userChoice = await vscode.window.showErrorMessage(text, { modal: false }, 'Close', 'Show Results');
    if (userChoice === 'Show Results') {
        ResultsPanel.createOrShow(operation, results);
    }
}

/**
 * Show an Information message and asks to the user if to show the application log.
 */
export async function promptAndShowInfoLog(text: string) {
    let userChoice = await vscode.window.showInformationMessage(text, { modal: false }, 'Close', 'Show Logs');
    if (userChoice === 'Show Logs') {
        loggingChannel.show();
    }
}

/**
 * Show an Information message and asks to the user if to show the Results panel.
 */
export async function promptAndShowInfoResultsPanel(text: string, operation: string, results: string) {
    let userChoice = await vscode.window.showInformationMessage(text, { modal: false }, 'Close', 'Show Results');
    if (userChoice === 'Show Results') {
        ResultsPanel.createOrShow(operation, results);
    }
}

/**
 * Return the filesystem path of the workspace root
 */
export function getWorkspaceRoot(): string {
    let root = '';
    if (!vscode.workspace.workspaceFolders || vscode.workspace.workspaceFolders.length < 1) {
        loggingChannel.appendLine('No active workspace found');
    } else {
        root = vscode.workspace.workspaceFolders[0].uri.fsPath;
    }
    return root;
}

export function getExtension() {
    let extension: vscode.Extension<any> | undefined;
    const ext = vscode.extensions.getExtension(extensionId);
    if (!ext) {
        throw new Error('Extension was not found.');
    }
    if (ext) {
        extension = ext;
    }
    return extension;
}

/**
 * Returns the default package directory declared in sfdx-project.json, or undefined when the file is missing/invalid.
 *
 * @param root directory containing sfdx-project.json (defaults to the workspace root)
 */
export function getDefaultPackageDirectory(root: string = getWorkspaceRoot()): string | undefined {
    try {
        const sfdxProject = JSON.parse(readFileSync(path.join(root, sfdxProjectFile)).toString());
        const dir = sfdxProject?.packageDirectories?.find((d: any) => d && d.default)?.path;
        return typeof dir === 'string' ? dir : undefined;
    } catch (e) {
        log(`Unable to read ${sfdxProjectFile}: ${(e as Error).message}`);
        return undefined;
    }
}
