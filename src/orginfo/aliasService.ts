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

import { run, SfResult } from '../sfcli';

export type AliasOutcome = { ok: true } | { ok: false; stage: 'unset' | 'set'; result: SfResult };

/** CLI arguments to remove an alias. */
export function unsetAliasArgs(alias: string): string[] {
    return ['alias', 'unset', alias];
}

/** CLI arguments to map an alias to a username. */
export function setAliasArgs(alias: string, username: string): string[] {
    return ['alias', 'set', `${alias}=${username}`];
}

/**
 * Replaces the alias of an org: the old alias (if any) is unset first and the new one is set only when that succeeded.
 * `onCommand` is called before each CLI call (used for logging).
 */
export async function replaceAlias(
    oldAlias: string | undefined, newAlias: string, username: string, cwd: string, onCommand: (args: string[]) => void
): Promise<AliasOutcome> {
    if (oldAlias && !oldAlias.startsWith('-')) {
        const args = unsetAliasArgs(oldAlias);
        onCommand(args);
        const unset = await run(args, { cwd });
        if (unset.error) {
            return { ok: false, stage: 'unset', result: unset };
        }
    }
    const args = setAliasArgs(newAlias, username);
    onCommand(args);
    const set = await run(args, { cwd });
    return set.error ? { ok: false, stage: 'set', result: set } : { ok: true };
}
