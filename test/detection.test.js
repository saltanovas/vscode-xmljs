'use strict';
// Detection rules (src/detection/detectXmlJs.js) and how the extension follows them.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { detectXmlJs } = require('../src/detection/detectXmlJs');
const fake = require('./load-extension');
const { state, ev, Uri, ext, sleep } = fake;
fake.fastTimings();

const TAGS = ['script', 'code'];
const withJs = '<root>\n  <script><![CDATA[\n    var a = 1;\n  ]]></script>\n</root>\n';
const plain = '<root>\n  <item name="a"/>\n</root>\n';

// ---------------------------------------------------------------- rules
assert.deepStrictEqual(detectXmlJs('/p/a.xmljs', plain, TAGS), { isXmlJs: true, reason: '.xmljs file' });
assert.strictEqual(detectXmlJs('/p/A.XMLJS', '', TAGS).isXmlJs, true, 'extension is case-insensitive');
assert.deepStrictEqual(detectXmlJs('/p/a.xml', withJs, TAGS), {
    isXmlJs: true,
    reason: 'JavaScript in <script><![CDATA[',
});
assert.strictEqual(detectXmlJs('/p/a.xml', plain, TAGS).isXmlJs, false, 'no CDATA: plain XML');
assert.strictEqual(
    detectXmlJs('/p/a.xml', '<root><![CDATA[ text ]]></root>', TAGS).isXmlJs,
    false,
    'CDATA outside the tags',
);
assert.strictEqual(detectXmlJs('/p/a.xml', '<script><![CDATA[]]></script>', TAGS).isXmlJs, false, 'empty CDATA');
assert.strictEqual(detectXmlJs('/p/a.xml', withJs, ['code']).isXmlJs, false, 'follows the configured tags');
console.log('  ok  rules: .xmljs always, XML with JavaScript in CDATA, else plain XML');

// ---------------------------------------------------------------- in the extension
(async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xmljs-detect-'));
    state.folder = { uri: Uri.file(root) };
    const write = (name, text) => {
        const p = path.join(root, name);
        fs.writeFileSync(p, text);
        return p;
    };
    const plainPath = write('plain.xml', plain);
    const xmljsPath = write('script.xmljs', withJs);
    await ext.activate({ subscriptions: [] });

    const open = async (p) => {
        const doc = await fake.vscode.workspace.openTextDocument(Uri.file(p));
        await fake.vscode.window.showTextDocument(doc);
        ev.activeEditor.fire(fake.vscode.window.activeTextEditor);
        await ext._internal.reconcile();
        return doc;
    };
    const trackedPaths = () => [...ext._internal.tracked.values()].map((t) => t.xmlUri.fsPath);
    const edit = async (doc, text) => {
        doc.text = text;
        ev.change.fire({ document: doc, contentChanges: [{}] });
        await ext._internal.reconcile();
    };

    // Plain XML: left alone.
    const plainDoc = await open(plainPath);
    assert.deepStrictEqual(trackedPaths(), [], 'plain XML is not tracked');
    assert.strictEqual(state.context['xmljs.isXmlJs'], false, "Format key stays VS Code's");
    console.log('  ok  plain XML: not tracked, Format key untouched');

    // .xmljs: tracked, with its generated JS.
    await open(xmljsPath);
    assert.deepStrictEqual(trackedPaths(), [xmljsPath], '.xmljs is tracked');
    assert.strictEqual(state.context['xmljs.isXmlJs'], true);
    const t = [...ext._internal.tracked.values()][0];
    assert.match(path.basename(t.generatedUri.fsPath), /^script_\w+\.js$/);
    assert.ok(fs.readFileSync(t.generatedUri.fsPath, 'utf8').includes('var a = 1;'));
    console.log('  ok  .xmljs: tracked, generated JS written');

    // Plain XML that gets a script block becomes XMLJS, and plain again when it is removed.
    ev.activeEditor.fire(await fake.vscode.window.showTextDocument(plainDoc));
    await edit(plainDoc, withJs);
    assert.ok(trackedPaths().includes(plainPath), 'detected after adding JS');
    assert.strictEqual(state.context['xmljs.isXmlJs'], true);
    await edit(plainDoc, plain);
    assert.ok(trackedPaths().includes(plainPath), 'kept for a moment (grace period)');
    await sleep(80);
    await ext._internal.reconcile();
    assert.ok(!trackedPaths().includes(plainPath), 'plain XML again: no longer tracked');
    assert.strictEqual(state.context['xmljs.isXmlJs'], false);
    console.log('  ok  detection follows edits (with a grace period before stopping)');

    // Without SonarQube for IDE: the generated file is still made (IntelliSense uses it).
    const lonePath = write('lone.xmljs', withJs);
    state.noSonarQube = true;
    await open(lonePath);
    assert.ok(trackedPaths().includes(lonePath), 'generated file without SonarQube too');
    assert.strictEqual(state.context['xmljs.isXmlJs'], true);
    state.noSonarQube = false;
    console.log('  ok  SonarQube for IDE is optional: the generated file is made either way');

    await ext.deactivate();
    fs.rmSync(root, { recursive: true, force: true });
    console.log('detection: all passed');
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
