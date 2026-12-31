'use strict';

/**
 * Which XML files are tracked: every XMLJS document open in a tab (see detection/) gets a
 * generated JS file, which SonarQube for IDE analyzes and IntelliSense answers from.
 * Commands (Show generated JS, formatting) also create one on demand. When the tab
 * closes, or the file stops being XMLJS, the generated file is retired.
 */

const vscode = require('vscode');
const { TIMINGS } = require('../constants');
const { setting } = require('../settings');
const { log } = require('../log');
const { uriKey, displayPath, findOpenDocument, tabKeys } = require('../vscodeUtil');
const registry = require('./registry');
const {
    newVersionTag,
    generatedUriFor,
    replaceAndSave,
    deleteGeneratedFile,
    openForAnalysis,
} = require('./generatedFiles');
const { syncXmlToJs } = require('./sync');
const { clearIssuesOnXml } = require('../diagnostics/diagnosticsBridge');
const { ensureGitExclude, checkGitIgnoreOf } = require('../git/gitExclude');
const { isXmlJsDocument, detectionOf } = require('../detection/xmlJsDocuments');

function isCandidate(doc) {
    if (!isXmlJsDocument(doc)) return false;
    return !!vscode.workspace.getWorkspaceFolder(doc.uri) || setting('looseFiles');
}

/** Whether a tracked XML should stay tracked: still open in a tab and still XMLJS. */
function shouldStayTracked(t) {
    if (!tabKeys().has(t.key)) return false;
    const doc = findOpenDocument(t.xmlUri);
    return !!doc && isCandidate(doc);
}

let toldAboutLocalRules = false;
/** Workspace folders whose .git/info/exclude was already checked this session. */
const excludedFolders = new Set();

/** Before the first generated file in a workspace folder: keep its generated folder out of git. */
async function keepFolderOutOfGit(folder) {
    if (!folder || excludedFolders.has(uriKey(folder.uri))) return;
    excludedFolders.add(uriKey(folder.uri));
    await ensureGitExclude(folder).catch((e) => log(`git exclude failed: ${e.message}`));
}

function keepOutOfGit(xmlUri) {
    return keepFolderOutOfGit(vscode.workspace.getWorkspaceFolder(xmlUri));
}

/** Starts tracking an XML document: writes and opens its generated JS. */
async function startTracking(doc) {
    if (registry.trackedForXml(doc.uri)) return registry.trackedForXml(doc.uri);
    const isLoose = !vscode.workspace.getWorkspaceFolder(doc.uri);
    await keepOutOfGit(doc.uri);
    const t = registry.createTrackedXml(doc.uri, generatedUriFor(doc.uri, newVersionTag()), isLoose);
    registry.add(t);
    log(`Tracking ${displayPath(t.xmlUri)} (${detectionOf(doc).reason})  ->  ${displayPath(t.generatedUri)}`);
    if (isLoose && !toldAboutLocalRules) {
        toldAboutLocalRules = true;
        log(
            'Note: this XML is not in a workspace folder, so SonarQube for IDE analyzes it with its local rules, ' +
                'not your SonarQube Cloud rules (connected mode binds workspace folders). Open its folder to get the server rules.',
        );
    }
    await syncXmlToJs(t, doc.getText());
    checkGitIgnoreOf(t).catch((e) => log(`git check failed: ${e.message}`));
    return t;
}

async function stopTracking(t, reason) {
    registry.remove(t);
    clearIssuesOnXml(t);
    log(`Stopped tracking ${displayPath(t.xmlUri)} (${reason})`);
    await retire(t);
}

/**
 * Retires a generated file. It is emptied first, so the analyzer clears its issues from
 * the Problems panel, and deleted once VS Code unloads the document (right away if it is
 * not loaded). Its versioned name is never reused, so this can't affect a newer version.
 */
async function retire(t) {
    const doc = findOpenDocument(t.generatedUri);
    if (!doc) {
        await deleteGeneratedFile(t);
        return;
    }
    registry.addRetired(t);
    t.lastWrittenJs = '';
    await replaceAndSave(doc, '');
    log(`Retired ${displayPath(t.generatedUri)}; it is deleted once VS Code unloads it`);
}

/** A document was unloaded by VS Code. */
async function onDocumentClosed(doc) {
    const retired = registry.takeRetired(doc.uri);
    if (retired) {
        await deleteGeneratedFile(retired);
        log(`Deleted ${displayPath(retired.generatedUri)}`);
        return;
    }
    // VS Code unloads background documents after a while; reopen so analysis keeps running.
    const t = registry.trackedForGenerated(doc.uri);
    if (t) setTimeout(() => registry.isTracked(t) && openForAnalysis(t), TIMINGS.reopenDelayMs);
}

// ---------------------------------------------------------------- following the tabs

let queue = Promise.resolve();

/** Runs tracking changes one after another (events can arrive in bursts). */
function enqueue(task) {
    queue = queue.then(task).catch((e) => log(`Error: ${e.stack || e}`));
    return queue;
}

/** Tracks XMLJS documents that are open in a tab, and stops tracking the rest. */
function reconcileWithTabs() {
    return enqueue(async () => {
        const inTabs = tabKeys();
        for (const doc of vscode.workspace.textDocuments) {
            if (!setting('enabled')) break;
            if (inTabs.has(uriKey(doc.uri)) && !registry.trackedForXml(doc.uri) && isCandidate(doc))
                await startTracking(doc);
        }
        for (const t of registry.allTracked()) {
            if (!setting('enabled')) await stopTracking(t, 'disabled');
            else if (!shouldStayTracked(t)) scheduleStop(t);
            else cancelStop(t);
        }
    });
}

/**
 * A tab can vanish briefly (moved, preview replaced and reopened), and detection can
 * flip while typing (e.g. editing a `<script>` tag). Recreating the generated file in
 * that moment confuses SonarQube for IDE, so wait a little first.
 */
function scheduleStop(t) {
    if (t.timers.close) return;
    t.timers.close = setTimeout(() => {
        t.timers.close = undefined;
        enqueue(async () => {
            if (registry.isTracked(t) && !shouldStayTracked(t)) await stopTracking(t, 'tab closed or no longer XMLJS');
        });
    }, TIMINGS.closeGraceMs);
}

function cancelStop(t) {
    clearTimeout(t.timers.close);
    t.timers.close = undefined;
}

function stopTrackingAll(reason) {
    return enqueue(async () => {
        for (const t of registry.allTracked()) await stopTracking(t, reason);
    });
}

/** VS Code is closing: delete every generated file directly. */
async function shutdown() {
    const all = [...registry.allTracked(), ...registry.allRetired()];
    registry.clearAll();
    for (const t of all) await deleteGeneratedFile(t);
}

/** The tracked XML for an XML document, starting to track it if needed (e.g. for a command). */
async function ensureTracked(doc) {
    const existing = registry.trackedForXml(doc.uri);
    if (existing) return existing;
    return isCandidate(doc) ? startTracking(doc) : undefined;
}

module.exports = {
    keepFolderOutOfGit,
    stopTrackingAll,
    reconcileWithTabs,
    onDocumentClosed,
    shutdown,
    ensureTracked,
};
