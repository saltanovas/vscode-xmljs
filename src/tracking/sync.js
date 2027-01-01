'use strict';

/**
 * Keeping the XML and its generated JS in step, both ways:
 * - XML -> JS: after you type in the XML, the generated JS is regenerated and saved.
 * - JS -> XML ("sync back"): whatever changes the generated JS (a formatter, save
 *   settings, a quick fix, typing in it, a revert) is carried into the XML's CDATA.
 *
 * Every update from the XML is saved, so the file on disk only ever lacks your own unsaved
 * edits in the generated JS. A revert ("Don't Save", Revert File) therefore only drops
 * those, and carrying it into the XML drops them there too.
 */

const vscode = require('vscode');
const path = require('path');
const { TIMINGS } = require('../constants');
const { setting } = require('../settings');
const { log } = require('../log');
const { displayPath, findOpenDocument, isShownInEditor, applyOffsetEditsToDocument } = require('../vscodeUtil');
const { buildGeneratedJs } = require('../core/generatedJs');
const { jsEditsToXml } = require('../core/jsToXml');
const registry = require('./registry');
const { writeGeneratedJs, replaceAndSave, isOwnSave, openForAnalysis } = require('./generatedFiles');
const { showIssuesOnXml, clearIssuesOnXml } = require('../diagnostics/diagnosticsBridge');

function generatedTextOf(xmlText) {
    const generated = buildGeneratedJs(xmlText, setting('tags'));
    return generated ? generated.text : null;
}

// ---------------------------------------------------------------- XML -> JS

/** Regenerates the JS from the XML text, if it changed. */
async function syncXmlToJs(t, xmlText) {
    if (!registry.isTracked(t)) return;
    t.xmlAtLastSync = xmlText;
    const js = generatedTextOf(xmlText);
    if (js === null) {
        if (t.expectedJs !== null) {
            log(`${displayPath(t.xmlUri)} has no embedded JS any more`);
            await writeGeneratedJs(t, '');
        }
        t.expectedJs = null;
        clearIssuesOnXml(t);
        return;
    }
    if (js === t.expectedJs) {
        await openForAnalysis(t);
        return;
    }
    t.expectedJs = js;
    await writeGeneratedJs(t, js);
}

/** The XML document changed (you typed, or this extension applied a change from the JS). */
function onXmlChanged(t, xmlDoc) {
    const text = xmlDoc.getText();
    if (t.pendingXml !== null && text === t.pendingXml) {
        // Our own change from the generated JS: the generated JS already has it.
        t.pendingXml = null;
        clearTimeout(t.timers.sync);
        t.xmlAtLastSync = text;
        t.expectedJs = generatedTextOf(text);
        showIssuesOnXml(t);
        return;
    }
    clearTimeout(t.timers.sync);
    t.timers.sync = setTimeout(() => syncXmlToJs(t, xmlDoc.getText()), TIMINGS.syncDebounceMs);
}

/** Regenerates right now (no debounce); used before formatting. */
async function syncNow(t, xmlText) {
    clearTimeout(t.timers.sync);
    await syncXmlToJs(t, xmlText);
}

// ---------------------------------------------------------------- JS -> XML

/** The generated JS document changed. */
function onGeneratedChanged(t, jsDoc) {
    const text = jsDoc.getText();
    if (text === t.lastWrittenJs || t.formatting) return; // our own update
    if (isOwnSave(jsDoc.uri)) {
        // Save settings applied while this extension saved the file after an XML edit.
        // Pushing them back would e.g. remove a space you just typed at the end of an XML line.
        t.lastWrittenJs = text;
        return;
    }
    // Anything else is a change to carry into the XML, whether the file is saved or not.
    // (Don't use `isDirty` to tell: right after the first edit VS Code can still report it clean.)
    if (!setting('syncBack')) return;
    clearTimeout(t.timers.syncBack);
    t.timers.syncBack = setTimeout(() => syncJsToXml(t), TIMINGS.syncBackDebounceMs);
}

async function syncJsToXml(t) {
    if (!registry.isTracked(t)) return;
    const jsDoc = findOpenDocument(t.generatedUri);
    const xmlDoc = findOpenDocument(t.xmlUri);
    if (!jsDoc || !xmlDoc) return;
    const js = jsDoc.getText();
    if (js === t.lastWrittenJs) return;
    const xml = xmlDoc.getText();
    if (xml !== t.xmlAtLastSync) {
        log(`Both ${displayPath(t.xmlUri)} and its generated JS changed at once; keeping the XML`);
        return;
    }
    const result = jsEditsToXml(xml, setting('tags'), js);
    t.lastWrittenJs = js;
    if (result.error) {
        reportSyncBackError(t, result.error);
        return;
    }
    t.lastSyncBackError = null;
    if (result.edits.length) {
        t.pendingXml = result.newXml;
        if (await applyOffsetEditsToDocument(xmlDoc, result.edits)) {
            log(`Applied ${result.edits.length} change(s) from the generated JS to ${displayPath(t.xmlUri)}`);
        } else {
            t.pendingXml = null;
            log(`Could not apply the generated JS changes to ${displayPath(t.xmlUri)}`);
        }
    }
    // Nobody is looking at the generated file: keep it saved.
    if (!isShownInEditor(jsDoc.uri)) await replaceAndSave(jsDoc, js);
    showIssuesOnXml(t);
}

function reportSyncBackError(t, error) {
    const message = `Could not apply the change in the generated JS to ${path.basename(t.xmlUri.fsPath)}: ${error}. Edit the XML instead.`;
    log(message);
    if (t.lastSyncBackError !== error) vscode.window.showWarningMessage(`XMLJS: ${message}`);
    t.lastSyncBackError = error;
}

module.exports = { syncXmlToJs, syncNow, onXmlChanged, onGeneratedChanged };
