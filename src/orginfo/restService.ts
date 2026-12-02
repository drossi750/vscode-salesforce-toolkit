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
import { httpsRequest } from '../http';
import { parseJsonSafe } from '../sfcli';
import { resolveRestUrl } from '../salesforceUrl';
import { isAllowedHttpMethod, validateRestBody } from '../validators';

const MAX_RAW_RESPONSE_CHARS = 2000;

export interface PreparedRestCall {
    method: string;
    url: URL;
    body: string | undefined;
}

export type RestPreparation = ({ ok: true } & PreparedRestCall) | { ok: false; reason: string };

/**
 * Validates a REST call requested by the webview. Nothing is sent and no credential is needed at this stage, so a rejected
 * request never causes the access token to be fetched.
 */
export function prepareRestCall(instanceUrl: string, message: Record<string, unknown>): RestPreparation {
    if (!isAllowedHttpMethod(message.method)) {
        return { ok: false, reason: 'HTTP method not allowed.' };
    }
    const target = resolveRestUrl(instanceUrl, message.url);
    if (!target.ok) {
        return { ok: false, reason: target.reason };
    }
    const requestBody = validateRestBody(message.method, message.body);
    if (!requestBody.ok) {
        return { ok: false, reason: requestBody.reason };
    }
    return { ok: true, method: message.method, url: target.url, body: requestBody.body };
}

/**
 * Sends a prepared call to the org. Network failures reject; HTTP responses (any status) are returned as `body` when they are
 * JSON, or as an `error` text otherwise.
 */
export async function sendRestCall(call: PreparedRestCall, accessToken: string): Promise<{ body: unknown } | { error: string }> {
    const response = await httpsRequest(call.url, {
        method: call.method,
        headers: {
            'Authorization': `OAuth ${accessToken}`,
            'Content-Type': 'application/json; charset=UTF-8',
            'Accept': 'application/json'
        },
        body: call.body
    });
    if (response.body.trim() === '') {
        return { body: { statusCode: response.statusCode } };
    }
    const parsed = parseJsonSafe<unknown>(response.body);
    if (parsed === undefined) {
        return { error: `The response (HTTP ${response.statusCode}) is not JSON: ${response.body.substring(0, MAX_RAW_RESPONSE_CHARS)}` };
    }
    return { body: parsed };
}

