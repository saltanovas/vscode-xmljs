'use strict';

/**
 * Scripts calling each other by name: an index of every script's header per workspace
 * folder, written as declarations (core/scriptDeclarations.js) to `.xmljs/scripts.d.ts`.
 * A `.xmljs/jsconfig.json` next to it makes VS Code's JavaScript support read those
 * declarations together with the generated files, so IntelliSense in any script knows
 * every other script.
 *
 * The index is built at startup and follows changes: files added, saved or deleted on
 * disk, and edits in open documents (before they are saved). The declarations are
 * rewritten shortly after a change, and only when their text changes.
 */

const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const { CONFIG_SECTION, NAMES, TIMINGS } = require('../constants');
const { setting } = require('../settings');
const { log } = require('../log');
const { uriKey, findOpenDocument } = require('../vscodeUtil');
const { parseScriptHeader, buildDeclarations, buildJsConfig } = require('../core/scriptDeclarations');
const { generatedRootFor } = require('../tracking/generatedFiles');
const { keepFolderOutOfGit } = require('../tracking/tracker');
const { isXmlFile, isIncluded } = require('../detection/xmlJsDocuments');

/**
 * @typedef {object} FolderIndex
 * @property {vscode.WorkspaceFolder} folder
 * @property {Map<string, {header: import('../core/scriptDeclarations').ScriptHeader, file: string}>} scripts  by file key
 * @property {any} timer
 */

/** @type {Map<string, FolderIndex>} workspace folder key -> its index */
const indexes = new Map();
/** @type {vscode.Disposable[]} */
let watchers = [];

function isOn() {
    return setting('enabled') && setting('scriptDeclarations');
}

async function readText(uri) {
    const open = findOpenDocument(uri);
    if (open) return open.getText();
    try {
        return Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8');
    } catch {
        return null;
    }
}

/** Puts a file's header into the index (or takes it out). @returns whether the index changed */
function setEntry(index, uri, text) {
    const key = uriKey(uri);
    const header = text === null ? null : parseScriptHeader(text, setting('tags'));
    const before = JSON.stringify(index.scripts.get(key));
    if (header) index.scripts.set(key, { header, file: vscode.workspace.asRelativePath(uri, false) });
    else index.scripts.delete(key);
    return before !== JSON.stringify(index.scripts.get(key));
}

async function writeIfChanged(file, text) {
    let current = null;
    try {
        current = await fs.promises.readFile(file, 'utf8');
    } catch {
        /* not there yet */
    }
    if (current === text) return false;
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    await fs.promises.writeFile(file, text);
    return true;
}

async function removeIfThere(file) {
    await fs.promises.unlink(file).catch(() => undefined);
}

/** Writes (or, when turned off, removes) the declarations and the project file of a folder. */
async function writeFiles(index) {
    const root = generatedRootFor(index.folder);
    if (!root) return;
    const declarations = path.join(root, NAMES.declarationsFile);
    const jsConfig = path.join(root, NAMES.jsConfigFile);
    if (!isOn()) {
        await removeIfThere(declarations);
        await removeIfThere(jsConfig);
        return;
    }
    await keepFolderOutOfGit(index.folder);
    try {
        const changed = await writeIfChanged(declarations, buildDeclarations([...index.scripts.values()]));
        await writeIfChanged(jsConfig, buildJsConfig());
        if (changed) log(`Script declarations: ${index.scripts.size} script(s) in ${index.folder.name}`);
    } catch (e) {
        log(`Could not write the script declarations in ${root}: ${e.message}`);
    }
}

function scheduleWrite(index) {
    clearTimeout(index.timer);
    index.timer = setTimeout(() => writeFiles(index), TIMINGS.declarationsDebounceMs);
}

function indexFor(uri) {
    const folder = vscode.workspace.getWorkspaceFolder(uri);
    return folder ? indexes.get(uriKey(folder.uri)) : undefined;
}

async function onFileChangedOnDisk(uri, deleted) {
    const index = indexFor(uri);
    if (index && setEntry(index, uri, deleted ? null : await readText(uri))) scheduleWrite(index);
}

/** Reads every script header of a workspace folder, then writes its declarations. */
async function scanFolder(folder) {
    const index = { folder, scripts: new Map(), timer: undefined };
    indexes.set(uriKey(folder.uri), index);
    if (isOn() && folder.uri.scheme === 'file') {
        const exclude = `**/{node_modules,${NAMES.generatedFolder}}/**`;
        const uris = await vscode.workspace.findFiles(new vscode.RelativePattern(folder, setting('include')), exclude);
        for (const uri of uris) setEntry(index, uri, await readText(uri));
        const watcher = vscode.workspace.createFileSystemWatcher(
            new vscode.RelativePattern(folder, setting('include')),
        );
        watchers.push(
            watcher,
            watcher.onDidCreate((uri) => onFileChangedOnDisk(uri, false)),
            watcher.onDidChange((uri) => onFileChangedOnDisk(uri, false)),
            watcher.onDidDelete((uri) => onFileChangedOnDisk(uri, true)),
        );
    }
    await writeFiles(index);
}

/** (Re)builds the index of every workspace folder. */
async function rebuild() {
    for (const w of watchers) w.dispose();
    watchers = [];
    for (const index of indexes.values()) clearTimeout(index.timer);
    indexes.clear();
    for (const folder of vscode.workspace.workspaceFolders || []) {
        await scanFolder(folder).catch((e) => log(`Script declarations failed for ${folder.name}: ${e.stack || e}`));
    }
}

/** An open document changed: its header may have (the declarations follow before you save). */
function onScriptEdited(doc) {
    if (!isOn() || !isXmlFile(doc) || !isIncluded(doc)) return;
    const index = indexFor(doc.uri);
    if (index && setEntry(index, doc.uri, doc.getText())) scheduleWrite(index);
}

/** A document was closed: unsaved header changes may have been dropped, so read the file again. */
function onScriptClosed(doc) {
    if (isOn() && isXmlFile(doc)) onFileChangedOnDisk(doc.uri, false);
}

function onDeclarationSettingsChanged(event) {
    const affects = (name) => event.affectsConfiguration(`${CONFIG_SECTION}.${name}`);
    if (affects('scriptDeclarations') || affects('enabled') || affects('include') || affects('tags')) return rebuild();
    return undefined;
}

const DEFINED_IN = /^\s*\* Defined in (.+)$/;

/**
 * A location in a declarations file (go to definition on another script's name), as the
 * script file it was made from: its root element. Anything else is returned as it is.
 * @param {vscode.Location | vscode.LocationLink} loc
 */
function toScriptFileLocation(loc) {
    const uri = loc.targetUri || loc.uri;
    const range = loc.targetRange || loc.range;
    if (uri.scheme !== 'file' || path.basename(uri.fsPath) !== NAMES.declarationsFile) return loc;
    const generatedRoot = path.dirname(uri.fsPath);
    if (path.basename(generatedRoot) !== NAMES.generatedFolder) return loc;
    let lines;
    try {
        lines = fs.readFileSync(uri.fsPath, 'utf8').split('\n');
    } catch {
        return loc;
    }
    // The declaration's doc comment, just above it, says where the script is defined.
    for (let i = range.start.line; i >= 0 && i > range.start.line - 50; i--) {
        const m = DEFINED_IN.exec(lines[i]);
        if (!m) continue;
        const file = path.join(path.dirname(generatedRoot), m[1].trim());
        let text;
        try {
            text = fs.readFileSync(file, 'utf8');
        } catch {
            return loc;
        }
        // The root element's name attribute (comments blanked out, keeping offsets).
        const blanked = text.replace(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>/g, (m) => m.replace(/[^\r\n]/g, ' '));
        const root = /<[\w.:-]+\s[^>]*?\bname\s*=/.exec(blanked);
        const at = root ? root.index + root[0].lastIndexOf('name') : 0;
        const before = text.slice(0, at).split(/\r\n|\r|\n/);
        const position = new vscode.Position(before.length - 1, before[before.length - 1].length);
        const target = new vscode.Range(position, position);
        return loc.targetUri
            ? { ...loc, targetUri: vscode.Uri.file(file), targetRange: target, targetSelectionRange: target }
            : new vscode.Location(vscode.Uri.file(file), target);
    }
    return loc;
}

/** @returns {vscode.Disposable[]} */
function initScriptDeclarations() {
    rebuild();
    return [
        vscode.workspace.onDidChangeWorkspaceFolders(() => rebuild()),
        vscode.workspace.onDidCloseTextDocument(onScriptClosed),
        { dispose: () => watchers.forEach((w) => w.dispose()) },
    ];
}

module.exports = {
    initScriptDeclarations,
    onScriptEdited,
    onDeclarationSettingsChanged,
    rebuild,
    toScriptFileLocation,
};
