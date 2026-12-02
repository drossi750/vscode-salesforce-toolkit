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

/** CLI arguments for deploying the local source to an org. */
export function deployArgs(username: string, overwrite: boolean): string[] {
    return ['project', 'deploy', 'start', ...(overwrite ? ['--ignore-conflicts'] : []), '-o', username, '--json'];
}

/** CLI arguments for retrieving the org source into the project. */
export function retrieveArgs(username: string, overwrite: boolean): string[] {
    return ['project', 'retrieve', 'start', ...(overwrite ? ['--ignore-conflicts'] : []), '-o', username, '--json'];
}

/** The webview sends the exact string 'overwrite' for "Overwrite Conflicts"; anything else means standard. */
export function isOverwrite(message: Record<string, unknown>): boolean {
    return message.overwrite === 'overwrite';
}
