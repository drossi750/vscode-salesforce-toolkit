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

// Strict CSP: no inline handlers or scripts. Actions are wired with data-action attributes and one delegated listener.
// Everything received from the extension host is inserted with textContent / value, never as HTML.
const vscode = acquireVsCodeApi();

window.addEventListener('message', event => {
    const message = event.data;
    if (!message || typeof message.command !== 'string') {
        return;
    }
    switch (message.command) {
        case 'showAccessLink':
            document.querySelector('#accessLinkTextArea').value = message.accessLinkUrl;
            break;
        case 'showAccessToken':
            document.querySelector('#accessTokenTextArea').value = message.token;
            document.querySelector('#accessToken').classList.remove('hidden');
            document.querySelector('#showTokenButton').classList.add('hidden');
            break;
        case 'showQueryResults':
            document.querySelector('#queryResultsTextArea').value = message.data;
            break;
        case 'setRelease':
            document.querySelector('#orgRelease').textContent = message.release;
            document.querySelector('#apiVersion').textContent = message.apiVersion;
            if (message.restUrl) {
                document.querySelector('#restCallUrl').value = message.restUrl;
            }
            break;
        case 'showRestCallResults':
            renderjson.set_show_to_level(1);
            document.querySelector('#restResults').textContent = '';
            document.querySelector('#restResults').appendChild(
                renderjson(message.body)
            );
            break;
    }
});

const actions = {
    command: element => executeCommand(element.dataset.command),
    source: element => {
        const sourceOverwrite = document.querySelector('input[name="sourceOptions"]:checked').value;
        vscode.postMessage({command: element.dataset.command, overwrite: sourceOverwrite});
    },
    copy: element => copyToClipboard(element.dataset.target),
    setAlias: () => setAlias(),
    showAccessToken: () => {
        document.querySelector('#accessTokenTextArea').value = 'Loading...';
        executeCommand('getAccessToken');
    },
    retrieveAccessLink: () => retrieveAccessLink(),
    executeQuery: () => executeQuery('#queryTextArea', '#queryResultsTextArea'),
    showRestBody: () => showRestBody(),
    hideRestBody: () => hideRestBody(),
    executeRestCall: () => executeRestCall(),
    clearRestResults: () => clearRestResults()
};

document.addEventListener('click', event => {
    const element = event.target.closest('[data-action]');
    if (element && Object.prototype.hasOwnProperty.call(actions, element.dataset.action)) {
        actions[element.dataset.action](element);
    }
});

function executeCommand(cmd) {
    vscode.postMessage({command: cmd});
}

function retrieveAccessLink() {
    document.querySelector('#accessLink').classList.remove('hidden');
    document.querySelector('#accessLinkTextArea').value = 'Loading...';
    document.querySelector('#accessLinkTextArea').classList.remove('hidden');
    document.querySelector('#showAccessLinkButton').classList.add('hidden');
    executeCommand('accessLink');
}

function copyToClipboard(elementSelector) {
    let textArea = document.querySelector(elementSelector);
    textArea.select();
    document.execCommand("copy");
}

function setAlias() {
    let alias = document.querySelector('#orgAlias').value;
    alias = alias.replace(/[^A-Za-z0-9-]/g, "_");
    document.querySelector('#orgAlias').value = alias;
    vscode.postMessage({command: 'setAlias', alias: alias});
}

function executeQuery(queryTextAreaSelector, resultTextAreaSelector) {
    let query = document.querySelector(queryTextAreaSelector).value;
    let limit = document.querySelector('#queryLimit').value;
    let outputFormat = document.querySelector('input[name="queryOutput"]:checked').value;
    document.querySelector(resultTextAreaSelector).value = 'Executing query...';
    vscode.postMessage({command: 'query', soql: query, limit: limit, format: outputFormat});
}

function showRestBody() {
    document.querySelector('#restBody').classList.remove('hidden');
    document.querySelector('#restBodyTextArea').classList.remove('hidden');
}

function hideRestBody() {
    document.querySelector('#restBody').classList.add('hidden');
    document.querySelector('#restBodyTextArea').classList.add('hidden');
}

function executeRestCall() {
    document.querySelector('#restResultsLabel').classList.remove('hidden');
    document.querySelector('#restResults').textContent = '';
    const loader = document.createElement('span');
    loader.className = 'inline-block loader';
    loader.textContent = 'Loading...';
    document.querySelector('#restResults').appendChild(loader);
    let relativeUrl = document.querySelector("#restCallUrl").value;
    let method = document.querySelector('input[name="restMethod"]:checked').value;
    let body = document.querySelector('#restBodyTextArea').value;
    vscode.postMessage({command: 'restCall', url: relativeUrl, method: method, body: body});
}

function clearRestResults() {
    document.querySelector('#restResultsLabel').classList.add('hidden');
    document.querySelector('#restResults').textContent = '';
}

(function () {
    executeCommand('fetchReleaseVersion');
}())
