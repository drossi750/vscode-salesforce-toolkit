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

import { URL } from 'url';

export type UrlResolution = { ok: true; url: URL } | { ok: false; reason: string };

const MAX_PATH_LENGTH = 2048;

/**
 * Resolves a user supplied REST path against the org instance URL.
 * The result is guaranteed to be https, on the exact origin of the instance URL (so the OAuth token can never be sent
 * to another host), without credentials, and below `/services/`.
 */
export function resolveRestUrl(instanceUrl: unknown, userPath: unknown): UrlResolution {
    if (typeof instanceUrl !== 'string') {
        return { ok: false, reason: 'Instance URL is missing.' };
    }
    let base: URL;
    try {
        base = new URL(instanceUrl);
    } catch {
        return { ok: false, reason: 'Instance URL is not valid.' };
    }
    if (base.protocol !== 'https:' || base.username !== '' || base.password !== '') {
        return { ok: false, reason: 'Instance URL must be an https URL without credentials.' };
    }
    if (typeof userPath !== 'string' || userPath.length === 0 || userPath.length > MAX_PATH_LENGTH) {
        return { ok: false, reason: 'URL path is missing or too long.' };
    }
    // control characters are rejected on purpose (header/URL smuggling)
    // eslint-disable-next-line no-control-regex
    if (!userPath.startsWith('/') || userPath.startsWith('//') || /[\\\s\u0000-\u001f\u007f]/.test(userPath)) {
        return { ok: false, reason: 'URL must be a path starting with a single "/" (e.g. /services/data/).' };
    }
    let url: URL;
    try {
        url = new URL(userPath, base);
    } catch {
        return { ok: false, reason: 'URL path is not valid.' };
    }
    if (url.origin !== base.origin || url.username !== '' || url.password !== '') {
        return { ok: false, reason: 'URL must stay on the org instance host.' };
    }
    if (!url.pathname.startsWith('/services/')) {
        return { ok: false, reason: 'Only /services/ REST endpoints are allowed.' };
    }
    return { ok: true, url };
}
