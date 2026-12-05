# Change Log

## 1.6.3

* Maintenance release, no functional changes to the extension
* Removed 8 unused dev dependencies (`chai`, `@types/chai`, `chai-as-promised`, `chai-subset`, `decache`, `reflect-metadata`, `mocha-multi-reporters`, `ts-node`); the tests use node `assert` and sinon
* Dev dependency and CI updates: `@types/mocha` 10, `actions/setup-node` 7
* Dependabot now ignores major TypeScript bumps (TypeScript 7 needs a deliberate migration)

## 1.6.2

* Maintenance release, no functional changes to the extension
* Fixed the test gate: `npm test`, `npm run coverage`, `release:check` and CI now fail when a test fails (they used to exit 0 even with failing tests); a guard test keeps it that way
* Dev dependency updates: `webpack-cli` 7, `sinon` 22 (+ `@types/sinon`), `ts-node` 10
* Two call-order assertions in the tests no longer depend on sinon's `calledBefore`

## 1.6.1

* Maintenance release, no functional changes to the extension
* Removed the unused `nyc` dev dependency (coverage runs through `c8`); this also avoids new `glob`/`minimatch` advisories pulled in by nyc 18
* Dev dependency and CI updates: `chai-as-promised` 8, `actions/checkout` 7, `actions/setup-node` 6
* Dependabot ignores `@types/vscode`, which must match the minimum supported VS Code version

## 1.6.0

* New extension icon: the heart is replaced by two lightning bolts (Marketplace icon and activity bar icon)
* **SFTK: Delete Scratch-Org** from the Command Palette now works: pick one of your scratch orgs (it used to show a placeholder message)
* The default Dev Hub is flagged with a star in the Orgs Explorer (the marker never showed before)
* Code quality: shared state moved to `context.ts`, CLI commands to `cliCommands.ts`, Org Info logic split into small services (`src/orginfo/`), no more circular imports, no `any` in the extension code, strict `noUnusedLocals`/`noUnusedParameters`
* Removed unused files (`tslint.json`, `resources/sample_vscode.css`)
* Tooling: ESLint (`npm run lint`), coverage report with thresholds (`npm run coverage`, now ~99% lines incl. the webview scripts), jsdom tests for the webview scripts, architecture tests (import cycles, pure modules, size limits); `release:check` runs lint + coverage; CI runs the same
* README and documentation updated (requirements, limits, security model, development commands)

## 1.5.1

* REST API explorer: the request body is now sent for POST, PUT and PATCH (it was ignored before). It must be valid JSON of at most 1 MB; it is ignored for GET and DELETE
* Added regression tests for the org tree removal and for panel listener disposal

## 1.5.0

Security hardening (full review: command injection, token exposure, XSS, packaging):

* **No more shell**: every Salesforce CLI call goes through a single `execFile`-based runner (`sfcli.ts`); arguments are never interpreted by a shell. Inputs coming from webviews, `sfdx-project.json`, config file names and CLI output are validated first (alias, username, package directory, duration, SOQL, limit, format)
* **REST explorer** can only call `https://<org instance>/services/...` (same origin, method allow-list, 30 s timeout, 5 MB cap) so the OAuth token can no longer be sent to another host
* **Webviews**: all values are HTML-escaped by default, strict Content-Security-Policy with nonces, no inline scripts/handlers/styles, no `innerHTML`; deploy/retrieve results are sent to the results panel as data instead of being interpolated into HTML; removed `eval` from the template engine
* **Secrets**: access tokens, frontdoor links and `sf org display` output are no longer written to the output channel (all logging is redacted); the token is no longer embedded in the page and is fetched only when "Show" is clicked
* The extension declares that it does not support untrusted/virtual workspaces
* Webview messages are validated on the host; scratch-only and admin-only actions are enforced host side; Deploy from the info panel (and overwrite options) now ask for confirmation
* Fixes: CLI errors that are not JSON no longer throw (and no longer leave progress notifications spinning); the default package directory is read from the workspace root; deleting an org no longer removes the wrong entry from the tree; API version "latest" is compared numerically; message listeners are disposed with the panel
* Packaging: `.kiro/` and other local-only files are excluded from the VSIX; `npm run check:package` fails if they come back
* Tooling: exact dependency versions, `file-loader` moved to devDependencies, unused `renderjson` dependency removed (a vendored copy is shipped), CI workflow with audit gate, Dependabot config for npm and GitHub Actions
* Behavior changes to be aware of: scratch org duration must be 1-30 days, aliases must start with a letter/digit, only `SELECT` queries are accepted in the SOQL tool, config files must be `*.json`; on Windows arguments containing `"`, `%` or line breaks are refused

## 1.4.4

* Fix all open Dependabot advisories (npm audit: 0 vulnerabilities)
  - brace-expansion override bumped to 5.1.2
  - serialize-javascript override bumped to 7.1.4
  - minimatch / glob pinned to patched versions for mocha
* Upgraded dev tooling: `mocha` 12, `glob` 15, `@vscode/test-electron` 3 (needed for VS Code 1.148+)
* Test script uses `--ui tdd` (mocha 12 argument parsing)

## 1.4.3

* Fix all GitHub security advisories:
  - @babel/core: arbitrary file read via sourceMappingURL (GHSA-4x5r-pxfx-6jf8)
  - brace-expansion: DoS via exponential-time expansion (GHSA-3jxr-9vmj-r5cp, GHSA-mh99-v99m-4gvg)
  - fast-uri: host confusion vulnerabilities (GHSA-v2hh-gcrm-f6hx, GHSA-4c8g-83qw-93j6)
  - js-yaml: quadratic DoS in merge key handling (GHSA-h67p-54hq-rp68, GHSA-52cp-r559-cp3m)
* Removed deprecated `tslint` dependency
* Upgraded `glob` to v11 with updated test runner
* Added brace-expansion override to 5.0.9 for transitive dependencies

## 1.4.2

* Fix uuid vulnerability (GHSA-w5hq-g745-h8pq) — override uuid to 11.1.1

## 1.4.1

* Dependabot bump (fast-uri 3.1.0 → 3.1.2)

## 1.4.0

* Fix #29: Star icon to set default org now visible on already-selected orgs
* Fix #35: Change Alias now properly removes old alias before setting new one
* Replaced deprecated `request` package with Node built-in `https` — resolves all known vulnerabilities
* Removed deprecated `vscode` and `vscode-test` dev dependencies
* Updated mocha, added npm overrides for transitive dependency security

## 1.3.9

* Dependabot bumps (ajv, picomatch)
* Added full test coverage (72 tests)
* Updated test infrastructure (@vscode/test-electron)

## 1.3.8

* Dependabot bumps (lodash, js-yaml, webpack)

## 1.3.6

* Update with new cli binary 'sf'
* Dependabot bumps
* Code refactoring and cleanup

## 1.3.5

* Realign Marketplace version numbering

## 1.3.4

* Optimisation of PNG image file sizes

## 1.3.3

* Update VS Code Marketplace badge url

## 1.3.2 - not released

* Fix TS update issues

## 1.3.1 - not released

* Dependabot bumps
* Other dependencies updates, backward compatible

## 1.3.0

* Dependabot bumps
* Enhancement #18: Check for sfdx-project instead of force-app + deploy default path

## 1.2.4

* Dependabot bumps

## 1.2.3

* Dependabot bumps
* Fixed broken link issue #6

## 1.2.2

* Fixed issue: inline treeview icons showing in other extensions

## 1.2.1

* Fixed issue: blank result view screen on push to scratch org failure

## 1.2.0

* Introduced Results Viewer to show the output of operations
* Refactored resources and methods to improve code reusability

## 1.1.0

* Added GPL license info

## 1.0.0

* Initial release
