'use strict';

/**
 * JavaScript highlighting inside CDATA (see core/grammar.js for the grammar itself).
 *
 * VS Code reads the grammar from the extension's syntaxes/ folder once per window. It ships
 * built for the default tags; when `xmljs.tags`, `xmljs.highlighting` or `xmljs.enabled`
 * ask for a different one, the installed copy is rewritten and the window has to be reloaded.
 */

const fs = require('fs');
const path = require('path');
const util = require('util');
const vscode = require('vscode');
const { CONFIG_SECTION, VSCODE_COMMANDS, MESSAGES } = require('../constants');
const { setting } = require('../settings');
const { GRAMMAR, buildGrammar, grammarJson } = require('../core/grammar');
const { cdataTags } = require('../core/cdata');
const { log } = require('../log');

const RELOAD = 'Reload Window';

/** @type {import('vscode').ExtensionContext | undefined} */
let extensionContext;

function wantedGrammar() {
    return buildGrammar(setting('tags'), setting('enabled') && setting('highlighting'));
}

function readGrammar(file) {
    try {
        return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
        return undefined;
    }
}

async function offerReload() {
    const choice = await vscode.window.showInformationMessage(MESSAGES.reloadForHighlighting, RELOAD);
    if (choice === RELOAD) await vscode.commands.executeCommand(VSCODE_COMMANDS.reloadWindow);
}

/**
 * Makes the installed grammar match the settings.
 * @returns {boolean} whether it was rewritten (and a reload offered)
 */
function syncGrammar() {
    const context = extensionContext;
    if (!context || !context.extensionPath) return false;
    const file = path.join(context.extensionPath, GRAMMAR.file);
    const wanted = wantedGrammar();
    if (util.isDeepStrictEqual(readGrammar(file), wanted)) return false;

    // Running from source (F5): don't rewrite the committed file.
    if (vscode.ExtensionMode && context.extensionMode === vscode.ExtensionMode.Development) {
        log(`Highlighting: settings need a different grammar; not rewriting ${GRAMMAR.file} in development.`);
        return false;
    }
    try {
        fs.writeFileSync(file, grammarJson(wanted));
    } catch (e) {
        log(`Highlighting: could not update ${file}: ${e.message}`);
        return false;
    }
    log(
        `Highlighting: grammar updated (${wanted.patterns.length ? `tags: ${cdataTags(setting('tags')).join(', ')}` : 'off'}). Reload the window to apply it.`,
    );
    offerReload();
    return true;
}

function initHighlighting(context) {
    extensionContext = context;
    syncGrammar();
}

function onHighlightingSettingsChanged(event) {
    const affects = (name) => event.affectsConfiguration(`${CONFIG_SECTION}.${name}`);
    if (affects('tags') || affects('highlighting') || affects('enabled')) syncGrammar();
}

module.exports = { initHighlighting, onHighlightingSettingsChanged, syncGrammar };
