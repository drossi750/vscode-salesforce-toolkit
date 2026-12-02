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

import * as path from 'path';

/**
 * Host-side input validators. Everything that reaches the Salesforce CLI, the file system or the network
 * and originates from a webview message, a workspace file or CLI output must pass through one of these.
 */

const ALIAS_RE = /^[A-Za-z0-9_][A-Za-z0-9_-]{0,79}$/;
const USERNAME_RE = /^[A-Za-z0-9_][A-Za-z0-9._%+@-]{0,253}$/;
const CONFIG_FILE_RE = /^[A-Za-z0-9_][A-Za-z0-9._ -]{0,127}\.json$/;
const RELATIVE_PATH_RE = /^[A-Za-z0-9_@.+() \/\\-]+$/;
const SOQL_MAX_LENGTH = 100000;

export const ALLOWED_QUERY_FORMATS = ['json', 'csv', 'human'];
export const ALLOWED_HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

/** Org alias: letters, digits, `_` and `-`; must not start with `-` (option injection). */
export function isSafeAlias(value: unknown): value is string {
    return typeof value === 'string' && ALIAS_RE.test(value);
}

/** Salesforce username (email-like). Must not start with `-`. */
export function isSafeUsername(value: unknown): value is string {
    return typeof value === 'string' && USERNAME_RE.test(value);
}

/** Plain file name of a scratch org definition file inside `config/`. */
export function isSafeConfigFileName(value: unknown): value is string {
    return typeof value === 'string' && CONFIG_FILE_RE.test(value);
}

/** Relative project path (e.g. a package directory): no absolute paths, no `..`, no option-like values, whitelist charset. */
export function isSafeRelativePath(value: unknown): value is string {
    if (typeof value !== 'string' || value.length === 0 || value.length > 260) {
        return false;
    }
    if (value.startsWith('-') || path.isAbsolute(value) || /^[A-Za-z]:/.test(value) || value.startsWith('\\')) {
        return false;
    }
    if (!RELATIVE_PATH_RE.test(value)) {
        return false;
    }
    return !value.split(/[\\/]+/).some(segment => segment === '..');
}

/** Strict positive integer parsing (rejects `10abc`, `1e3`, negatives, decimals). Returns undefined when invalid or out of range. */
export function parseBoundedInt(value: unknown, min: number, max: number): number | undefined {
    const text = typeof value === 'number' ? String(value) : value;
    if (typeof text !== 'string' || !/^\d{1,9}$/.test(text.trim())) {
        return undefined;
    }
    const n = parseInt(text.trim(), 10);
    return n >= min && n <= max ? n : undefined;
}

export function isAllowedQueryFormat(value: unknown): value is string {
    return typeof value === 'string' && ALLOWED_QUERY_FORMATS.indexOf(value) !== -1;
}

export function isAllowedHttpMethod(value: unknown): value is string {
    return typeof value === 'string' && ALLOWED_HTTP_METHODS.indexOf(value) !== -1;
}

/** Returns the trimmed SOQL when it is a plausible SELECT statement, otherwise undefined. */
export function validateSoql(value: unknown): string | undefined {
    if (typeof value !== 'string') {
        return undefined;
    }
    const soql = value.trim();
    if (soql.length === 0 || soql.length > SOQL_MAX_LENGTH || soql.includes('\0') || !/^select\s/i.test(soql)) {
        return undefined;
    }
    return soql;
}

/** True when the value is a non-null, non-array object (shape of a webview message). */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export const REST_BODY_MAX_BYTES = 1024 * 1024;

/**
 * Validates the optional JSON body of a REST call. Only POST/PUT/PATCH carry a body; for the other methods it is ignored.
 * Returns the body text to send (undefined when there is none) or an error reason.
 */
export function validateRestBody(method: string, body: unknown): { ok: true; body: string | undefined } | { ok: false; reason: string } {
    if (method !== 'POST' && method !== 'PUT' && method !== 'PATCH') {
        return { ok: true, body: undefined };
    }
    if (body === undefined || body === null || (typeof body === 'string' && body.trim() === '')) {
        return { ok: true, body: undefined };
    }
    if (typeof body !== 'string' || Buffer.byteLength(body, 'utf8') > REST_BODY_MAX_BYTES) {
        return { ok: false, reason: 'The request body must be text of at most 1 MB.' };
    }
    try {
        JSON.parse(body);
    } catch (e) {
        return { ok: false, reason: 'The request body is not valid JSON.' };
    }
    return { ok: true, body };
}
