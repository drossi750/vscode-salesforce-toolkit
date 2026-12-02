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

import { escapeHtml } from './html';

/** Marks a string as already-safe HTML (e.g. a fragment rendered by another template). Everything else is escaped. */
export class RawHtml {
    constructor(public readonly value: string) { }
}

export function raw(value: unknown): RawHtml {
    return new RawHtml(value === undefined || value === null ? '' : String(value));
}

const PLACEHOLDER_RE = /\$\{\s*([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)\s*\}/g;

function lookup(vars: any, dottedKey: string): unknown {
    let current: any = vars;
    for (const part of dottedKey.split('.')) {
        if (current === null || typeof current !== 'object' || !Object.prototype.hasOwnProperty.call(current, part)) {
            return undefined;
        }
        current = current[part];
    }
    return current;
}

/**
 * Minimal template engine: replaces `${a.b}` placeholders with HTML-escaped values (own properties only, no code evaluation).
 * Values are substituted in a single pass, so substituted content is never re-interpreted as a placeholder.
 */
export function renderTemplate(content: string, vars: any): string {
    return content.replace(PLACEHOLDER_RE, (_match, key: string) => {
        const value = lookup(vars, key);
        return value instanceof RawHtml ? value.value : escapeHtml(value);
    });
}
