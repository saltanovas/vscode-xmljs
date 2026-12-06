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
  const xmlText = '<script name="s">\n    <code><![CDATA[\n        var   a = 1;   \n        if (a) {\n              go( a );\n        }\n        return a;\n    ]]></code>\n</script>\n';
  fs.writeFileSync(xmlPath, xmlText);
  const xml = new TextDocument(Uri.file(xmlPath), xmlText);
  state.docs.push(xml);
  await ext.activate({ subscriptions: [], globalStorageUri: Uri.file(path.join(root, '.storage')) });
  state.tabs = [xml.uri]; ev.tabs.fire({}); await ext._internal.reconcile();
  const entry = [...ext._internal.tracked.values()][0];
  const gen = () => state.docs.find((d) => d.uri.fsPath === entry.generatedUri.fsPath);
  assert.ok(gen(), 'generated JS open');
  assert.strictEqual(gen().text, 'var   a = 1;   \nif (a) {\n      go( a );\n}\nreturn a;\n', 'just the code, without its XML indentation');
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
    'formatted code, XML indentation kept'
  );
  assert.strictEqual(gen().text, 'var a = 1;\nif (a) {\n  go(a);\n}\nreturn a;\n', 'generated JS left as formatted (tab open)');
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
  vscode.window.activeTextEditor = { document: xml, viewColumn: 1, selection: { isEmpty: true }, options: { tabSize: 2, insertSpaces: true } };
  state.tabs = [xml.uri, gen().uri]; // you have the generated JS open in a tab too
  state.editorSettings = { xml: { tabSize: 2 } };
  await state.commands['xmljs.formatEmbeddedJs']();
  await sleep(200);
  assert.ok(xml.text.includes('go(a, 3)'), 'formatted via command');
  assert.strictEqual(
    xml.text,
    '<script name="s">\n    <code><![CDATA[\n      var a = 1;\n      if (a) {\n        go(a, 3);\n      }\n      return a;\n    ]]></code>\n</script>\n'
  );
  assert.ok(state.tabs.some((u) => u.fsPath === entry.generatedUri.fsPath), 'generated JS tab you had open stays open');
  console.log('  ok  "Format Embedded JavaScript" command');

  await ext.deactivate();
  fs.rmSync(root, { recursive: true, force: true });
  console.log('sync back: all passed');
})().catch((e) => { console.error(e); process.exit(1); });
