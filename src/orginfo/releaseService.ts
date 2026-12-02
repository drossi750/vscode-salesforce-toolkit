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

import { httpsRequest } from '../http';
import { ReleaseVersionResult } from '../interfaces';
import { parseJsonSafe } from '../sfcli';
import { resolveRestUrl } from '../salesforceUrl';

export interface ReleaseInfo {
    release: string;
    apiVersion: string;
    restUrl: string;
}

/**
 * Retrieves the latest API version published by the org (unauthenticated call). Rejects with a descriptive error when the org
 * cannot be reached or answers with something unexpected.
 */
export async function fetchLatestRelease(instanceUrl: string): Promise<ReleaseInfo> {
    const target = resolveRestUrl(instanceUrl, '/services/data');
    if (!target.ok) {
        throw new Error(target.reason);
    }
    const response = await httpsRequest(target.url, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json; charset=UTF-8', 'Accept': 'application/json' }
    });
    const versions = parseJsonSafe<ReleaseVersionResult[]>(response.body);
    if (response.statusCode !== 200 || !Array.isArray(versions) || versions.length === 0) {
        throw new Error(`Unexpected response (HTTP ${response.statusCode}).`);
    }
    // versions are numeric strings ("9.0" < "60.0"): compare as numbers
    const latest = versions.reduce((a, b) => (parseFloat(a.version) > parseFloat(b.version) ? a : b));
    return { release: String(latest.label), apiVersion: String(latest.version), restUrl: String(latest.url) };
}
