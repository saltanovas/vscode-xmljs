'use strict';
// Formatting with (real) Prettier: each block's code formatted on its own; navigation mapping.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const fake = require('./load-extension');
const { vscode, state, ev, TextDocument, Uri, ext, sleep } = fake;
fake.fastTimings();

(async () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'xmljs-fmt-')));
    state.folder = { uri: Uri.file(root) };
    const prettierExt = path.join(root, '.prettier-ext');
    fs.mkdirSync(path.join(prettierExt, 'node_modules'), { recursive: true });
    fs.symlinkSync(
        path.dirname(require.resolve('prettier/package.json')),
        path.join(prettierExt, 'node_modules', 'prettier'),
    );
    state.prettierExt = { extensionPath: prettierExt };
    state.editorSettings = {
        javascript: { defaultFormatter: 'esbenp.prettier-vscode', tabSize: 4 },
        xml: { tabSize: 4 },
    };
    fs.writeFileSync(path.join(root, '.prettierrc'), JSON.stringify({ tabWidth: 4, singleQuote: true }));

    const xmlText = [
        '<script name="s">',
        '    <code><![CDATA[',
        '',
        '',
        '        var   a = "x"',
        '',
        '        if (a) { go( a ) }',
        '',
        '',
        '    ]]></code>',
        '    <code><![CDATA[stop( 1 )]]></code>',
        '</script>',
        '',
    ].join('\n');
    const p = path.join(root, 's.xml');
    fs.writeFileSync(p, xmlText);
    const xml = new TextDocument(Uri.file(p), xmlText);
    xml.languageId = 'xml';
    state.docs.push(xml);
    await ext.activate({ subscriptions: [], globalStorageUri: Uri.file(path.join(root, '.st')) });
    state.tabs = [xml.uri];
    ev.tabs.fire({});
    await ext._internal.reconcile();
    const entry = [...ext._internal.tracked.values()][0];
    const gen = () => state.docs.find((d) => d.uri.fsPath === entry.generatedUri.fsPath);
    assert.strictEqual(
        gen().text,
        '\n\nvar   a = "x"\n\nif (a) { go( a ) }\n\n\n\nstop( 1 )\n',
        'code of both blocks without their XML indentation, one blank line between',
    );
    console.log('  ok  generated JS: the code of each block, separated by a blank line');

    vscode.window.activeTextEditor = {
        document: xml,
        viewColumn: 1,
        selection: { isEmpty: true },
        options: { tabSize: 4, insertSpaces: true },
    };
    state.formatCalls = [];
    await state.commands['xmljs.formatEmbeddedJs']();
    await sleep(100);
    assert.strictEqual(
        xml.text,
        [
            '<script name="s">',
            '    <code><![CDATA[',
            "        var a = 'x';",
            '',
            '        if (a) {',
            '            go(a);',
            '        }',
            '    ]]></code>',
            '    <code><![CDATA[',
            '        stop(1);',
            '    ]]></code>',
            '</script>',
            '',
        ].join('\n'),
    );
    assert.deepStrictEqual(state.formatCalls, [], 'Prettier called directly, no editor');
    console.log(
        '  ok  Prettier formats each block: blank lines at the edges gone, blank line between statements kept, a one-line block gets lines of its own',
    );

    const once = xml.text;
    await state.commands['xmljs.formatEmbeddedJs']();
    await sleep(50);
    assert.strictEqual(xml.text, once, 'formatting twice changes nothing');
    console.log('  ok  idempotent');

    // Your scenario: the generated JS has no XML indentation, so Prettier in its tab changes
    // nothing and nothing travels back and forth.
    await sleep(100);
    assert.ok(
        /^\S/.test(gen().text) && !/\n {8}var/.test(gen().text),
        'generated JS starts at column 0: ' + JSON.stringify(gen().text.slice(0, 40)),
    );
    const prettierLib = require('prettier');
    const pretty = await prettierLib.format(gen().text, {
        filepath: path.join(root, 'x.js'),
        tabWidth: 4,
        singleQuote: true,
    });
    assert.strictEqual(pretty, gen().text, 'Prettier has nothing to change in the generated JS');
    const xmlBeforeJsFormat = xml.text;
    const weJs = new vscode.WorkspaceEdit();
    weJs.replace(gen().uri, null, pretty);
    await vscode.workspace.applyEdit(weJs);
    await sleep(400);
    assert.strictEqual(xml.text, xmlBeforeJsFormat, 'XML unchanged');
    console.log('  ok  formatting the generated JS after formatting the XML changes nothing (no ping-pong)');

    // Format Selection: only the block the selection touches.
    xml.text = xml.text.replace('stop(1);', 'stop( 2 )').replace('go(a);', 'go( a )');
    ev.change.fire({ document: xml, contentChanges: [{}] });
    await sleep(80);
    const at = xml.text.indexOf('stop( 2 )');
    vscode.window.activeTextEditor = {
        document: xml,
        viewColumn: 1,
        selection: { isEmpty: false, start: xml.positionAt(at), end: xml.positionAt(at + 9) },
        options: { tabSize: 4, insertSpaces: true },
    };
    await state.commands['xmljs.formatEmbeddedJs']();
    await sleep(80);
    assert.ok(xml.text.includes('stop(2);'), 'selected block formatted');
    assert.ok(xml.text.includes('go( a )'), 'other block untouched');
    console.log('  ok  Format Selection: only the selected code');

    // "Open in generated JS" selects the same code there.
    await sleep(100);
    const xs = xml.text.indexOf('go( a )');
    await state.commands['xmljs.showGeneratedJs'](xml.uri, { start: xml.positionAt(xs), end: xml.positionAt(xs + 7) });
    const ed = vscode.window.activeTextEditor;
    assert.strictEqual(ed.document.uri.fsPath, entry.generatedUri.fsPath);
    const g = gen();
    const sel = ed.selection;
    assert.strictEqual(
        g.text.slice(g.offsetAt(sel.start), g.offsetAt(sel.end)),
        'go( a )',
        'same code selected in the generated JS',
    );
    console.log('  ok  "open in generated JS" selects the same code');

    // xmljs.formatCodeOnOwnLines off: a one-line block stays on its line.
    state.settings.formatCodeOnOwnLines = false;
    xml.text = xml.text.replace(
        /<code><!\[CDATA\[\n\s*stop\(2\);\n\s*\]\]><\/code>/,
        '<code><![CDATA[stop( 3 )]]></code>',
    );
    ev.change.fire({ document: xml, contentChanges: [{}] });
    await sleep(80);
    vscode.window.activeTextEditor = {
        document: xml,
        viewColumn: 1,
        selection: { isEmpty: true },
        options: { tabSize: 4, insertSpaces: true },
    };
    await state.commands['xmljs.formatEmbeddedJs']();
    await sleep(80);
    assert.ok(xml.text.includes('    <code><![CDATA[stop(3);]]></code>'), 'formatted on its line: ' + xml.text);
    delete state.settings.formatCodeOnOwnLines;
    console.log('  ok  with xmljs.formatCodeOnOwnLines off, a one-line block stays on its line');

    await ext.deactivate();
    fs.rmSync(root, { recursive: true, force: true });
    console.log('format: all passed');
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
