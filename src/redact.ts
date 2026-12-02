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

/**
 * Masks credentials before text is written to logs or shown to the user.
 */
const RULES: Array<[RegExp, string]> = [
    // JSON fields holding secrets
    [/("(?:accessToken|refreshToken|access_token|refresh_token|id_token|sessionId|sfdxAuthUrl|clientSecret|client_secret|password)"\s*:\s*")[^"]*(")/gi, '$1[REDACTED]$2'],
    // query-string style secrets (frontdoor.jsp?sid=...)
    [/(\b(?:sid|access_token|refresh_token)=)[^&\s"']+/gi, '$1[REDACTED]'],
    // Authorization header values
    [/\b(OAuth|Bearer)\s+[A-Za-z0-9._~+\/!=-]{8,}/gi, '$1 [REDACTED]'],
    // sfdx auth url
    [/force:\/\/[^\s"']+/gi, 'force://[REDACTED]'],
    // raw Salesforce session ids: 00Dxxxxxxxxxxxx!token
    [/\b00D[A-Za-z0-9]{12,15}![A-Za-z0-9._]{10,}/g, '[REDACTED]']
];

export function redactSecrets(text: string): string {
    if (typeof text !== 'string') {
        return text;
    }
    return RULES.reduce((acc, [re, replacement]) => acc.replace(re, replacement), text);
}
