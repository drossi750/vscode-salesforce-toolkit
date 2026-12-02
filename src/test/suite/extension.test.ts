import * as assert from 'assert';
import * as sinon from 'sinon';
import * as vscode from 'vscode';
import * as utilities from '../../utilities';
import * as context from '../../context';
import * as cliCommands from '../../cliCommands';
import { OrgInfoPanel } from '../../orginfopanel';

suite('Extension Test Suite', () => {
    let sandbox: sinon.SinonSandbox;

    setup(() => {
        sandbox = sinon.createSandbox();
    });

    teardown(() => {
        sandbox.restore();
    });

    // TS-EXT-001: Extension activates and registers commands
    test('Extension is present', () => {
        const extension = utilities.getExtension();
        assert.equal(extension?.id, utilities.extensionId);
    });

    // TS-EXT-002: sftkEnabled context — verify commands exist in package.json
    test('All sftk commands defined in package.json', () => {
        const fs = require('fs');
        const path = require('path');
        const pkgPath = path.join(__dirname, '..', '..', '..', 'package.json');
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
        const commands = pkg.contributes.commands.map((c: any) => c.command);
        const expected = [
            'sftk.createScratch',
            'sftk.createScratchPalette',
            'sftk.deleteScratch',
            'sftk.deleteScratchPalette',
            'sftk.setDevHub',
            'sftk.setScratch',
            'sftk.openOrg',
            'sftk.openOrgSetup',
            'sftk.refreshExplorer',
            'sftk.purgeExpiredScratchOrgs'
        ];
        for (const cmd of expected) {
            assert.ok(commands.includes(cmd), `Command ${cmd} should be defined`);
        }
    });

    // TS-EXT-003: Extension has correct number of commands
    test('Extension defines at least 10 commands', () => {
        const fs = require('fs');
        const path = require('path');
        const pkgPath = path.join(__dirname, '..', '..', '..', 'package.json');
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
        assert.ok(pkg.contributes.commands.length >= 10);
    });

    // ---------------------------------------------------------------- activate(): command wiring
    const INTERNAL_COMMANDS = ['sftk.logout', 'sftk.showOrgInfo', 'sftk.openOrgDeploymentStatus'];

    function activateWithStubs() {
        const handlers: { [command: string]: (...args: any[]) => any } = {};
        sandbox.stub(vscode.commands, 'registerCommand').callsFake(((command: string, handler: any) => { handlers[command] = handler; return { dispose() { } }; }) as any);
        const registerTree = sandbox.stub(vscode.window, 'registerTreeDataProvider').returns({ dispose() { } } as any);
        const executeCommand = sandbox.stub(vscode.commands, 'executeCommand');
        sandbox.stub(utilities, 'getWorkspaceRoot').returns('/tmp');
        sandbox.stub(require('child_process'), 'execFile').callsFake((...args: any[]) => args.find((a: any) => typeof a === 'function')(null, JSON.stringify({ status: 0, result: { nonScratchOrgs: [], scratchOrgs: [] } }), ''));
        const fakeContext: any = { extensionPath: '/ext/path', subscriptions: [] };
        require('../../extension').activate(fakeContext);
        return { handlers, registerTree, executeCommand, fakeContext };
    }

    teardown(() => {
        context.setOrgDataProvider(undefined);
    });

    test('activate — registers every contributed and internal command, once', () => {
        const pkg = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', '..', '..', 'package.json'), 'utf-8'));
        const { handlers, fakeContext } = activateWithStubs();
        const expected = pkg.contributes.commands.map((c: any) => c.command).concat(INTERNAL_COMMANDS).sort();
        assert.deepStrictEqual(Object.keys(handlers).sort(), expected);
        assert.strictEqual(fakeContext.subscriptions.length, expected.length, 'every registration is disposed with the extension');
    });

    test('activate — publishes context and provider, registers the tree and enables the view', () => {
        const { registerTree, executeCommand } = activateWithStubs();
        assert.strictEqual(context.getExtensionPath(), '/ext/path');
        assert.ok(context.getOrgDataProvider());
        assert.ok(registerTree.calledOnceWith('connected-orgs', context.getOrgDataProvider() as any));
        assert.ok(executeCommand.calledWith('setContext', 'sftkEnabled', true));
    });

    test('activate — commands are routed to the right implementation with the right arguments', async () => {
        const stubs: { [name: string]: sinon.SinonStub } = {};
        for (const name of ['deleteScratch', 'openOrg', 'setScratch', 'setDevHub', 'refreshOrgList', 'deleteScratchFromPalette']) {
            stubs[name] = sandbox.stub(cliCommands, name as any).resolves();
        }
        const create = sandbox.stub(cliCommands, 'createScratch').returns((() => 'create') as any);
        const purge = sandbox.stub(cliCommands, 'purgeScratchOrgs').returns((() => 'purge') as any);
        const { handlers } = activateWithStubs();
        const node: any = { username: 'a@b.com' };
        await handlers['sftk.deleteScratch'](node);
        await handlers['sftk.openOrg'](node);
        await handlers['sftk.openOrgSetup'](node);
        await handlers['sftk.openOrgDeploymentStatus'](node);
        await handlers['sftk.setScratch'](node);
        await handlers['sftk.setDevHub'](node);
        await handlers['sftk.refreshExplorer']();
        await handlers['sftk.deleteScratchPalette']();
        assert.ok(stubs.deleteScratch.calledOnceWith(node));
        assert.deepStrictEqual(stubs.openOrg.getCalls().map(c => c.args[1]), [undefined, '/lightning/setup/SetupOneHome/home', '/lightning/setup/DeployStatus/home']);
        assert.ok(stubs.setScratch.calledOnceWith(node));
        assert.ok(stubs.setDevHub.calledOnceWith(node));
        assert.ok(stubs.refreshOrgList.calledOnce);
        assert.ok(stubs.deleteScratchFromPalette.calledOnce);
        assert.strictEqual(handlers['sftk.createScratch'](), 'create');
        assert.strictEqual(handlers['sftk.createScratchPalette'](), 'create');
        assert.strictEqual(handlers['sftk.purgeExpiredScratchOrgs'](), 'purge');
        assert.ok(create.calledTwice && purge.calledOnce);
    });

    test('activate — logout closes the info panel only when the logout succeeded', async () => {
        const logout = sandbox.stub(cliCommands, 'logout');
        const dispose = sandbox.stub(OrgInfoPanel, 'disposeIfVisible');
        const { handlers } = activateWithStubs();
        logout.resolves(false);
        await handlers['sftk.logout']({ username: 'a@b.com' });
        assert.ok(dispose.notCalled);
        logout.resolves(true);
        await handlers['sftk.logout']({ username: 'a@b.com' });
        assert.ok(dispose.calledOnce);
    });

    test('activate — showOrgInfo opens the panel for the given org', () => {
        const createOrShow = sandbox.stub(OrgInfoPanel, 'createOrShow');
        const { handlers } = activateWithStubs();
        const info: any = { orgId: '00D', username: 'a@b.com' };
        handlers['sftk.showOrgInfo'](info);
        assert.ok(createOrShow.calledOnceWith(info));
    });

    test('deactivate — can be called', () => {
        assert.doesNotThrow(() => require('../../extension').deactivate());
    });
});
