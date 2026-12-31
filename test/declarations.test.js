'use strict';
// Scripts calling each other by name: headers -> declarations (src/core/scriptDeclarations.js),
// and the index that keeps .xmljs/scripts.d.ts current (src/declarations/scriptIndex.js).
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseScriptHeader, buildDeclarations } = require('../src/core/scriptDeclarations');
const fake = require('./load-extension');
const { state, ev, Uri, ext, sleep, TIMINGS } = fake;
fake.fastTimings({ declarationsDebounceMs: 20 });

const script = (name, params = '', label = '') =>
    [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<!-- a comment before the root, with name="decoy" -->',
        `<script name="${name}">`,
        label ? `  <label>${label}</label>` : '',
        params ? `  <parameterList>\n${params}\n  </parameterList>` : '',
        '  <script><![CDATA[',
        '    var x = "<script name=\\"Not.A.Header\\">";',
        '  ]]></script>',
        '</script>',
        '',
    ]
        .filter((l) => l !== '')
        .join('\n');
const param = (name, type, mandatory, direction = 'in') =>
    `    <parameter name="${name}" type="${direction}">\n      <label>Label of ${name}</label>\n      <mandatory>${mandatory}</mandatory>\n      <type>${type}</type>\n    </parameter>`;

// ---------------------------------------------------------------- headers
const sample = fs.readFileSync(path.join(__dirname, 'fixtures/sample.xml'), 'utf8');
assert.deepStrictEqual(parseScriptHeader(sample), {
    name: 'Samples.Shop.SonarQubeCheck',
    label: 'SonarQubeCheck',
    parameters: [{ name: 'basketId', direction: 'in', mandatory: true, type: 'string' }],
});
const h = parseScriptHeader(
    script('A.B &amp; C', [param('x', 'integer', 'false'), param('y', 'string', 'true', 'out')].join('\n')),
);
assert.strictEqual(h.name, 'A.B & C', 'entities decoded');
assert.strictEqual(h.label, '', "a parameter's label is not the script's");
assert.deepStrictEqual(
    h.parameters.map((p) => [p.name, p.direction, p.mandatory, p.type]),
    [
        ['x', 'in', false, 'integer'],
        ['y', 'out', true, 'string'],
    ],
);
assert.strictEqual(parseScriptHeader('<root><item/></root>'), null, 'other XML: no header');
assert.strictEqual(parseScriptHeader('<script><![CDATA[a();]]></script>'), null, 'no name: no header');
assert.strictEqual(parseScriptHeader("<code name='X.y'/>").name, 'X.y', 'any configured tag, single quotes');
console.log('  ok  headers: name, label, parameters; other XML ignored');

// ---------------------------------------------------------------- declarations
const decl = buildDeclarations([
    { header: parseScriptHeader(sample), file: 'scripts/check.xml' },
    {
        header: {
            name: 'Top',
            label: 'Top level',
            parameters: [
                { name: 'a', direction: 'in', mandatory: false, type: 'integer' },
                { name: 'default', direction: 'out', mandatory: true, type: 'Basket' },
                { name: 'c', direction: 'in', mandatory: false, type: 'boolean' },
            ],
        },
        file: 't.xml',
    },
    { header: { name: 'Has.Bad-Name', label: '', parameters: [] }, file: 'bad.xml' },
]);
assert.ok(decl.includes('declare namespace Samples.Shop {\n'), 'dotted name -> namespace');
assert.ok(decl.includes('  function SonarQubeCheck(basketId: string): any;'), 'signature with mapped type');
assert.ok(decl.includes('Defined in scripts/check.xml'), 'where it is defined, in the docs');
assert.ok(
    decl.includes('declare function Top(a: number, default_1: any, c?: boolean): any;'),
    'only trailing optionals; reserved word renamed; unknown type any',
);
assert.ok(decl.includes('@param default_1 out, mandatory, Basket'), 'direction and header type in the docs');
assert.ok(!decl.includes('Bad-Name'), 'names that cannot be called with dots are skipped');
assert.ok(decl.indexOf('Samples.Shop') < decl.indexOf('Top('), 'sorted by name');
console.log('  ok  declarations: namespaces, signatures, docs, unusable names skipped');

// ---------------------------------------------------------------- the index in the extension
(async () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'xmljs-decl-')));
    state.folder = { uri: Uri.file(root), name: 'legacy' };
    const write = (rel, text) => {
        const p = path.join(root, rel);
        fs.mkdirSync(path.dirname(p), { recursive: true });
        fs.writeFileSync(p, text);
        return p;
    };
    write('scripts/check.xml', sample);
    const orderPath = write(
        'scripts/shop/order.xml',
        script('Samples.Shop.PlaceOrder', param('basketId', 'string', 'true')),
    );
    write('other/config.xml', '<config><item/></config>\n');
    const dts = path.join(root, '.xmljs/scripts.d.ts');
    const jsconfig = path.join(root, '.xmljs/jsconfig.json');
    const declarations = () => (fs.existsSync(dts) ? fs.readFileSync(dts, 'utf8') : null);
    const settle = () => sleep(TIMINGS.declarationsDebounceMs + 60);

    await ext.activate({ subscriptions: [] });
    await settle();
    assert.ok(
        declarations().includes('function SonarQubeCheck(basketId: string)') &&
            declarations().includes('function PlaceOrder(basketId: string)'),
    );
    assert.ok(!declarations().includes('config'), 'other XML not declared');
    const config = JSON.parse(fs.readFileSync(jsconfig, 'utf8'));
    assert.deepStrictEqual(config.include, ['**/*.js', '**/*.d.ts'], 'jsconfig makes .xmljs/ one project');
    console.log('  ok  startup: every script in the workspace declared, with the jsconfig');

    // A new file, a change saved on disk, a deleted file.
    const newPath = write('scripts/new.xml', script('Samples.New', param('n', 'integer', 'true')));
    state.watcher.create.fire(Uri.file(newPath));
    write(
        'scripts/shop/order.xml',
        script(
            'Samples.Shop.PlaceOrder',
            [param('basketId', 'string', 'true'), param('express', 'boolean', 'false')].join('\n'),
        ),
    );
    state.watcher.change.fire(Uri.file(orderPath));
    fs.unlinkSync(path.join(root, 'scripts/check.xml'));
    state.watcher.delete.fire(Uri.file(path.join(root, 'scripts/check.xml')));
    await settle();
    assert.ok(declarations().includes('function New(n: number)'), 'added');
    assert.ok(declarations().includes('function PlaceOrder(basketId: string, express?: boolean)'), 'changed');
    assert.ok(!declarations().includes('SonarQubeCheck'), 'deleted');
    console.log('  ok  files added, changed and deleted on disk');

    // Editing a header in an open document: followed before saving.
    const doc = await fake.vscode.workspace.openTextDocument(Uri.file(newPath));
    doc.text = doc.text.replace('<parameter name="n"', '<parameter name="count"');
    ev.change.fire({ document: doc, contentChanges: [{}] });
    await settle();
    assert.ok(declarations().includes('function New(count: number)'), 'unsaved header edit followed');
    const mtime = fs.statSync(dts).mtimeMs;
    doc.text = doc.text.replace('var x', 'var y'); // the code, not the header
    ev.change.fire({ document: doc, contentChanges: [{}] });
    await settle();
    assert.strictEqual(fs.statSync(dts).mtimeMs, mtime, 'code edits leave the declarations alone');
    console.log('  ok  header edits in open documents followed; code edits do not rewrite');

    // Go to definition on another script's name: from its declaration to the script file.
    const { toScriptFileLocation } = require('../src/declarations/scriptIndex');
    const lines = declarations().split('\n');
    const declLine = lines.findIndex((l) => l.includes('function PlaceOrder('));
    const loc = toScriptFileLocation(
        new fake.vscode.Location(Uri.file(dts), new fake.vscode.Range(declLine, 11, declLine, 21)),
    );
    assert.strictEqual(loc.uri.fsPath, orderPath, 'the script file');
    assert.deepStrictEqual(
        [loc.range.start.line, loc.range.start.character],
        [2, 8],
        'at its name (after the comment line)',
    );
    const link = toScriptFileLocation({
        targetUri: Uri.file(dts),
        targetRange: new fake.vscode.Range(declLine, 0, declLine, 5),
    });
    assert.strictEqual(link.targetUri.fsPath, orderPath, 'links too');
    const other = new fake.vscode.Location(Uri.file('/lib/lib.es5.d.ts'), new fake.vscode.Range(1, 0, 1, 1));
    assert.strictEqual(toScriptFileLocation(other), other, 'other declaration files as they are');
    console.log('  ok  go to definition on another script leads to its file');

    // Turned off: the files go away; on again: back.
    state.settings.scriptDeclarations = false;
    ev.config.fire({ affectsConfiguration: (s) => s === 'xmljs' || s === 'xmljs.scriptDeclarations' });
    await settle();
    assert.ok(!fs.existsSync(dts) && !fs.existsSync(jsconfig), 'removed when off');
    delete state.settings.scriptDeclarations;
    ev.config.fire({ affectsConfiguration: (s) => s === 'xmljs' || s === 'xmljs.scriptDeclarations' });
    await settle();
    assert.ok(declarations().includes('function PlaceOrder('), 'written again when on');
    console.log('  ok  xmljs.scriptDeclarations turns it off and on');

    await ext.deactivate();
    fs.rmSync(root, { recursive: true, force: true });
    console.log('declarations: all passed');
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
