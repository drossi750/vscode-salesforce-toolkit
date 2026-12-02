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

import { isAllowedQueryFormat, parseBoundedInt, validateSoql } from '../validators';

export const MAX_QUERY_LIMIT = 50000;

export type QueryPreparation = { ok: true; soql: string; limit: number; format: string } | { ok: false; reason: string };

/**
 * Validates the SOQL tool input coming from the webview.
 */
export function prepareQuery(message: Record<string, unknown>): QueryPreparation {
    const soql = validateSoql(message.soql);
    if (!soql) {
        return { ok: false, reason: 'Invalid query: only SELECT statements are supported.' };
    }
    const limit = parseBoundedInt(message.limit, 1, MAX_QUERY_LIMIT);
    if (limit === undefined) {
        return { ok: false, reason: `Invalid limit: use a whole number between 1 and ${MAX_QUERY_LIMIT}.` };
    }
    if (!isAllowedQueryFormat(message.format)) {
        return { ok: false, reason: 'Invalid output format.' };
    }
    return { ok: true, soql, limit, format: message.format };
}

/** CLI arguments for a prepared query; the SOQL is a single argument, never part of a shell string. */
export function queryArgs(username: string, query: { soql: string; limit: number; format: string }): string[] {
    return ['data', 'query', '-o', username, '-q', `${query.soql} LIMIT ${query.limit}`, '-r', query.format];
}
