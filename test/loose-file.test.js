'use strict';
// XML opened on its own, outside any workspace folder.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const fake = require('./load-extension');
const { state, ev, TextDocument, Uri, vscodeWhitespaceSave, collections, ext, sleep } = fake;
fake.fastTimings();
const tmp = (p) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), p)));

(async () => {
    const workspace = tmp('xmljs-ws-');
    const storage = tmp('xmljs-storage-');
    const elsewhere = tmp('xmljs-loose-');
    state.folder = { uri: Uri.file(workspace) };
    const sample = fs.readFileSync(path.join(__dirname, 'fixtures/sample.xml'), 'utf8');

    const mkXml = (dir) => {
        fs.mkdirSync(dir, { recursive: true });
        const p = path.join(dir, 'sample.xml');
        fs.writeFileSync(p, sample);
        const d = new TextDocument(Uri.file(p), sample);
        state.docs.push(d);
        return d;
    };
    const open = async (...docs) => {
        state.tabs = docs.map((d) => d.uri);
        ev.tabs.fire({});
        await ext._internal.reconcile();
    };
    const closeAll = async () => {
        state.tabs = [];
        ev.tabs.fire({});
        await ext._internal.reconcile();
        await sleep(60);
        await ext._internal.reconcile();
    };
    const unload = (p) => {
        const d = state.docs.find((x) => x.uri.fsPath === p);
        state.docs.splice(state.docs.indexOf(d), 1);
        ev.close.fire(d);
    };
    const entryFor = (doc) => [...ext._internal.tracked.values()].find((e) => e.xmlUri.fsPath === doc.uri.fsPath);

    // Desktop VS Code hands out globalStorageUri with the vscode-userdata: scheme.
    await ext.activate({ subscriptions: [], globalStorageUri: Uri.file(storage).with({ scheme: 'vscode-userdata' }) });

    // 1. Loose XML -> generated file in extension storage, nothing next to the XML.
    const a = mkXml(path.join(elsewhere, 'a'));
    const b = mkXml(path.join(elsewhere, 'b')); // same file name, different folder
    await open(a, b);
    const ga = entryFor(a).generatedUri.fsPath;
    const gb = entryFor(b).generatedUri.fsPath;
    assert.ok(ga.startsWith(path.join(storage, 'loose')) && fs.existsSync(ga), 'in storage: ' + ga);
    assert.ok(gb.startsWith(path.join(storage, 'loose')) && fs.existsSync(gb));
    assert.notStrictEqual(path.dirname(ga), path.dirname(gb), 'same-named XML from different folders kept apart');
    assert.ok(!fs.existsSync(path.join(elsewhere, 'a', '.xmljs')), 'nothing created next to the XML');
    assert.ok(
        state.docs.some((d) => d.uri.fsPath === ga),
        'generated file opened for analysis',
    );
    assert.ok(entryFor(a).isLoose, 'marked as loose');
    assert.strictEqual(
        entryFor(a).generatedUri.scheme,
        'file',
        'generated file opened as file: (SonarQube ignores vscode-userdata:)',
    );
    assert.ok(state.docs.find((d) => d.uri.fsPath === ga).uri.scheme === 'file');
    assert.ok(
        state.messages.some((m) => m.includes('local rules')),
        'explains local rules once',
    );
    console.log('  ok  loose XML -> generated file in extension storage');

    // 2. Close + VS Code unloads -> deleted; storage root itself kept.
    await closeAll();
    unload(ga);
    unload(gb);
    await sleep(50);
    assert.ok(!fs.existsSync(ga) && !fs.existsSync(gb), 'deleted after unload');
    assert.ok(!fs.existsSync(path.dirname(ga)), 'empty per-folder dir removed');
    assert.ok(fs.existsSync(path.join(storage, 'loose')), 'loose storage root kept');
    console.log('  ok  loose generated files cleaned up');

    // 2b. Your save settings + a loose XML: typing in the XML updates the generated JS,
    //     no save conflicts, and the trims made while the EXTENSION saves are not pushed
    //     into the XML (they'd eat a space you just typed).
    state.onSave = (t) => vscodeWhitespaceSave(t);
    await open(a);
    const gs = entryFor(a).generatedUri.fsPath;
    const genDoc = () => state.docs.find((d) => d.uri.fsPath === gs);
    const type = async (doc, from, to) => {
        doc.text = doc.text.replace(from, to);
        ev.change.fire({ document: doc, contentChanges: [{}] });
        await sleep(60);
    };
    await type(a, 'var', 'var   ');
    await sleep(500);
    assert.strictEqual(state.conflicts, 0, 'no "content of the file is newer" conflicts');
    assert.ok(a.text.includes('var   '), 'what you typed in the XML stays');
    assert.ok(genDoc().text.includes('var   ') || genDoc().text.includes('var'), 'generated JS updated');
    assert.ok(!genDoc().isDirty, 'generated JS saved');
    console.log("  ok  save settings on the extension's own saves: no conflicts, XML untouched");

    // 2c. You edit / format the generated JS (Option+Shift+F in it, a quick fix, typing):
    //     the change lands in the XML's CDATA; markup untouched; generated JS left as you have it.
    state.onSave = null;
    const xmlBefore = a.text;
    const userEdit = async (doc, f) => {
        const we = new fake.vscode.WorkspaceEdit();
        we.replace(doc.uri, null, f(doc.text));
        await fake.vscode.workspace.applyEdit(we);
        await sleep(500);
    };
    await userEdit(genDoc(), (t) => t.replace(/^[ \t]+/gm, ''));
    const cdataCode = a.text.slice(a.text.indexOf('<![CDATA[') + 10, a.text.lastIndexOf('\n', a.text.indexOf(']]>')));
    const codeBase = /^ */.exec(xmlBefore.slice(xmlBefore.indexOf('<![CDATA[') + 10).split('\n')[0])[0];
    assert.ok(
        cdataCode.split('\n').every((l) => l === '' || (l.startsWith(codeBase) && /\S/.test(l[codeBase.length]))),
        "relative indentation removed, the block's XML indentation kept",
    );
    assert.strictEqual(
        a.text.slice(0, xmlBefore.indexOf('<![CDATA[')),
        xmlBefore.slice(0, xmlBefore.indexOf('<![CDATA[')),
        'markup before CDATA untouched',
    );
    assert.ok(a.text.endsWith(xmlBefore.slice(xmlBefore.lastIndexOf(']]>'))), 'markup after CDATA untouched');
    assert.ok(
        state.messages.some((m) => m.includes('Applied') && m.includes('change(s) from the generated JS')),
        'logged',
    );
    assert.ok(!/\n[ \t]+\S/.test(genDoc().text), 'generated JS not overwritten');
    console.log('  ok  edits/formatting in the generated JS are applied to the XML');

    // 2d. An issue reported on the reformatted generated JS lands on the right XML line.
    const gl = genDoc().text.split('\n');
    const issueLine = gl.findIndex((l) => l.includes('var unusedCounter'));
    state.diagnostics.set(gs, [
        Object.assign(new fake.vscode.Diagnostic(new fake.vscode.Range(issueLine, 0, issueLine, 5), 'S1', 1), {
            source: 'sonarqube',
        }),
    ]);
    ev.diags.fire({ uris: [genDoc().uri] });
    const xmlIssue = collections[0]._map.get(a.uri.fsPath)[0];
    assert.ok(
        a.text.split('\n')[xmlIssue.range.start.line].includes('var unusedCounter'),
        'issue on the XML line with that code',
    );
    console.log('  ok  issues follow the code after a reformat');

    // 2e. You press Save on the generated JS with your save settings: their trims go to the XML.
    state.visible = [genDoc().uri]; // the generated JS is open in a tab
    await userEdit(genDoc(), (t) => t.replace(/(var unusedCounter[^\n]*)/, '$1   '));
    assert.ok(genDoc().isDirty, 'open in a tab: left for you to save');
    state.onSave = (t) => vscodeWhitespaceSave(t);
    const saved = genDoc().text;
    await genDoc().save();
    await sleep(500);
    assert.notStrictEqual(genDoc().text, saved, 'save settings changed it');
    assert.ok(
        !/[ \t]+\r?\n/.test(a.text.slice(a.text.indexOf('<![CDATA['), a.text.indexOf(']]>'))),
        'trailing whitespace trimmed in the CDATA too',
    );
    state.onSave = null;
    state.visible = [];
    console.log('  ok  your save settings on the generated JS reach the XML');

    // 2f. "]]>" typed in the generated JS: refused with a warning, XML untouched.
    const xmlSafe = a.text;
    await userEdit(genDoc(), (t) => t.replace('var unusedCounter', 'x[y[0]]>1; var unusedCounter'));
    assert.strictEqual(a.text, xmlSafe, 'XML untouched');
    assert.ok(
        state.messages.some((m) => m.startsWith('WARN') && m.includes(']]>')),
        'warned',
    );
    console.log('  ok  a change that would break the XML is refused');

    // 2g. Closing the generated JS tab with "Don't Save" (revert): the file on disk matches the
    //     XML (every update from the XML is saved), so only the refused "]]>" edit is dropped.
    const g = genDoc();
    g.text = g.diskText;
    g.isDirty = false;
    ev.change.fire({ document: g, contentChanges: [{}] });
    await sleep(300);
    assert.strictEqual(a.text, xmlSafe, 'XML unchanged: the dropped edit never reached it');
    assert.ok(!genDoc().text.includes(']]>'), 'the refused edit is gone from the generated JS');
    console.log('  ok  revert of the generated JS drops only its unsaved edits');

    // 2h. Option+Shift+F in the XML with Prettier as the JS formatter: XML formatter first,
    //     then Prettier called directly (no editor, no tab), config found from the XML's folder,
    //     JS indented under its tag, one edit.
    const prettierExtDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prettier-ext-'));
    fs.mkdirSync(path.join(prettierExtDir, 'node_modules'));
    fs.symlinkSync(
        path.dirname(require.resolve('prettier/package.json')),
        path.join(prettierExtDir, 'node_modules', 'prettier'),
    );
    state.prettierExt = { extensionPath: prettierExtDir };
    state.editorSettings = {
        javascript: { defaultFormatter: 'esbenp.prettier-vscode' },
        xml: { defaultFormatter: 'redhat.vscode-xml' },
    };
    fs.writeFileSync(
        path.join(path.dirname(a.uri.fsPath), '.prettierrc'),
        JSON.stringify({ singleQuote: true, printWidth: 200 }),
    );
    state.xmlFormatterFn = (t) => t.replace(/^\s*<script name=/m, '<script name=');
    state.formatCalls = [];
    state.shown = [];
    state.tabs = [a.uri];
    fake.vscode.window.activeTextEditor = {
        document: a,
        viewColumn: 1,
        selection: { isEmpty: true },
        options: { tabSize: 4, insertSpaces: true },
    };
    const markupBefore = a.text.replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '');
    await state.commands['xmljs.formatDocument']();
    await sleep(300);
    assert.deepStrictEqual(
        state.formatCalls,
        ['editor.action.formatDocument .xml'],
        'only the XML used Format Document',
    );
    assert.deepStrictEqual(state.shown, [], 'nothing was shown: no tab, no flash');
    const cdataLine = a.text.split('\n').find((l) => l.includes('<![CDATA['));
    const tagIndent = /^\s*/.exec(cdataLine)[0];
    assert.ok(
        a.text.includes('\n' + tagIndent + '    // Deliberately bad code'),
        'JS indented one level under its tag',
    );
    assert.ok(a.text.includes('\n' + tagIndent + ']]>'), ']]> at the tag indentation');
    assert.ok(
        !/"[A-Za-z_]+"/.test(a.text.slice(a.text.indexOf('<![CDATA['), a.text.indexOf(']]>')).replace(/\/\/.*$/gm, '')),
        '.prettierrc next to the XML applied (single quotes)',
    );
    assert.strictEqual(
        a.text.replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, ''),
        markupBefore,
        'XML markup untouched by the JS step',
    );
    assert.ok(
        state.messages.some((m) => m.includes('with Prettier 3')),
        'log names Prettier',
    );
    assert.ok(
        state.messages.some((m) => m.includes('XML formatter redhat.vscode-xml')),
        'log names the XML formatter',
    );
    const once = a.text;
    await state.commands['xmljs.formatDocument']();
    await sleep(300);
    assert.strictEqual(a.text, once, 'formatting twice changes nothing');
    console.log('  ok  Option+Shift+F: XML formatter, then Prettier directly (no tab), config from the XML folder');

    // 2j. A JS formatter other than Prettier: VS Code's Format Document in the generated JS (brief tab).
    state.editorSettings.javascript.defaultFormatter = 'some.other-formatter';
    state.jsFormatter = (t) => t.replace('var unusedCounter', 'let unusedCounter');
    state.formatCalls = [];
    await state.commands['xmljs.formatEmbeddedJs']();
    await sleep(300);
    assert.deepStrictEqual(state.formatCalls, ['editor.action.formatDocument .js']);
    assert.ok(a.text.includes('let unusedCounter'));
    assert.deepStrictEqual(
        state.tabs.map((u) => u.fsPath),
        [a.uri.fsPath],
        'temporary tab closed',
    );
    console.log('  ok  other JS formatters: Format Document in the generated JS, tab closed again');

    // 2k. Prettier cannot parse the code -> clear message, XML untouched.
    state.editorSettings.javascript.defaultFormatter = 'esbenp.prettier-vscode';
    const good = a.text;
    a.text = a.text.replace('let unusedCounter', 'let unusedCounter = = ');
    const broken = a.text;
    await state.commands['xmljs.formatEmbeddedJs']();
    assert.strictEqual(a.text, broken, 'untouched');
    assert.ok(
        state.messages.some((m) => m.startsWith('INFO') && m.includes('Prettier could not format')),
        'explained',
    );
    a.text = good;
    state.jsFormatter = undefined;
    state.xmlFormatterFn = undefined;
    state.editorSettings = undefined;
    state.prettierExt = undefined;
    console.log("  ok  syntax errors: Prettier's message, XML untouched");

    await closeAll();
    unload(gs);
    await sleep(50);

    // 4. looseFiles=false -> not analyzed.
    state.settings.looseFiles = false;
    await open(a);
    assert.strictEqual(ext._internal.tracked.size, 0, 'loose XML ignored when disabled');
    console.log('  ok  looseFiles=false leaves loose XML alone');

    // 5. XML inside the workspace is unaffected (still under the workspace's .xmljs).
    state.settings.looseFiles = true;
    const w = mkXml(path.join(workspace, 'scripts'));
    await open(w);
    assert.strictEqual(path.dirname(entryFor(w).generatedUri.fsPath), path.join(workspace, '.xmljs', 'scripts'));
    assert.ok(!entryFor(w).isLoose);
    console.log('  ok  workspace XML unchanged');

    await ext.deactivate();
    for (const d of [workspace, storage, elsewhere]) fs.rmSync(d, { recursive: true, force: true });
    console.log('loose files: all passed');
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
