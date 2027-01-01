'use strict';

/**
 * Generated JS files on disk: where they go, writing them, opening them for analysis,
 * deleting them, and removing leftovers from earlier sessions.
 *
 * - XML in a workspace folder: `<folder>/.xmljs/<relative dir>/<name>_<version>.js`
 * - XML opened on its own: `<extension storage>/loose/<hash of its folder>/<name>_<version>.js`
 *
 * Each opening of an XML gets a new version tag in the file name, so a file is never
 * recreated at a path VS Code or SonarQube for IDE may still have loaded.
 */

const vscode = require('vscode');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { NAMES, TIMINGS } = require('../constants');
const { log } = require('../log');
const { uriKey, displayPath, parentUri, findOpenDocument, tabKeys, fullRange } = require('../vscodeUtil');

/** @type {vscode.Uri} */
let looseRoot;

/**
 * @param {vscode.Uri | undefined} globalStorageUri the extension's storage folder
 */
function initGeneratedFiles(globalStorageUri) {
    // On desktop VS Code, globalStorageUri has the `vscode-userdata:` scheme. SonarQube for IDE
    // only analyzes `file:` documents, so generated files must be opened through a file: URI.
    const storage = globalStorageUri ? globalStorageUri.fsPath : path.join(os.tmpdir(), NAMES.tempStorageFolder);
    looseRoot = vscode.Uri.file(path.join(storage, NAMES.looseStorageFolder));
}

let versionCounter = 0;
function newVersionTag() {
    versionCounter++;
    return Date.now().toString(36).slice(-4) + versionCounter.toString(36);
}

function baseName(uri) {
    return path.posix.basename(uri.path).replace(/\.[^.]*$/, '');
}

/** Where the generated JS of an XML goes, for one version. */
function generatedUriFor(xmlUri, version) {
    const fileName = `${baseName(xmlUri)}_${version}${NAMES.generatedExtension}`;
    const folder = vscode.workspace.getWorkspaceFolder(xmlUri);
    if (folder) {
        const relativeDir = path.posix.dirname(path.posix.relative(folder.uri.path, xmlUri.path));
        const dirParts = relativeDir === '.' ? [] : relativeDir.split('/');
        return vscode.Uri.joinPath(folder.uri, NAMES.generatedFolder, ...dirParts, fileName);
    }
    // One sub-folder per XML folder, so same-named XML files from different places don't mix.
    const dirHash = crypto.createHash('sha1').update(path.dirname(xmlUri.fsPath)).digest('hex').slice(0, 10);
    return vscode.Uri.joinPath(looseRoot, dirHash, fileName);
}

/** The generated-files folder of a workspace folder (file system path). */
function generatedRootFor(folder) {
    return folder.uri.scheme === 'file' ? path.join(folder.uri.fsPath, NAMES.generatedFolder) : null;
}

// ---------------------------------------------------------------- writing

/** Generated documents this extension is saving right now (their save-setting changes are ours). */
const ownSaves = new Set();

function isOwnSave(uri) {
    return ownSaves.has(uriKey(uri));
}

/**
 * Replaces a loaded document's text and saves it. Always saves: right after an edit VS Code
 * can still report the document as clean, and saving a clean document writes nothing.
 */
async function replaceAndSave(doc, text) {
    const k = uriKey(doc.uri);
    try {
        if (doc.getText() !== text) {
            const edit = new vscode.WorkspaceEdit();
            edit.replace(doc.uri, fullRange(doc), text);
            await vscode.workspace.applyEdit(edit);
        }
        ownSaves.add(k);
        try {
            await doc.save();
        } finally {
            ownSaves.delete(k);
        }
    } catch (e) {
        log(`Could not update ${displayPath(doc.uri)}: ${e.message}`);
    }
}

/**
 * Puts `text` into the generated file. A loaded document is updated through the editor
 * (VS Code would not notice a disk change outside a workspace folder, and saving over it
 * would then conflict); otherwise the file is written and opened for analysis.
 */
async function writeGeneratedJs(t, text) {
    t.lastWrittenJs = text;
    const doc = findOpenDocument(t.generatedUri);
    log(`Updated ${displayPath(t.generatedUri)}`);
    if (doc) {
        await replaceAndSave(doc, text);
        return;
    }
    try {
        await vscode.workspace.fs.createDirectory(parentUri(t.generatedUri));
        await vscode.workspace.fs.writeFile(t.generatedUri, Buffer.from(text, 'utf8'));
    } catch (e) {
        log(`Could not write ${displayPath(t.generatedUri)}: ${e.message}`);
        return;
    }
    await openForAnalysis(t);
}

/** Opens the generated file in the background: this is what makes SonarQube for IDE analyze it. */
async function openForAnalysis(t) {
    if (t.expectedJs === null || findOpenDocument(t.generatedUri)) return;
    try {
        await vscode.workspace.openTextDocument(t.generatedUri);
        log(`Opened ${displayPath(t.generatedUri)} for analysis`);
    } catch (e) {
        log(`Could not open ${displayPath(t.generatedUri)}: ${e.message}`);
    }
}

// ---------------------------------------------------------------- deleting

/** Deletes the generated file and the folders that became empty (up to the workspace folder or our storage). */
async function deleteGeneratedFile(t) {
    try {
        await vscode.workspace.fs.delete(t.generatedUri, { useTrash: false });
    } catch (e) {
        if (!(e instanceof vscode.FileSystemError) || e.code !== 'FileNotFound') {
            log(`Could not delete ${displayPath(t.generatedUri)}: ${e.message}`);
        }
    }
    const folder = vscode.workspace.getWorkspaceFolder(t.xmlUri);
    const stopAt = uriKey(folder ? folder.uri : looseRoot);
    for (
        let dir = parentUri(t.generatedUri);
        uriKey(dir) !== stopAt && uriKey(dir).startsWith(stopAt);
        dir = parentUri(dir)
    ) {
        try {
            if ((await vscode.workspace.fs.readDirectory(dir)).length) break;
            await vscode.workspace.fs.delete(dir, { recursive: false, useTrash: false });
        } catch {
            break;
        }
    }
}

function isDirectory(p) {
    try {
        return fs.statSync(p).isDirectory();
    } catch {
        return false;
    }
}

/**
 * Removes generated files left from earlier sessions. Skips files that are loaded, shown
 * in a tab, or changed recently (they may belong to another VS Code window).
 */
function cleanStaleGeneratedFiles() {
    const inUse = new Set(vscode.workspace.textDocuments.map((d) => uriKey(d.uri)));
    for (const k of tabKeys()) inUse.add(k);
    const now = Date.now();
    const isRecent = (p) => {
        try {
            return now - fs.statSync(p).mtimeMs < TIMINGS.staleAfterMs;
        } catch {
            return true;
        }
    };
    let removed = 0;
    const sweep = (dir) => {
        let entries;
        try {
            entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch {
            return;
        }
        for (const entry of entries) {
            const p = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                sweep(p);
                try {
                    if (!fs.readdirSync(p).length) fs.rmdirSync(p);
                } catch {
                    /* still in use or not ours to remove */
                }
            } else if (
                entry.name.endsWith(NAMES.generatedExtension) &&
                !inUse.has(uriKey(vscode.Uri.file(p))) &&
                !isRecent(p)
            ) {
                try {
                    fs.unlinkSync(p);
                    removed++;
                } catch {
                    /* still in use */
                }
            }
        }
    };
    const roots = (vscode.workspace.workspaceFolders || []).map(generatedRootFor).filter(Boolean);
    roots.push(looseRoot.fsPath);
    for (const root of roots) if (isDirectory(root)) sweep(root);
    if (removed) log(`Removed ${removed} generated file(s) left from a previous session`);
}

module.exports = {
    initGeneratedFiles,
    newVersionTag,
    generatedUriFor,
    generatedRootFor,
    isOwnSave,
    replaceAndSave,
    writeGeneratedJs,
    openForAnalysis,
    deleteGeneratedFile,
    cleanStaleGeneratedFiles,
};
