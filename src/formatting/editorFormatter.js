'use strict';

/**
 * Formatting the generated JS with a formatter other than Prettier. Only VS Code's own
 * Format Document command applies `editor.defaultFormatter`, and only on the active
 * editor, so the generated JS is shown for a moment in the XML's editor group.
 */

const vscode = require('vscode');
const { findTab } = require('../vscodeUtil');
const { writeGeneratedJs } = require('../tracking/generatedFiles');

/**
 * @param {import('../tracking/registry').TrackedXml} t
 * @param {vscode.TextEditor} xmlEditor
 * @param {vscode.Range | null} selection in the generated JS
 * @param {string} js the text to format (what the XML produces)
 * @returns {Promise<string>} the formatted text; the generated file is put back afterwards
 */
async function formatInGeneratedJsEditor(t, xmlEditor, selection, js) {
    const jsDoc = await vscode.workspace.openTextDocument(t.generatedUri);
    const hadTab = !!findTab(t.generatedUri);
    t.formatting = true;
    try {
        if (jsDoc.getText() !== js) await writeGeneratedJs(t, js);
        await vscode.window.showTextDocument(jsDoc, {
            viewColumn: xmlEditor.viewColumn,
            preview: false,
            preserveFocus: false,
            selection: selection || undefined,
        });
        await vscode.commands.executeCommand(
            selection ? 'editor.action.formatSelection' : 'editor.action.formatDocument',
        );
        const formatted = jsDoc.getText();
        await writeGeneratedJs(t, t.expectedJs);
        const tab = !hadTab && findTab(t.generatedUri);
        if (tab) await vscode.window.tabGroups.close(tab, true);
        return formatted;
    } finally {
        t.formatting = false;
        await vscode.window.showTextDocument(xmlEditor.document, {
            viewColumn: xmlEditor.viewColumn,
            preserveFocus: false,
            selection: xmlEditor.selection,
        });
    }
}

module.exports = { formatInGeneratedJsEditor };
