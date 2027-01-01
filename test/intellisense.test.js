'use strict';
// IntelliSense in the XML (src/intellisense/): each request is asked on the generated JS and
// the answer mapped back. A small stand-in plays VS Code's JavaScript support: it answers
// from the generated file's text, so these tests check the forwarding and the mapping.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const fake = require('./load-extension');
const { vscode, state, ev, Uri, ext, sleep } = fake;
fake.fastTimings();

// ---------------------------------------------------------------- the JavaScript stand-in
const calls = [];
const wordAt = (text, offset) => {
    let s = offset;
    let e = offset;
    while (s > 0 && /\w/.test(text[s - 1])) s--;
    while (e < text.length && /\w/.test(text[e])) e++;
    return { s, e, word: text.slice(s, e) };
};
const occurrences = (doc, word) => {
    const out = [];
    const re = new RegExp(`\\b${word}\\b`, 'g');
    let m;
    while ((m = re.exec(doc.getText())))
        out.push(new vscode.Range(doc.positionAt(m.index), doc.positionAt(m.index + word.length)));
    return out;
};
const libUri = Uri.file('/lib/lib.es5.d.ts');
const original = vscode.commands.executeCommand;
vscode.commands.executeCommand = async (id, uri, pos, ...rest) => {
    if (!id.startsWith('vscode.')) return original(id, uri, pos, ...rest);
    const doc = state.docs.find((d) => d.uri.fsPath === uri.fsPath);
    assert.ok(doc && doc.uri.fsPath.endsWith('.js'), `${id} asked on the generated JS, not ${uri.fsPath}`);
    const text = doc.getText();
    const offset = doc.offsetAt(pos);
    calls.push({ id, text, offset, args: rest });
    const { s, e, word } = wordAt(text, offset);
    const wordRange = new vscode.Range(doc.positionAt(s), doc.positionAt(e));
    switch (id) {
        case 'vscode.executeCompletionItemProvider': {
            const [, resolveCount = 0] = rest;
            const labels = text[s - 1] === '.' ? ['id', 'items', 'total'] : ['addTax', 'order', 'JSON'];
            return new vscode.CompletionList(
                labels.map((label, i) =>
                    Object.assign(new vscode.CompletionItem(label, 1), {
                        range: { inserting: new vscode.Range(wordRange.start, pos), replacing: wordRange },
                        documentation: i < resolveCount ? `docs of ${label}` : undefined,
                        additionalTextEdits: [{ range: new vscode.Range(0, 0, 0, 0), newText: 'import x;\n' }],
                        command:
                            i === 0
                                ? { command: 'editor.action.triggerParameterHints' }
                                : { command: '_typescript.onCompletionAccepted', arguments: [doc.uri] },
                    }),
                ),
                false,
            );
        }
        case 'vscode.executeHoverProvider':
            return word ? [new vscode.Hover([`hover: ${word}`], wordRange)] : [];
        case 'vscode.executeSignatureHelpProvider':
            return { signatures: [{ label: 'addTax(amount, rate)' }], activeSignature: 0, activeParameter: 0 };
        case 'vscode.executeDefinitionProvider': {
            const decl = new RegExp(`(function|var) (${word})\\b`).exec(text);
            const local = decl
                ? [
                      new vscode.Location(
                          doc.uri,
                          new vscode.Range(
                              doc.positionAt(decl.index + decl[1].length + 1),
                              doc.positionAt(decl.index + decl[0].length),
                          ),
                      ),
                  ]
                : [];
            return [...local, new vscode.Location(libUri, new vscode.Range(10, 0, 10, 5))];
        }
        case 'vscode.executeTypeDefinitionProvider':
            return [{ originSelectionRange: wordRange, targetUri: libUri, targetRange: new vscode.Range(1, 0, 1, 4) }];
        case 'vscode.executeReferenceProvider':
            return occurrences(doc, word).map((r) => new vscode.Location(doc.uri, r));
        case 'vscode.executeDocumentHighlights':
            return occurrences(doc, word).map((r) => new vscode.DocumentHighlight(r, 1));
        case 'vscode.prepareRename':
            return { range: wordRange, placeholder: word };
        case 'vscode.executeDocumentRenameProvider': {
            const we = new vscode.WorkspaceEdit();
            for (const r of occurrences(doc, word)) we.replace(doc.uri, r, rest[0]);
            return we;
        }
        default:
            return undefined;
    }
};

// ---------------------------------------------------------------- helpers
const textAt = (doc, range) => doc.getText().slice(doc.offsetAt(range.start), doc.offsetAt(range.end));
const posOf = (doc, marker, after = 0) => doc.positionAt(doc.getText().indexOf(marker) + after);
const token = { isCancellationRequested: false };

(async () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'xmljs-is-')));
    state.folder = { uri: Uri.file(root) };
    const xmlPath = path.join(root, 'order.xml');
    fs.writeFileSync(
        xmlPath,
        [
            '<script name="s">',
            '  <label>x</label>',
            '  <script><![CDATA[',
            '    function addTax(amount, rate) {',
            '      return amount * (1 + rate);',
            '    }',
            '    var order = { id: 7, total: 100 };',
            '    order',
            '  ]]></script>',
            '  <code><![CDATA[addTax(order.total, 0.21);]]></code>',
            '</script>',
            '',
        ].join('\n'),
    );
    await ext.activate({ subscriptions: [] });
    const xml = await vscode.workspace.openTextDocument(Uri.file(xmlPath));
    await vscode.window.showTextDocument(xml);
    ev.activeEditor.fire(vscode.window.activeTextEditor);
    await ext._internal.reconcile();
    await sleep(100);
    const p = state.providers;

    // Completion right after typing ".", before the regular sync ran: the generated JS is
    // brought up to date first, so the "." is there.
    xml.text = xml.text.replace('    order\n', '    order.\n');
    ev.change.fire({ document: xml, contentChanges: [{}] });
    const afterDot = posOf(xml, 'order.\n', 6);
    const list = await p.completion.provideCompletionItems(xml, afterDot, token, { triggerCharacter: '.' });
    const asked = calls.filter((c) => c.id === 'vscode.executeCompletionItemProvider').pop();
    assert.strictEqual(
        asked.text.slice(asked.offset - 6, asked.offset),
        'order.',
        'asked right after the "." in the generated JS',
    );
    assert.deepStrictEqual(asked.args, ['.', 0], 'trigger character passed on, nothing resolved up front');
    assert.deepStrictEqual(
        list.items.map((i) => i.label),
        ['id', 'items', 'total'],
    );
    const item = list.items[1];
    assert.strictEqual(item.range.inserting.start.line, afterDot.line, 'range mapped onto the XML line');
    assert.strictEqual(item.range.inserting.start.character, afterDot.character);
    assert.strictEqual(item.additionalTextEdits, undefined, 'edits elsewhere left out');
    assert.strictEqual(list.items[0].command.command, 'editor.action.triggerParameterHints', 'harmless command kept');
    assert.strictEqual(item.command, undefined, 'command about the generated file dropped');
    console.log('  ok  completion right after "." (generated JS updated first), ranges on the XML');

    // The regular sync still saves the generated file afterwards, and nothing echoes into the XML.
    const xmlNow = xml.text;
    await sleep(150);
    const tracked = [...ext._internal.tracked.values()][0];
    assert.ok(fs.readFileSync(tracked.generatedUri.fsPath, 'utf8').includes('order.\n'), 'saved by the regular sync');
    assert.strictEqual(xml.text, xmlNow, 'XML unchanged');
    console.log('  ok  the generated file is saved by the regular sync afterwards, no echo');

    // Documentation is fetched when a suggestion is highlighted.
    assert.strictEqual(item.documentation, undefined);
    const resolved = await p.completion.resolveCompletionItem(item, token);
    assert.strictEqual(resolved.documentation, 'docs of items');
    console.log('  ok  documentation of a suggestion fetched when it is highlighted');

    // Completion at the end of a one-line block (cursor before "]]>").
    const endOfOneLiner = posOf(xml, '0.21);', 6);
    await p.completion.provideCompletionItems(xml, endOfOneLiner, token, {});
    const asked2 = calls.filter((c) => c.id === 'vscode.executeCompletionItemProvider').pop();
    assert.strictEqual(asked2.text.slice(asked2.offset - 6, asked2.offset), '0.21);');
    console.log('  ok  completion at the end of a one-line block');

    // Outside the scripts: nothing is asked.
    const before = calls.length;
    assert.strictEqual(await p.completion.provideCompletionItems(xml, posOf(xml, '<label>', 2), token, {}), undefined);
    assert.strictEqual(await p.hover.provideHover(xml, posOf(xml, 'name="s"', 2), token), undefined);
    assert.strictEqual(calls.length, before, 'XML markup: JavaScript support not asked');
    console.log('  ok  outside the scripts: left to the XML support');

    // Hover and parameter hints.
    const onAddTaxCall = posOf(xml, 'addTax(order', 2);
    const hover = await p.hover.provideHover(xml, onAddTaxCall, token);
    assert.deepStrictEqual(hover.contents, ['hover: addTax']);
    assert.strictEqual(textAt(xml, hover.range), 'addTax');
    const sig = await p.signatureHelp.provideSignatureHelp(xml, posOf(xml, 'addTax(order', 7), token, {
        triggerCharacter: '(',
    });
    assert.strictEqual(sig.signatures[0].label, 'addTax(amount, rate)');
    console.log('  ok  hover and parameter hints');

    // Go to definition: the declaration in another block of the same XML; other files untouched.
    const defs = await p.definition.provideDefinition(xml, onAddTaxCall, token);
    assert.strictEqual(defs[0].uri.fsPath, xmlPath, 'definition in the XML, not the generated JS');
    assert.strictEqual(textAt(xml, defs[0].range), 'addTax');
    assert.strictEqual(defs[0].range.start.line, 3, 'on the function line');
    assert.strictEqual(defs[1].uri.fsPath, libUri.fsPath, 'other files as they are');
    const typeDefs = await p.typeDefinition.provideTypeDefinition(xml, onAddTaxCall, token);
    assert.strictEqual(typeDefs[0].targetUri.fsPath, libUri.fsPath);
    assert.strictEqual(textAt(xml, typeDefs[0].originSelectionRange), 'addTax', 'link origin mapped to the XML');
    console.log('  ok  go to definition and type definition');

    // Find references and highlights: every use, in both blocks.
    const refs = await p.references.provideReferences(
        xml,
        posOf(xml, 'var order', 5),
        { includeDeclaration: true },
        token,
    );
    assert.deepStrictEqual(
        refs.map((r) => textAt(xml, r.range)),
        ['order', 'order', 'order'],
    );
    assert.ok(refs.every((r) => r.uri.fsPath === xmlPath));
    assert.strictEqual(refs[2].range.start.line, 9, 'the use in the second block');
    const highlights = await p.highlights.provideDocumentHighlights(xml, posOf(xml, 'var order', 5), token);
    assert.deepStrictEqual(
        highlights.map((h) => textAt(xml, h.range)),
        ['order', 'order', 'order'],
    );
    console.log('  ok  find references and highlights, across blocks');

    // Rename: edits land on the XML only, in both blocks.
    const prepared = await p.rename.prepareRename(xml, posOf(xml, 'var order', 5), token);
    assert.strictEqual(textAt(xml, prepared.range), 'order');
    const renameEdit = await p.rename.provideRenameEdits(xml, posOf(xml, 'var order', 5), 'basket', token);
    assert.ok(
        renameEdit.edits.every((e) => e.uri.fsPath === xmlPath),
        'only the XML is edited',
    );
    await vscode.workspace.applyEdit(renameEdit);
    assert.ok(
        xml.text.includes('var basket = {') &&
            xml.text.includes('    basket.\n') &&
            xml.text.includes('addTax(basket.total'),
    );
    assert.ok(xml.text.includes('<script name="s">') && xml.text.includes('<label>x</label>'), 'markup untouched');
    console.log('  ok  rename: edits on the XML, in every block, markup untouched');

    // Edits of its own in the generated JS (not in the XML yet): IntelliSense waits for them.
    await sleep(100);
    const t = [...ext._internal.tracked.values()][0];
    const js = state.docs.find((d) => d.uri.fsPath === t.generatedUri.fsPath);
    js.text = js.text + '// typed in the generated JS\n';
    const before2 = calls.length;
    assert.strictEqual(await p.hover.provideHover(xml, onAddTaxCall, token), undefined);
    assert.strictEqual(calls.length, before2);
    console.log('  ok  edits of its own in the generated JS: not overwritten, IntelliSense waits');

    // Turned off.
    state.settings.intellisense = false;
    assert.strictEqual(await p.completion.provideCompletionItems(xml, afterDot, token, {}), undefined);
    delete state.settings.intellisense;
    console.log('  ok  xmljs.intellisense turns it off');

    await ext.deactivate();
    fs.rmSync(root, { recursive: true, force: true });
    console.log('intellisense: all passed');
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
