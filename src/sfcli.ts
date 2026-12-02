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

import { ExecFileOptions } from 'child_process';
import { ErrorStatus } from './interfaces';
import { redactSecrets } from './redact';

/**
 * The only place where the Salesforce CLI is spawned. Uses execFile (no shell), so arguments are never interpreted.
 */
export interface SfResult {
    error: (Error & { code?: string | number }) | null;
    stdout: string;
    stderr: string;
}

export interface SfRunOptions {
    cwd?: string;
    timeoutMs?: number;
}

const MAX_BUFFER = 50 * 1024 * 1024;
// Characters that cannot be quoted safely for cmd.exe (Windows needs a shell to launch sf.cmd).
const WINDOWS_UNSAFE_ARG = /["%\r\n]|\\$/;

/** Runs `sf <args>` and always resolves (never rejects); inspect `error`. */
export function run(args: string[], opts: SfRunOptions = {}): Promise<SfResult> {
    if (!Array.isArray(args) || args.some(a => typeof a !== 'string' || a.includes('\0'))) {
        return Promise.resolve({ error: new Error('Invalid CLI arguments.'), stdout: '', stderr: '' });
    }
    const cp = require('child_process');
    const options: ExecFileOptions = { cwd: opts.cwd || undefined, maxBuffer: MAX_BUFFER, windowsHide: true };
    if (opts.timeoutMs) {
        options.timeout = opts.timeoutMs;
    }
    let file = 'sf';
    let finalArgs = args;
    if (process.platform === 'win32') {
        const offending = args.find(a => WINDOWS_UNSAFE_ARG.test(a));
        if (offending !== undefined) {
            return Promise.resolve({
                error: new Error('An argument contains a character that is not supported on Windows (", %, line break or trailing backslash).'),
                stdout: '', stderr: ''
            });
        }
        file = 'sf.cmd';
        finalArgs = args.map(a => `"${a}"`);
        options.shell = true;
    }
    return new Promise<SfResult>(resolve => {
        cp.execFile(file, finalArgs, options, (error: SfResult['error'], stdout: string | Buffer, stderr: string | Buffer) => {
            resolve({ error: error || null, stdout: stdout ? String(stdout) : '', stderr: stderr ? String(stderr) : '' });
        });
    });
}

/** Printable (and redacted) version of a command, for logs. */
export function formatCommand(args: string[]): string {
    return redactSecrets(['sf', ...args].join(' '));
}

/** JSON.parse that never throws. */
export function parseJsonSafe<T>(text: string): T | undefined {
    try {
        return JSON.parse(text) as T;
    } catch {
        return undefined;
    }
}

/** Best-effort human readable error message for a failed CLI call. Never throws, output is redacted and truncated. */
export function cliErrorMessage(result: SfResult, fallback: string): string {
    if (result.error && result.error.code === 'ENOENT') {
        return "Salesforce CLI ('sf') was not found. Install it and make sure it is available on the PATH.";
    }
    for (const text of [result.stderr, result.stdout]) {
        const parsed = parseJsonSafe<Partial<ErrorStatus>>(text);
        if (parsed && typeof parsed.message === 'string' && parsed.message.length > 0) {
            return redactSecrets(parsed.message).substring(0, 500);
        }
    }
    const firstLine = (result.stderr || '').trim().split('\n')[0];
    return redactSecrets(firstLine || fallback).substring(0, 500);
}
