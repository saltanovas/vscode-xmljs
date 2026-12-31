'use strict';

/**
 * Which open documents are XMLJS. Every feature asks here, so a file that is not
 * detected (see detectXmlJs.js) is plain XML everywhere: no generated JS, no guides,
 * no tab-size switching, and Format Document stays VS Code's own.
 *
 * Results are cached per document version, and published to keybindings and menus
 * as the context key `xmljs.isXmlJs` for the active editor.
 */

const vscode = require('vscode');
const { LANGUAGES, CONTEXT_KEYS } = require('../constants');
const { setting } = require('../settings');
const { detectXmlJs } = require('./detectXmlJs');

/** @type {WeakMap<vscode.TextDocument, {version: number, generation: number, detection: {isXmlJs: boolean, reason: string}}>} */
const cache = new WeakMap();
/** Bumped when settings change, so every cached result is recomputed. */
let generation = 0;

function isXmlFile(doc) {
    return !!doc && doc.languageId === LANGUAGES.xml && doc.uri.scheme === 'file';
}

function isIncluded(doc) {
    return vscode.languages.match({ scheme: 'file', pattern: setting('include') }, doc) > 0;
}

/** Detection result of a document (cached until it or the settings change). */
function detectionOf(doc) {
    const cached = cache.get(doc);
    if (cached && cached.version === doc.version && cached.generation === generation) return cached.detection;
    const detection = detectXmlJs(doc.uri.fsPath, doc.getText(), setting('tags'));
    cache.set(doc, { version: doc.version, generation, detection });
    return detection;
}

/** Whether the extension's features apply to this document. */
function isXmlJsDocument(doc) {
    return isXmlFile(doc) && setting('enabled') && isIncluded(doc) && detectionOf(doc).isXmlJs;
}

/** After an edit: whether the document became XMLJS or stopped being XMLJS. */
function detectionChanged(doc) {
    const before = cache.get(doc);
    const now = detectionOf(doc);
    return !before || before.detection.isXmlJs !== now.isXmlJs;
}

/** Settings changed (tags, include, enabled): forget cached results. */
function resetDetections() {
    generation++;
}

/** Sets `xmljs.isXmlJs` for the active editor (used by the Format key and menus). */
function updateContextKey() {
    const editor = vscode.window.activeTextEditor;
    vscode.commands.executeCommand('setContext', CONTEXT_KEYS.isXmlJs, !!editor && isXmlJsDocument(editor.document));
}

module.exports = {
    isXmlFile,
    isIncluded,
    isXmlJsDocument,
    detectionOf,
    detectionChanged,
    resetDetections,
    updateContextKey,
};
