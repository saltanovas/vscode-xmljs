'use strict';

/** Small helpers around VS Code documents, editors, tabs and URIs. */

const vscode = require('vscode');
const path = require('path');

// Windows and macOS file systems are case-insensitive by default; compare paths accordingly.
const CASE_INSENSITIVE_FS = process.platform === 'win32' || process.platform === 'darwin';

/** A stable key for a URI, for maps and comparisons (the same file may be spelled differently). */
function uriKey(uri) {
    const p = uri.scheme === 'file' ? uri.fsPath : uri.toString();
    return CASE_INSENSITIVE_FS ? p.toLowerCase() : p;
}

function sameUri(a, b) {
    return uriKey(a) === uriKey(b);
}

/** Path for messages: relative to the workspace when possible. */
function displayPath(uri) {
    return vscode.workspace.asRelativePath(uri, true);
}

function parentUri(uri) {
    return uri.with({ path: path.posix.dirname(uri.path) });
}

/** The loaded document for a URI (also documents not shown in any editor). */
function findOpenDocument(uri) {
    const k = uriKey(uri);
    return vscode.workspace.textDocuments.find((d) => uriKey(d.uri) === k);
}

function isShownInEditor(uri) {
    const k = uriKey(uri);
    return vscode.window.visibleTextEditors.some((ed) => uriKey(ed.document.uri) === k);
}

/** Keys of all files shown in a tab (the modified side for diff tabs). */
function tabKeys() {
    const keys = new Set();
    for (const group of vscode.window.tabGroups.all) {
        for (const tab of group.tabs) {
            if (tab.input instanceof vscode.TabInputText) keys.add(uriKey(tab.input.uri));
            else if (tab.input instanceof vscode.TabInputTextDiff) keys.add(uriKey(tab.input.modified));
        }
    }
    return keys;
}

function findTab(uri) {
    const k = uriKey(uri);
    for (const group of vscode.window.tabGroups.all) {
        for (const tab of group.tabs)
            if (tab.input instanceof vscode.TabInputText && uriKey(tab.input.uri) === k) return tab;
    }
    return undefined;
}

function fullRange(doc) {
    return new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length));
}

/** Applies offset-based edits `{start, end, text}` to a document as one undo step. */
function applyOffsetEditsToDocument(doc, edits) {
    const we = new vscode.WorkspaceEdit();
    for (const e of edits)
        we.replace(doc.uri, new vscode.Range(doc.positionAt(e.start), doc.positionAt(e.end)), e.text);
    return vscode.workspace.applyEdit(we);
}

module.exports = {
    uriKey,
    sameUri,
    displayPath,
    parentUri,
    findOpenDocument,
    isShownInEditor,
    tabKeys,
    findTab,
    fullRange,
    applyOffsetEditsToDocument,
};
