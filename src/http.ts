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

import { IncomingMessage } from 'http';
import { URL } from 'url';

export interface HttpResult {
    statusCode: number;
    body: string;
}

export interface HttpOptions {
    method: string;
    headers?: { [name: string]: string };
    timeoutMs?: number;
    maxBytes?: number;
    /** Request payload (sent as UTF-8, Content-Length is set automatically). */
    body?: string;
}

const DEFAULT_TIMEOUT_MS = 30000;
const DEFAULT_MAX_BYTES = 5 * 1024 * 1024;

/** HTTPS-only request with timeout and response size cap. Redirects are NOT followed. */
export function httpsRequest(url: URL, opts: HttpOptions): Promise<HttpResult> {
    return new Promise<HttpResult>((resolve, reject) => {
        if (url.protocol !== 'https:') {
            reject(new Error('Only https requests are allowed.'));
            return;
        }
        const https = require('https');
        const maxBytes = opts.maxBytes ?? DEFAULT_MAX_BYTES;
        const payload = opts.body === undefined ? undefined : Buffer.from(opts.body, 'utf8');
        const headers = payload ? { ...opts.headers, 'Content-Length': String(payload.length) } : opts.headers;
        const req = https.request(url, {
            method: opts.method,
            headers: headers,
            timeout: opts.timeoutMs ?? DEFAULT_TIMEOUT_MS
        }, (res: IncomingMessage) => {
            const chunks: Buffer[] = [];
            let size = 0;
            res.on('data', (chunk: Buffer) => {
                size += chunk.length;
                if (size > maxBytes) {
                    req.destroy(new Error('Response is too large.'));
                    return;
                }
                chunks.push(chunk);
            });
            res.on('end', () => resolve({ statusCode: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }));
            res.on('error', reject);
        });
        req.on('timeout', () => req.destroy(new Error('Request timed out.')));
        req.on('error', reject);
        req.end(payload);
    });
}
