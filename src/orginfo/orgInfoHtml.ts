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
import { buildCsp, createNonce } from '../html';
import { OrgInfo } from '../interfaces';
import { loadFromTemplate, raw, TemplateVars } from '../template';

export interface OrgInfoHtmlOptions {
    orgInfo: OrgInfo;
    /** Directory holding the HTML templates (resources/html). */
    htmlDir: string;
    /** Converts a path below `resources/` into a webview URI string. */
    resource: (...segments: string[]) => string;
    /** The `webview.cspSource` of the panel. */
    cspSource: string;
    /** Whether the advanced (System Administrator) actions are enabled. */
    adminActions: boolean;
}

/**
 * Renders the Org Info page. All values are HTML-escaped by the template engine; only the fragments built here are raw.
 * The access token is deliberately NOT rendered: the webview requests it on demand.
 */
export function renderOrgInfoHtml(options: OrgInfoHtmlOptions): string {
    const { orgInfo, htmlDir, resource } = options;
    const imgAttributes = 'width="16" height="16" align="baseline"';
    const redCircleImg = `<img alt="Org expired!" src="${resource('red.png')}" ${imgAttributes}/>`;
    const greenCircleImg = `<img alt="Not yet expired" src="${resource('green.png')}" ${imgAttributes}/>`;
    const activeSpan = `<span class="active">&nbsp;Active</span>`;
    const expiredSpan = `<span class="expired">&nbsp;Expired</span>`;
    const nonce = createNonce();
    const isScratch = !!orgInfo?.devHubUsername;

    const vars: TemplateVars = {
        nonce: nonce,
        csp: buildCsp(options.cspSource, nonce),
        cssFile: resource('html', 'scripts', 'styles.css'),
        jsFile: resource('html', 'scripts', 'org_info.js'),
        renderjsonFile: resource('html', 'scripts', 'renderjson.js'),
        orgInfo: { ...orgInfo, accessToken: '' },
        orgType: orgInfo?.isDevHub ? 'Dev Hub' : isScratch ? 'Scratch Org' : 'Sandbox',
        orgLabelClass: orgInfo?.isDevHub ? 'label-red' : isScratch ? 'label-blue' : 'label-green',
        sourceSnapshot: orgInfo.snapshot ? orgInfo.snapshot : 'N/A',
        expirationStatus: raw(orgInfo.isExpired ? redCircleImg + expiredSpan : greenCircleImg + activeSpan),
        scratchOrgInfoFragment: raw(''),
        scratchOrgActionsFragment: raw(''),
        adminActionsFragment: raw(''),
        restApiSection: raw(isScratch ? '' : 'hidden')
    };

    const fragment = (file: string) => raw(loadFromTemplate(path.join(htmlDir, file), vars));
    if (isScratch) {
        vars.scratchOrgInfoFragment = fragment('_scratch-org-info.html');
        vars.scratchOrgActionsFragment = fragment('_scratch-org-actions.html');
    }
    if (options.adminActions) {
        vars.adminActionsFragment = fragment('_admin-actions.html');
    }
    return loadFromTemplate(path.join(htmlDir, 'org-info-template.html'), vars);
}
