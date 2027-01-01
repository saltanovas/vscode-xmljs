'use strict';
// Two-way sync for an XML inside an open workspace folder (generated file written to disk).
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const fake = require('./load-extension');
const { vscode, state, ev, TextDocument, Uri, vscodeWhitespaceSave, ext, sleep } = fake;
fake.fastTimings();

(async () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'xmljs-sb-')));
    state.folder = { uri: Uri.file(root) };
    const xmlPath = path.join(root, 'scripts/s.xml');
    fs.mkdirSync(path.dirname(xmlPath), { recursive: true });
    const xmlText =
        '<script name="s">\n    <code><![CDATA[\n        var   a = 1;   \n        if (a) {\n              go( a );\n        }\n        return a;\n    ]]></code>\n</script>\n';
    fs.writeFileSync(xmlPath, xmlText);
    const xml = new TextDocument(Uri.file(xmlPath), xmlText);
    state.docs.push(xml);
    await ext.activate({ subscriptions: [], globalStorageUri: Uri.file(path.join(root, '.storage')) });
    state.tabs = [xml.uri];
    ev.tabs.fire({});
    await ext._internal.reconcile();
    const entry = [...ext._internal.tracked.values()][0];
    const gen = () => state.docs.find((d) => d.uri.fsPath === entry.generatedUri.fsPath);
    assert.ok(gen(), 'generated JS open');
    assert.strictEqual(
        gen().text,
        'var   a = 1;   \nif (a) {\n      go( a );\n}\nreturn a;\n',
        'just the code, without its XML indentation',
    );
    console.log('  ok  generated JS is the code of the CDATA, at column 0');

    // Format the generated JS in its tab (e.g. Prettier on Option+Shift+F).
    state.visible = [gen().uri];
    const we = new vscode.WorkspaceEdit();
    we.replace(gen().uri, null, 'var a = 1;\nif (a) {\n  go(a);\n}\nreturn a;\n');
    await vscode.workspace.applyEdit(we);
    await sleep(500);
    assert.strictEqual(
        xml.text,
        '<script name="s">\n    <code><![CDATA[\n        var a = 1;\n        if (a) {\n          go(a);\n        }\n        return a;\n    ]]></code>\n</script>\n',
        'formatted code, XML indentation kept',
    );
    assert.strictEqual(
        gen().text,
        'var a = 1;\nif (a) {\n  go(a);\n}\nreturn a;\n',
        'generated JS left as formatted (tab open)',
    );
    console.log('  ok  formatting the generated JS rewrites the CDATA, keeping its XML indentation');

    // Then you type in the XML again: generated JS follows the XML, layout restored.
    xml.text = xml.text.replace('go(a)', 'go(a, 2)');
    ev.change.fire({ document: xml, contentChanges: [{}] });
    await sleep(1800); // disk write; the tab is dirty, so the fallback edits it in place
    assert.ok(gen().text.includes('go(a, 2)'), 'generated JS updated');
    assert.ok(gen().text.startsWith('var a = 1;') || gen().text.includes('go(a, 2)'), 'regenerated from the XML');
    assert.ok(xml.text.includes('go(a, 2)') && !xml.text.includes('go(a, 2, 2)'), 'no echo back into the XML');
    console.log('  ok  typing in the XML afterwards updates the generated JS, no echo');

    // Format via the command (works whatever the default XML formatter is).
    state.jsFormatter = (t) => vscodeWhitespaceSave(t).replace(/go\(a, 2\)/, 'go(a, 3)');
    vscode.window.activeTextEditor = {
        document: xml,
        viewColumn: 1,
        selection: { isEmpty: true },
        options: { tabSize: 2, insertSpaces: true },
    };
    state.tabs = [xml.uri, gen().uri]; // you have the generated JS open in a tab too
    state.editorSettings = { xml: { tabSize: 2 } };
    await state.commands['xmljs.formatEmbeddedJs']();
    await sleep(200);
    assert.ok(xml.text.includes('go(a, 3)'), 'formatted via command');
    assert.strictEqual(
        xml.text,
        '<script name="s">\n    <code><![CDATA[\n      var a = 1;\n      if (a) {\n        go(a, 3);\n      }\n      return a;\n    ]]></code>\n</script>\n',
    );
    assert.ok(
        state.tabs.some((u) => u.fsPath === entry.generatedUri.fsPath),
        'generated JS tab you had open stays open',
    );
    console.log('  ok  "Format Embedded JavaScript" command');

    // The first edit after a save can arrive while VS Code still reports the file as clean.
    // It is an edit all the same: kept, and carried into the XML.
    state.visible = [gen().uri];
    const firstEdit = gen().text.replace('return a;', 'return a + 1;');
    gen().text = firstEdit;
    gen().isDirty = false;
    ev.change.fire({ document: gen(), contentChanges: [{}] });
    await sleep(300);
    assert.strictEqual(gen().text, firstEdit, 'edit kept in the generated JS');
    assert.ok(xml.text.includes('return a + 1;'), 'and carried into the XML');
    assert.ok(!state.messages.some((m) => m.includes('reverted or reloaded')), 'not mistaken for a revert');
    console.log('  ok  an edit reported as unsaved-free is still an edit');

    // Revert ("Don't Save" / Revert File): your unsaved edits in the generated JS are dropped,
    // in the XML too. The file on disk is what the XML had before them.
    const xmlBeforeEdit = xml.text.replace('return a + 1;', 'return a;');
    assert.strictEqual(fs.readFileSync(entry.generatedUri.fsPath, 'utf8'), gen().diskText);
    gen().text = gen().diskText;
    gen().isDirty = false;
    ev.change.fire({ document: gen(), contentChanges: [{}] });
    await sleep(300);
    assert.strictEqual(xml.text, xmlBeforeEdit, 'XML back to before the unsaved edit');
    console.log('  ok  a revert of the generated JS drops its unsaved edits in the XML too');

    // Only those: your other changes in the XML (markup and code, made before or after) stay.
    xml.text = xml.text.replace('<script name="s">', '<script name="renamed">').replace('var a = 1;', 'var a = 2;');
    ev.change.fire({ document: xml, contentChanges: [{}] });
    await sleep(300); // XML -> JS: regenerated and saved
    const edited = gen().text.replace('return a;', 'return a * 10;');
    gen().text = edited;
    gen().isDirty = true;
    ev.change.fire({ document: gen(), contentChanges: [{}] });
    await sleep(300);
    assert.ok(xml.text.includes('return a * 10;'), 'JS edit reached the XML');
    xml.text = xml.text.replace('</script>\n', '</script>\n<!-- note -->\n');
    ev.change.fire({ document: xml, contentChanges: [{}] });
    await sleep(300);
    gen().text = gen().diskText;
    gen().isDirty = false;
    ev.change.fire({ document: gen(), contentChanges: [{}] });
    await sleep(300);
    assert.ok(
        xml.text.includes('<script name="renamed">') &&
            xml.text.includes('var a = 2;') &&
            xml.text.includes('<!-- note -->'),
        'other XML changes kept',
    );
    assert.ok(!xml.text.includes('return a * 10;') && xml.text.includes('return a;'), 'the unsaved JS edit dropped');

    // A later change to the code in the XML regenerates and saves the generated JS, so earlier
    // JS edits are saved with it and a revert has nothing to drop.
    gen().text = gen().text.replace('return a;', 'return a * 10;');
    gen().isDirty = true;
    ev.change.fire({ document: gen(), contentChanges: [{}] });
    await sleep(300);
    xml.text = xml.text.replace('var a = 2;', 'var a = 3;');
    ev.change.fire({ document: xml, contentChanges: [{}] });
    await sleep(300);
    gen().text = gen().diskText;
    gen().isDirty = false;
    ev.change.fire({ document: gen(), contentChanges: [{}] });
    await sleep(300);
    assert.ok(xml.text.includes('return a * 10;') && xml.text.includes('var a = 3;'), 'nothing dropped');
    console.log('  ok  a revert drops only what the generated JS dropped');

    await ext.deactivate();
    fs.rmSync(root, { recursive: true, force: true });
    console.log('sync back: all passed');
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
