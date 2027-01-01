'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const fake = require('./load-extension');
const { vscode, state, ev, collections, TextDocument, Uri, ext, sleep } = fake;
fake.fastTimings();

(async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xmljs-'));
    state.folder = { uri: Uri.file(root) };

    const xmlPath = path.join(root, 'project/scripts/sample.xml');
    fs.mkdirSync(path.dirname(xmlPath), { recursive: true });
    const xmlText = fs.readFileSync(path.join(__dirname, 'fixtures/sample.xml'), 'utf8');
    fs.writeFileSync(xmlPath, xmlText);
    const genDir = path.join(root, '.xmljs/project/scripts'); // no .git here -> fallback folder

    const current = () => [...ext._internal.tracked.values()][0];
    const docAt = (p) => state.docs.find((d) => d.uri.fsPath === p);
    const openTab = async (doc) => {
        state.tabs = [doc.uri];
        ev.tabs.fire({});
        await ext._internal.reconcile();
    };
    const closeTab = async () => {
        state.tabs = [];
        ev.tabs.fire({});
        await ext._internal.reconcile();
        await sleep(80); // grace period
        await ext._internal.reconcile();
    };
    /** Simulates VS Code unloading a background document. */
    const unload = async (p) => {
        const d = docAt(p);
        state.docs.splice(state.docs.indexOf(d), 1);
        ev.close.fire(d);
        await sleep(50);
    };

    const context = { subscriptions: [] };
    await ext.activate(context);
    const mirror = collections[0];

    // 1. Opening the XML in a tab creates a versioned generated file and opens it.
    const xmlDoc = new TextDocument(Uri.file(xmlPath), xmlText);
    state.docs.push(xmlDoc);
    ev.open.fire(xmlDoc);
    await openTab(xmlDoc);
    const gen1 = current().generatedUri.fsPath;
    assert.strictEqual(path.dirname(gen1), genDir);
    assert.match(path.basename(gen1), /^sample_[0-9a-z]+\.js$/, 'versioned file name');
    assert.ok(fs.existsSync(gen1), 'generated file written');
    assert.ok(docAt(gen1), 'generated file opened as a document (so SonarQube analyzes it)');
    // The generated JS is just the code: XML line N is generated line N - codeLine0.
    const codeLine0 = xmlText.split('\n').findIndex((l) => l.includes('<![CDATA[')) + 1;
    const jsLine = 28 - codeLine0;
    const base = /^ */.exec(xmlText.split('\n')[codeLine0])[0].length; // the block's indentation is left out
    assert.strictEqual(fs.readFileSync(gen1, 'utf8').split('\n')[jsLine], xmlText.split('\n')[28].slice(base));
    console.log('  ok  open XML -> versioned generated file written + opened');

    // 2. SonarQube reports issues on it -> they appear on the XML (non-Sonar ones filtered out).
    const sonarIssue = new vscode.Diagnostic(
        new vscode.Range(jsLine, 15, jsLine, 21),
        'Remove this "return" (fake rule)',
        1,
    );
    sonarIssue.source = 'sonarqube';
    sonarIssue.code = 'javascript:S1234';
    const tsNoise = new vscode.Diagnostic(
        new vscode.Range(jsLine, 8, jsLine, 14),
        "A 'return' statement can only be used within a function body.",
        0,
    );
    tsNoise.source = 'ts';
    state.diagnostics.set(gen1, [sonarIssue, tsNoise]);
    ev.diags.fire({ uris: [Uri.file(gen1)] });
    const onXml = mirror.get(xmlDoc.uri);
    assert.strictEqual(onXml.length, 1);
    assert.strictEqual(onXml[0].code, 'javascript:S1234');
    assert.strictEqual(onXml[0].range.start.line, 28);
    assert.deepStrictEqual(
        [onXml[0].range.start.character, onXml[0].range.end.character],
        [15 + base, 21 + base],
        'columns shifted back by the block indentation',
    );
    console.log('  ok  SonarQube issue mapped onto the right XML line and columns; non-Sonar noise filtered');

    // 3. Code action offers "open in generated JS".
    const actions = state.codeActions.provideCodeActions(xmlDoc, onXml[0].range, { diagnostics: [{ ...onXml[0] }] });
    assert.strictEqual(actions.length, 1);
    assert.strictEqual(actions[0].command.command, 'xmljs.showGeneratedJs');
    console.log('  ok  quick fix "open in generated JS" offered');

    // 4. Editing the XML refreshes the generated file (same version) after the debounce.
    xmlDoc.text = xmlText.replace(
        'var basket = Basket.findById(basketId);',
        'var basket = Basket.findById(basketId); var unused = 1;',
    );
    ev.change.fire({ document: xmlDoc, contentChanges: [{}] });
    await sleep(150);
    assert.strictEqual(current().generatedUri.fsPath, gen1, 'same version while the XML stays open');
    assert.ok(fs.readFileSync(gen1, 'utf8').includes('var unused = 1;'), 'updated on disk');
    assert.ok(docAt(gen1).getText().includes('var unused = 1;'), 'open document reloaded');
    console.log('  ok  typing in the XML updates the generated file');

    // 5. VS Code unloads the background document while the XML is open: issues kept, reopened.
    const d1 = docAt(gen1);
    state.docs.splice(state.docs.indexOf(d1), 1);
    state.diagnostics.set(gen1, []);
    ev.diags.fire({ uris: [Uri.file(gen1)] });
    assert.strictEqual(mirror.get(xmlDoc.uri).length, 1, 'issues kept while temporarily unloaded');
    ev.close.fire(d1);
    await sleep(400);
    assert.ok(docAt(gen1), 'reopened');
    assert.ok(fs.existsSync(gen1), 'not deleted: its XML is still open');
    console.log('  ok  background document reopened after VS Code unloads it; issues not lost');

    // 6. Tab disappears briefly (moved / preview replaced and reopened) -> same version kept.
    state.tabs = [];
    ev.tabs.fire({});
    await ext._internal.reconcile();
    await openTab(xmlDoc);
    await sleep(100);
    assert.strictEqual(current().generatedUri.fsPath, gen1, 'same version after a brief disappearance');
    console.log('  ok  brief tab disappearance keeps the same generated file');

    // 7. Tracked files list.
    vscode.window.activeTextEditor = { document: xmlDoc };
    state.commands['xmljs.showTrackedFiles']();
    assert.ok(
        state.messages.some((m) => m.includes('=== Tracked files')),
        'tracked files listed',
    );
    assert.ok(
        state.messages.some((m) => m.includes('matches the XML: true')),
        'generated JS matches the XML',
    );
    console.log('  ok  tracked files list');

    // 8. Close the XML: old version emptied (SonarQube clears its issues) and kept until unloaded.
    await closeTab();
    assert.strictEqual(ext._internal.tracked.size, 0, 'XML no longer tracked');
    assert.strictEqual(mirror.get(xmlDoc.uri), undefined, 'XML issues cleared');
    assert.strictEqual(fs.readFileSync(gen1, 'utf8'), '', 'old version emptied');
    assert.strictEqual(docAt(gen1).getText(), '', 'loaded old document emptied too');
    assert.ok(ext._internal.retired.size === 1, 'old version waiting for unload');
    console.log('  ok  closing the XML empties the old version');

    // 9. Reopen BEFORE VS Code unloads the old version: brand-new name, no collision.
    await openTab(xmlDoc);
    const gen2 = current().generatedUri.fsPath;
    assert.notStrictEqual(gen2, gen1, 'new version name');
    assert.ok(fs.existsSync(gen2) && docAt(gen2), 'new version written and opened');
    assert.ok(fs.readFileSync(gen2, 'utf8').includes('var basket'), 'new version has the JS');
    // Old one unloaded now: deleted; new one untouched.
    await unload(gen1);
    assert.ok(!fs.existsSync(gen1), 'old version deleted once unloaded');
    assert.ok(fs.existsSync(gen2), 'current version untouched');
    // Diagnostics for the deleted old version are ignored.
    state.diagnostics.set(gen1, [sonarIssue]);
    ev.diags.fire({ uris: [Uri.file(gen1)] });
    assert.ok(!(mirror.get(xmlDoc.uri) || []).length, 'old version issues not shown on the XML');
    console.log('  ok  reopen before unload: new version; old one deleted when VS Code unloads it');

    // 10. Close, VS Code unloads, then reopen AFTER: everything removed, new version again.
    await closeTab();
    await unload(gen2);
    assert.ok(!fs.existsSync(gen2), 'deleted after unload');
    const left = fs.existsSync(path.join(root, '.xmljs')) ? fs.readdirSync(path.join(root, '.xmljs')).sort() : [];
    assert.deepStrictEqual(
        left,
        ['jsconfig.json', 'scripts.d.ts'],
        'empty folders removed; only the script declarations stay',
    );
    await openTab(xmlDoc);
    const gen3 = current().generatedUri.fsPath;
    assert.ok(gen3 !== gen1 && gen3 !== gen2 && fs.existsSync(gen3), 'fresh version after unload');
    console.log('  ok  reopen after unload: fresh version, nothing left behind');

    // 11. Turned off: tracking stops and the generated file is retired; back on: tracked again.
    state.settings.enabled = false;
    await ext._internal.reconcile();
    assert.strictEqual(ext._internal.tracked.size, 0, 'not tracked while disabled');
    assert.strictEqual(fs.readFileSync(gen3, 'utf8'), '', 'generated file emptied');
    await unload(gen3);
    assert.ok(!fs.existsSync(gen3), 'and deleted once unloaded');
    state.settings.enabled = true;
    await ext._internal.reconcile();
    assert.strictEqual(ext._internal.tracked.size, 1, 'tracked again when enabled');
    console.log('  ok  xmljs.enabled turns it off and on');

    // 12. Shutdown deletes whatever is left.
    const gen5 = current().generatedUri.fsPath;
    await ext.deactivate();
    assert.ok(!fs.existsSync(gen5), 'deleted on shutdown');
    console.log('  ok  shutdown cleans up');

    fs.rmSync(root, { recursive: true, force: true });
    console.log('extension: all passed');
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
