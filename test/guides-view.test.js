'use strict';
// Drawing the guides into an XML editor.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const fake = require('./load-extension');
const { vscode, state, ev, TextDocument, Uri, ext, sleep } = fake;
fake.fastTimings();

(async () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'xmljs-gv-')));
    state.folder = { uri: Uri.file(root) };
    state.settings.guidesXmlInJs = 'all';
    const xmlText = [
        '<script name="x">',
        '  <label>a</label>',
        '  <script><![CDATA[',
        '    if (a) {',
        '        go();',
        '',
        '        stop();',
        '    }',
        '  ]]></script>',
        '</script>',
    ].join('\n');
    const p = path.join(root, 's.xml');
    fs.writeFileSync(p, xmlText);
    const doc = new TextDocument(Uri.file(p), xmlText);
    doc.languageId = 'xml';
    state.docs.push(doc);
    const decorations = [];
    const editor = {
        document: doc,
        options: { tabSize: 2, insertSpaces: true },
        visibleRanges: [{ start: { line: 0 }, end: { line: 9 } }],
        selection: { active: { line: 3 } },
        setDecorations: (type, d) => decorations.push(d),
    };
    state.editors = [editor];
    state.editorSettings = { xml: { tabSize: 2 }, javascript: { tabSize: 4 } };
    state.answer = 'Turn off for XML';
    const globals = new Map();
    await ext.activate({
        subscriptions: [],
        globalStorageUri: Uri.file(path.join(root, '.st')),
        globalState: { get: (k) => globals.get(k), update: async (k, v) => globals.set(k, v) },
    });
    await sleep(150);

    const last = () => decorations[decorations.length - 1];
    const byLine = (l) => last().find((d) => d.range.start.line === l);
    const css = (l) => byLine(l).renderOptions.before.textDecoration;
    assert.ok(!byLine(0), 'no guides on an unindented line');
    assert.ok(/background-position: 0ch 0$/.test(css(1)), 'XML line: guide at 0');
    assert.ok(
        /background-position: 0ch 0, 2ch 0, 4ch 0$/.test(css(4)),
        'JS line: 0, 2 (XML), 4 (JS base); not 6: ' + css(4),
    );
    assert.ok(/background-position: 0ch 0, 2ch 0, 4ch 0$/.test(css(5)), 'blank line inside the block keeps its guides');
    assert.ok(
        css(4).includes('position: absolute') && css(4).includes('background-size: 1px 100%'),
        'zero-width overlay',
    );
    assert.ok(
        css(4).split('linear-gradient(')[3].includes('activeBackground'),
        'active block guide (col 4) highlighted for the if-body',
    );
    assert.ok(!css(1).includes('activeBackground'), 'other guides normal');
    assert.strictEqual(byLine(4).range.start.character, 0);
    console.log('  ok  guides: XML every 2, JS from its base every 4, blank lines, active block');

    assert.ok(
        state.messages.some((m) => m.includes('Turn off VS Code') || m.includes('built-in indent guides')),
        'offered once',
    );
    assert.ok(
        (state.configUpdates || []).includes('editor.guides.indentation=false'),
        'turned off built-in guides for XML when chosen',
    );
    const asked = state.messages.filter((m) => m.includes('built-in indent guides')).length;
    ev.selection.fire({});
    await sleep(80);
    assert.strictEqual(
        state.messages.filter((m) => m.includes('built-in indent guides')).length,
        asked,
        'asked only once',
    );
    console.log("  ok  offers once to turn off VS Code's built-in guides for XML");

    // Tab size follows the cursor: JS width inside CDATA, XML width outside; guides keep the XML width.
    assert.deepStrictEqual(editor.options, { tabSize: 4, indentSize: 4 }, 'cursor in the JS: tab size 4');
    assert.ok(/background-position: 0ch 0, 2ch 0, 4ch 0$/.test(css(4)), 'guides still use the XML width 2');
    editor.selection = { active: { line: 8 } };
    ev.selection.fire({});
    await sleep(80);
    assert.strictEqual(editor.options.tabSize, 2, ']]> line is XML: back to 2');
    editor.selection = { active: { line: 5 } };
    ev.selection.fire({});
    await sleep(80);
    assert.strictEqual(editor.options.tabSize, 4, 'blank line inside the JS counts as JS');
    console.log('  ok  tab size follows the cursor (Tab/Backspace by 4 in JS, by 2 in XML); guides unaffected');

    // A line indented by 2 more (Tab with XML width): only that line, only multiples of 4.
    doc.text = doc.text.replace('        go();', '          go();');
    ev.change.fire({ document: doc, contentChanges: [{}] });
    await sleep(120);
    assert.ok(
        /background-position: 0ch 0, 2ch 0, 4ch 0, 8ch 0$/.test(css(4)),
        'odd line: guides at 0,2,4,8 only: ' + css(4),
    );
    assert.ok(/background-position: 0ch 0, 2ch 0, 4ch 0$/.test(css(6)), 'other lines unchanged');
    doc.text = doc.text.replace('          go();', '        go();');
    ev.change.fire({ document: doc, contentChanges: [{}] });
    await sleep(120);
    console.log('  ok  an oddly indented line does not add guides elsewhere');

    // You change editor.tabSize for XML in your settings: applies right away.
    editor.selection = { active: { line: 1 } };
    state.editorSettings.xml.tabSize = 4;
    ev.config.fire({ affectsConfiguration: (sec) => sec === 'editor' });
    await sleep(60);
    assert.ok(/background-position: 0ch 0, 4ch 0$/.test(css(4)), 'XML width now 4: ' + css(4));
    assert.strictEqual(editor.options.tabSize, 4, 'editor tab size follows the setting too');
    state.editorSettings.xml.tabSize = 2;
    ev.config.fire({ affectsConfiguration: (sec) => sec === 'editor' });
    await sleep(60);
    assert.strictEqual(editor.options.tabSize, 2);
    console.log('  ok  a change to editor.tabSize in settings applies immediately');

    // Cursor moves: the highlight follows.
    editor.selection = { active: { line: 1 } };
    ev.selection.fire({});
    await sleep(80);
    assert.ok(
        !css(4).split('linear-gradient(')[3].includes('activeBackground'),
        'if-body guide (col 4) no longer highlighted',
    );
    assert.ok(
        css(4).split('linear-gradient(')[1].includes('activeBackground'),
        'the guide of the block the cursor is now in (col 0) is',
    );
    // Default 'outer': the <script> element's own guide (col 2) is not drawn through the JS.
    delete state.settings.guidesXmlInJs;
    ev.config.fire({ affectsConfiguration: (sec) => sec === 'xmljs' });
    await sleep(60);
    assert.ok(/background-position: 0ch 0, 4ch 0$/.test(css(4)), 'outer: 0 and the JS guide 4, no 2: ' + css(4));
    assert.ok(/background-position: 0ch 0$/.test(css(1)), 'XML lines unchanged');
    console.log('  ok  default "outer": no guide for the element holding the CDATA inside the JS');

    // Plain XML (no JavaScript in CDATA): guides only when VS Code's own are off, and the same as VS Code's.
    const plainText = '<root>\n  <item>\n    <name/>\n  </item>\n</root>';
    const plainPath = path.join(root, 'plain.xml');
    fs.writeFileSync(plainPath, plainText);
    const plainDoc = new TextDocument(Uri.file(plainPath), plainText);
    state.docs.push(plainDoc);
    editor.document = plainDoc;
    editor.options = { tabSize: 8, insertSpaces: true };
    state.editorSettings.xml['guides.indentation'] = true;
    ev.selection.fire({});
    await sleep(80);
    assert.deepStrictEqual(last(), [], 'plain XML: VS Code draws its own guides');
    assert.strictEqual(editor.options.tabSize, 8, 'plain XML: tab size left alone');
    state.editorSettings.xml['guides.indentation'] = false;
    ev.selection.fire({});
    await sleep(80);
    assert.ok(
        /background-position: 0ch 0, 2ch 0$/.test(css(2)),
        "plain XML with VS Code's guides off: XML guides only: " + css(2),
    );
    console.log("  ok  plain XML: no guides of ours unless VS Code's are off; tab size untouched");

    // Turned off -> cleared.
    state.settings.guides = false;
    ev.selection.fire({});
    await sleep(80);
    assert.deepStrictEqual(last(), [], 'cleared when xmljs.guides is off');
    console.log('  ok  highlight follows the cursor; setting off clears the guides');

    await ext.deactivate();
    fs.rmSync(root, { recursive: true, force: true });
    console.log('guides view: all passed');
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
