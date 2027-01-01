'use strict';

/**
 * Formatting XML with embedded JS (Option+Shift+F in XML files):
 *   1. the XML with your XML formatter (VS Code's Format Document);
 *   2. the code of each CDATA block with your JavaScript formatter;
 *   3. the code on lines of its own, never on the `<![CDATA[` line (`xmljs.formatCodeOnOwnLines`);
 *   4. the code indented one level under its tag (`xmljs.formatIndentJs`).
 * Only the code of the blocks changes in steps 2 to 4, as one edit.
 */

const vscode = require('vscode');
const { LANGUAGES, MESSAGES } = require('../constants');
const { setting, indentWidths, defaultFormatter } = require('../settings');
const { log } = require('../log');
const { displayPath, applyOffsetEditsToDocument } = require('../vscodeUtil');
const { lineBreakOf, findCdataBlocks } = require('../core/cdata');
const { buildGeneratedJs, generatedOffsetOf } = require('../core/generatedJs');
const { jsEditsToXml } = require('../core/jsToXml');
const { codeOnOwnLines, indentCodeUnderTags } = require('../core/indent');
const { blockEdits } = require('../core/textEdits');
const { usesPrettierFor, formatWithPrettier } = require('./prettier');
const { formatInGeneratedJsEditor } = require('./editorFormatter');
const { ensureTracked } = require('../tracking/tracker');
const { syncNow } = require('../tracking/sync');
const { indentForXml } = require('../editor/indentWidthSwitch');

function nonEmptySelection(editor) {
    return editor.selection && !editor.selection.isEmpty ? editor.selection : null;
}

function notify(note) {
    if (note) vscode.window.showInformationMessage(`XMLJS: ${note}`);
}

/**
 * Prettier: each block's code is formatted as a file of its own and replaces that code.
 * Your formatter decides everything inside the code; the XML layout around it stays.
 */
async function formatBlocksWithPrettier(xmlDoc, xml, generated, selection) {
    const lineBreak = lineBreakOf(xml);
    let out = xml;
    let via = null;
    for (let i = generated.codes.length - 1; i >= 0; i--) {
        const range = generated.codes[i];
        const code = xml.slice(range.start, range.end);
        if (!/\S/.test(code)) continue;
        let part;
        if (selection) {
            if (selection.end <= range.start || selection.start >= range.end) continue;
            part = {
                rangeStart: Math.max(selection.start, range.start) - range.start,
                rangeEnd: Math.min(selection.end, range.end) - range.start,
            };
        }
        let result;
        try {
            result = await formatWithPrettier(code, xmlDoc.uri, part);
        } catch (e) {
            return { note: `Prettier could not format the embedded JS: ${e.message.split('\n')[0]}` };
        }
        if (result.text === null) return { note: `Not formatted: ${result.note}.` };
        via = result.via;
        const formatted = result.text.replace(/(\r\n|\n|\r)$/, '').replace(/\r\n|\r|\n/g, lineBreak);
        if (formatted.includes(']]>'))
            return { note: 'Formatting was not applied: the code would contain "]]>", which ends a CDATA section.' };
        out = out.slice(0, range.start) + formatted + out.slice(range.end);
    }
    return { xml: out, via };
}

/** Another formatter: format the whole generated JS in its editor, then carry the result back. */
async function formatBlocksInEditor(editor, xml, generated, selection) {
    const xmlDoc = editor.document;
    const t = await ensureTracked(xmlDoc);
    if (!t) return { note: MESSAGES.notCovered };
    await syncNow(t, xml);
    let jsSelection = null;
    if (selection) {
        const jsDoc = await vscode.workspace.openTextDocument(t.generatedUri);
        jsSelection = new vscode.Range(
            jsDoc.positionAt(generatedOffsetOf(generated, selection.start)),
            jsDoc.positionAt(generatedOffsetOf(generated, selection.end)),
        );
    }
    const formatted = await formatInGeneratedJsEditor(t, editor, jsSelection, generated.text);
    const result = jsEditsToXml(xml, setting('tags'), formatted);
    if (result.error) return { note: `Formatting was not applied: ${result.error}.` };
    const formatter = defaultFormatter(LANGUAGES.javascript, xmlDoc.uri) || "VS Code's choice";
    return { xml: result.newXml, via: `${formatter} (in the generated JS editor)` };
}

/**
 * Formats the embedded JS of the XML in `editor` and applies it as one edit.
 * @param {{start:number,end:number} | null} selection XML offsets, or null for everything
 */
async function formatEmbeddedJs(editor, selection) {
    const xmlDoc = editor.document;
    const xml = xmlDoc.getText();
    const tags = setting('tags');
    const generated = buildGeneratedJs(xml, tags);
    if (!generated) return MESSAGES.noEmbeddedJs;

    const formatted = usesPrettierFor(xmlDoc.uri)
        ? await formatBlocksWithPrettier(xmlDoc, xml, generated, selection)
        : await formatBlocksInEditor(editor, xml, generated, selection);
    if (formatted.note) return formatted.note;
    if (!formatted.via) return null; // nothing selected inside the code

    let result = formatted.xml;
    if (setting('formatCodeOnOwnLines')) result = codeOnOwnLines(result, tags);
    if (setting('formatIndentJs')) {
        const unit = (editor.options || {}).insertSpaces === false ? '\t' : ' '.repeat(indentWidths(xmlDoc.uri).xml);
        result = indentCodeUnderTags(result, tags, unit);
    }
    if (xmlDoc.getText() !== xml) return 'The XML changed while formatting; try again.';
    const edits = blockEdits(xml, findCdataBlocks(xml, tags), result, findCdataBlocks(result, tags));
    if (!edits.length) {
        log(`JavaScript formatter ${formatted.via}: no changes in ${displayPath(xmlDoc.uri)}`);
        return null;
    }
    await applyOffsetEditsToDocument(xmlDoc, edits);
    log(
        `Formatted the embedded JS in ${displayPath(xmlDoc.uri)} with ${formatted.via}: ${edits.length} block(s) changed`,
    );
    return null;
}

function selectionOffsets(editor) {
    const selection = nonEmptySelection(editor);
    if (!selection) return null;
    return { start: editor.document.offsetAt(selection.start), end: editor.document.offsetAt(selection.end) };
}

/** Command: the XML with your XML formatter, then the embedded JS with your JS formatter. */
async function formatXmlAndJs() {
    const editor = vscode.window.activeTextEditor;
    if (!editor) return;
    const doc = editor.document;
    const hasSelection = !!nonEmptySelection(editor);
    // The XML formatter uses the editor's tab size: make it the XML width first (inside a
    // CDATA block the extension sets the JS width).
    indentForXml(editor);
    const before = doc.getText();
    await vscode.commands.executeCommand(
        hasSelection ? 'editor.action.formatSelection' : 'editor.action.formatDocument',
    );
    const xmlFormatter = defaultFormatter(LANGUAGES.xml, doc.uri) || '(none set)';
    log(`XML formatter ${xmlFormatter}: ${doc.getText() === before ? 'no changes' : 'formatted'}`);
    notify(await formatEmbeddedJs(editor, selectionOffsets(editor)));
}

/** Command: only the embedded JS. */
async function formatEmbeddedJsOnly() {
    const editor = vscode.window.activeTextEditor;
    if (!editor) return;
    notify(await formatEmbeddedJs(editor, selectionOffsets(editor)));
}

module.exports = { formatXmlAndJs, formatEmbeddedJsOnly };
