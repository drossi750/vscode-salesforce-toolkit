# Visual Studio Code Salesforce Toolkit

[![](https://vsmarketplacebadges.dev/version/drossi750.vscode-salesforce-toolkit.jpg)](https://marketplace.visualstudio.com/items?itemName=drossi750.vscode-salesforce-toolkit) 
![GitHub issues](https://img.shields.io/github/issues-raw/drossi750/vscode-salesforce-toolkit)

This extension is designed to support developers with Salesforce DX projects. Provides quick visual access to scratch orgs, sandboxes, and other useful features.
The icon will appear if the workspace contains the Salesforce DX project file `sfdx-project.json`.

**Requirements**
* [Salesforce CLI](https://developer.salesforce.com/tools/salesforcecli) (`sf`) installed and available on the `PATH`.
* A **trusted** workspace: the extension runs CLI commands using values read from the project (`sfdx-project.json`, `config/*.json`), so it is disabled in VS Code's Restricted Mode and in virtual workspaces.

# Main Features

### Orgs Explorer

Shows the Orgs (Dev Hubs, Sandboxes and Scratch Orgs) with different icon colors depending on the type.
On mouse hover, there are quick actions available (Open, Setup, Delete, Set as default)

![Org Explorer](./resources/org_explorer.gif)

Color code:
* Blue = Dev Hub
* Green = Sandbox
* Gray = Scratch Org
* Yellow = Default Scratch Org

Commands available from the Command Palette (`Ctrl/Cmd+Shift+P`):
* **SFTK: Create Scratch-Org** - pick a definition file from `config/` (`*.json`), an alias and the duration (1-30 days)
* **SFTK: Delete Scratch-Org** - pick one of your scratch orgs and delete it (with confirmation)
* **SFTK: Purge Expired Scratch-Orgs** - disconnect the scratch orgs marked as expired

___

### Org Info Panel

Clicking on an org from the Org Explorer, opens a practical all-in-one Info Panel for the org selected.

![Org Info Panel](./resources/org_info_panel.gif)

Info & Actions available:
* Quick view for Org Id, Release, API Version, Type and username
* Change Alias (letters, digits, `_` and `-`)
* Show Access Token (requested from the CLI only when you click *Show*)
* Show quick Link (Scratch orgs only). This link allows anyone to access to the org without login! 
* Open org Homepage / Setup Page / Deployment Status Page
* Logout from org
* Scratch orgs: Delete, Deploy source and Retrieve source (deploy and "overwrite conflicts" ask for confirmation)
* SOQL Query tool - `SELECT` statements only, output as Text, JSON or CSV, limit 1-50000
* REST API Explorer (Scratch orgs) - GET, POST, PUT, PATCH and DELETE calls to `/services/...` on the org's own instance. For POST, PUT and PATCH you can send a JSON body (max 1 MB)
* Advanced actions, when `sftk.enableSysAdminActions` is on: Run Unit Tests (RunLocalTests) and Deploy with tests (these require the System Administrator profile)

___

### Results Viewer Panel

After performing source push or pull operations, clicking on the "Show Results" button of the notification

![Notification](./resources/notification.png)

You will access a page with the output of the DX command, in JSON.

![Results Viewer Panel](./resources/results-viewer.png)

___

### Settings

| Setting | Default | Description |
|---------|---------|-------------|
| `sftk.scratchOrgTimeoutOnCreate` | `5` | Minutes to wait for a scratch org to be created (1-120) |
| `sftk.showExpiredScratchOrgs` | `false` | Also show expired scratch orgs in the explorer |
| `sftk.enableSysAdminActions` | `false` | Enable the advanced actions (experimental) |

___

### Security & privacy

* The Salesforce CLI is started **without a shell**, and every value coming from a webview, the project files or the CLI output is validated first, so crafted file names, aliases or queries cannot run commands.
* The REST explorer can only reach `https://<your org instance>/services/...`; the access token is never sent to any other host.
* Access tokens, access links and `sf org display` output are **never written** to the output channel; logged text is redacted.
* The webviews run with a strict Content-Security-Policy (no inline scripts) and everything shown in them is escaped.
* The extension does not collect or send any telemetry.

Known limits: on Windows, arguments containing `"`, `%` or line breaks (for example a SOQL `LIKE '%x%'`) are refused because they cannot be passed safely through `sf.cmd`.

___

### Development

```
npm install            # install the (pinned) dev dependencies
npm run compile        # build the extension bundle into dist/
npm run lint           # ESLint (no eval/any, only sfcli.ts may start processes)
npm run test:unit      # fast tests that do not need VS Code
npm test               # full suite, runs inside a VS Code test instance
npm run coverage       # full suite + coverage report, fails below 90% lines / 85% branches / 90% functions
npm run release:check  # npm audit + lint + coverage + published package contents check
```
See [CHANGELOG.md](./CHANGELOG.md) for the release history.

___

**Enjoy!**
 
This software is free of charge, opensource, and it's developed during my spare time. If you feel that you want to contribute, you can:

[![Report Issue](https://img.shields.io/badge/Report%20Issue-Github-green)](https://github.com/drossi750/vscode-salesforce-toolkit/issues/new/choose)

___

![GitHub](https://img.shields.io/github/license/drossi750/vscode-salesforce-toolkit)

Icons made by [Smashicons](https://www.flaticon.com/authors/smashicons) from [www.flaticon.com](https://www.flaticon.com/)
