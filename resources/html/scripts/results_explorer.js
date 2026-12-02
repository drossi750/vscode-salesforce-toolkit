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

// Strict CSP: results are requested from the extension host and rendered without ever being parsed as HTML.
const vscode = acquireVsCodeApi();

window.addEventListener('message', event => {
    const message = event.data;
    if (message && message.command === 'updateResults') {
        render(String(message.results));
    }
});

function render(text) {
    const target = document.querySelector('#results');
    target.textContent = '';
    let parsed;
    try {
        parsed = JSON.parse(text);
    } catch (e) {
        target.textContent = text;
        return;
    }
    renderjson.set_show_to_level(1);
    target.appendChild(renderjson(parsed));
}

vscode.postMessage({command: 'ready'});
