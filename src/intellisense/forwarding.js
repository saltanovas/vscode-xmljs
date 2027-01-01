'use strict';

/**
 * IntelliSense in the XML, answered by VS Code's JavaScript support on the generated JS
 * ("request forwarding"): a request at a place in a script is asked at the same place in
 * the generated file, and the positions in the answer are mapped back to the XML.
 *
 * Before asking, the generated file is brought up to date with the XML, so what you just
 * typed (the "." before a completion) is there. That update only changes the file's text;
 * the regular sync saves it shortly after (see tracking/sync.js).
 */

const vscode = require('vscode');
const { setting } = require('../settings');
const { findOpenDocument, sameUri, fullRange } = require('../vscodeUtil');
const { buildGeneratedJs } = require('../core/generatedJs');
const { generatedOffsetFor, xmlOffsetFor } = require('../core/positions');
const { ensureTracked } = require('../tracking/tracker');
const { isXmlJsDocument } = require('../detection/xmlJsDocuments');

/**
 * Where to ask: the generated document and the position in it, plus the mapping back.
 * @typedef {object} Target
 * @property {vscode.TextDocument} xmlDoc
 * @property {vscode.TextDocument} jsDoc
 * @property {vscode.Uri} jsUri
 * @property {vscode.Position} jsPosition
 * @property {import('../core/generatedJs').GeneratedJs} generated
 */

async function openGenerated(t) {
    const loaded = findOpenDocument(t.generatedUri);
    if (loaded) return loaded;
    try {
        return await vscode.workspace.openTextDocument(t.generatedUri);
    } catch {
        return undefined;
    }
}

/**
 * Makes the generated document hold exactly `text` (what the XML produces now). Not when
 * it has changes of its own that the XML doesn't have yet (edits made in the generated JS
 * itself): those go to the XML first, and IntelliSense waits for them.
 */
async function bringUpToDate(t, jsDoc, xml, text) {
    if (jsDoc.getText() === text) return true;
    if (xml === t.xmlAtLastSync) return false;
    t.lastWrittenJs = text; // our own change: not to be synced back
    const edit = new vscode.WorkspaceEdit();
    edit.replace(jsDoc.uri, fullRange(jsDoc), text);
    await vscode.workspace.applyEdit(edit);
    return jsDoc.getText() === text;
}

/**
 * @param {vscode.TextDocument} xmlDoc
 * @param {vscode.Position} position
 * @returns {Promise<Target | null>} null outside the scripts, or when IntelliSense is off
 */
async function forwardTarget(xmlDoc, position) {
    if (!setting('intellisense') || !isXmlJsDocument(xmlDoc)) return null;
    const xml = xmlDoc.getText();
    const generated = buildGeneratedJs(xml, setting('tags'));
    if (!generated) return null;
    const jsOffset = generatedOffsetFor(generated, xmlDoc.offsetAt(position));
    if (jsOffset < 0) return null;
    const t = await ensureTracked(xmlDoc);
    const jsDoc = t && (await openGenerated(t));
    if (!jsDoc || !(await bringUpToDate(t, jsDoc, xml, generated.text))) return null;
    if (xmlDoc.getText() !== xml) return null; // you typed on meanwhile; VS Code asks again
    return { xmlDoc, jsDoc, jsUri: jsDoc.uri, jsPosition: jsDoc.positionAt(jsOffset), generated };
}

function isGenerated(target, uri) {
    return sameUri(uri, target.jsUri);
}

/** A range in the generated JS as a range in the XML, or null if it is not in a script. */
function toXmlRange(target, range) {
    const start = xmlOffsetFor(target.generated, target.jsDoc.offsetAt(range.start));
    const end = xmlOffsetFor(target.generated, target.jsDoc.offsetAt(range.end));
    if (start < 0 || end < 0) return null;
    return new vscode.Range(target.xmlDoc.positionAt(start), target.xmlDoc.positionAt(Math.max(start, end)));
}

/** A Location or LocationLink: the generated JS becomes the XML; other files stay. Null if unmappable. */
function toXmlLocation(target, loc) {
    if (loc.targetUri) {
        const link = { ...loc };
        if (loc.originSelectionRange)
            link.originSelectionRange = toXmlRange(target, loc.originSelectionRange) || undefined;
        if (isGenerated(target, loc.targetUri)) {
            const range = toXmlRange(target, loc.targetRange);
            if (!range) return null;
            link.targetUri = target.xmlDoc.uri;
            link.targetRange = range;
            link.targetSelectionRange = loc.targetSelectionRange
                ? toXmlRange(target, loc.targetSelectionRange) || range
                : undefined;
        }
        return link;
    }
    if (!isGenerated(target, loc.uri)) return loc;
    const range = toXmlRange(target, loc.range);
    return range ? new vscode.Location(target.xmlDoc.uri, range) : null;
}

module.exports = { forwardTarget, isGenerated, toXmlRange, toXmlLocation };
