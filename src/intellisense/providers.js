'use strict';

/**
 * IntelliSense in the scripts of XMLJS files: completion, documentation on hover, parameter
 * hints, go to definition and type definition, find references, rename, and highlighting
 * the other uses of the symbol under the cursor. Each asks VS Code's JavaScript support on
 * the generated JS (see forwarding.js) and maps the answer back.
 */

const vscode = require('vscode');
const { VSCODE_COMMANDS: CMD } = require('../constants');
const { forwardTarget, isGenerated, toXmlRange, toXmlLocation } = require('./forwarding');
const { toScriptFileLocation } = require('../declarations/scriptIndex');

const SELECTOR = { language: 'xml', scheme: 'file' };

/** Commands a forwarded suggestion may keep: they don't refer to the generated file. */
const SAFE_COMMANDS = new Set(['editor.action.triggerParameterHints', 'editor.action.triggerSuggest']);

/** Resolving the details of the Nth suggestion asks for N details; beyond this, skip them. */
const MAX_RESOLVE = 200;

const run = (command, ...args) =>
    Promise.resolve(vscode.commands.executeCommand(command, ...args)).catch(() => undefined);

// ---------------------------------------------------------------- completion

/** Where each forwarded suggestion came from, to fetch its documentation when highlighted. */
const origins = new WeakMap();

function labelText(label) {
    return typeof label === 'string' ? label : label.label;
}

function toXmlCompletionRange(target, range) {
    if (!range) return undefined;
    if (range.inserting) {
        const inserting = toXmlRange(target, range.inserting);
        const replacing = toXmlRange(target, range.replacing);
        return inserting && replacing ? { inserting, replacing } : undefined;
    }
    return toXmlRange(target, range) || undefined;
}

function toXmlCompletion(target, item) {
    const copy = new vscode.CompletionItem(item.label, item.kind);
    for (const key of [
        'detail',
        'documentation',
        'sortText',
        'filterText',
        'preselect',
        'insertText',
        'keepWhitespace',
        'commitCharacters',
        'tags',
    ]) {
        if (item[key] !== undefined) copy[key] = item[key];
    }
    if (item.textEdit) {
        copy.insertText = item.textEdit.newText;
        copy.range = toXmlCompletionRange(target, item.textEdit.range);
    } else {
        copy.range = toXmlCompletionRange(target, item.range);
    }
    if (item.command && SAFE_COMMANDS.has(item.command.command)) copy.command = item.command;
    // additionalTextEdits (such as auto-imports) are left out: they edit elsewhere in the generated file.
    return copy;
}

const completionProvider = {
    async provideCompletionItems(doc, position, token, context) {
        const target = await forwardTarget(doc, position);
        if (!target || token.isCancellationRequested) return undefined;
        const trigger = context && context.triggerCharacter;
        const list = await run(CMD.completion, target.jsUri, target.jsPosition, trigger, 0);
        if (!list || !list.items) return undefined;
        const items = list.items.map((item, index) => {
            const copy = toXmlCompletion(target, item);
            origins.set(copy, { jsUri: target.jsUri, jsPosition: target.jsPosition, trigger, index });
            return copy;
        });
        return new vscode.CompletionList(items, !!list.isIncomplete);
    },

    async resolveCompletionItem(item) {
        const origin = origins.get(item);
        if (!origin || origin.index >= MAX_RESOLVE || (item.documentation && item.detail)) return item;
        const list = await run(CMD.completion, origin.jsUri, origin.jsPosition, origin.trigger, origin.index + 1);
        const resolved = list && list.items && list.items[origin.index];
        if (resolved && labelText(resolved.label) === labelText(item.label)) {
            if (resolved.documentation !== undefined) item.documentation = resolved.documentation;
            if (resolved.detail !== undefined) item.detail = resolved.detail;
        }
        return item;
    },
};

// ---------------------------------------------------------------- hover, signature help

const hoverProvider = {
    async provideHover(doc, position) {
        const target = await forwardTarget(doc, position);
        if (!target) return undefined;
        const hovers = (await run(CMD.hover, target.jsUri, target.jsPosition)) || [];
        const contents = hovers.flatMap((h) => h.contents || []);
        if (!contents.length) return undefined;
        const withRange = hovers.find((h) => h.range);
        return new vscode.Hover(contents, (withRange && toXmlRange(target, withRange.range)) || undefined);
    },
};

const signatureHelpProvider = {
    async provideSignatureHelp(doc, position, token, context) {
        const target = await forwardTarget(doc, position);
        if (!target) return undefined;
        return (
            (await run(CMD.signatureHelp, target.jsUri, target.jsPosition, context && context.triggerCharacter)) ||
            undefined
        );
    },
};

// ---------------------------------------------------------------- navigation

function locationProvider(command) {
    return async (doc, position) => {
        const target = await forwardTarget(doc, position);
        if (!target) return undefined;
        const found = (await run(command, target.jsUri, target.jsPosition)) || [];
        // Another script's name leads to its declaration: show the script file instead.
        return found
            .map((loc) => toXmlLocation(target, loc))
            .filter(Boolean)
            .map(toScriptFileLocation);
    };
}

const definitionProvider = { provideDefinition: locationProvider(CMD.definition) };
const typeDefinitionProvider = { provideTypeDefinition: locationProvider(CMD.typeDefinition) };
const referenceProvider = { provideReferences: locationProvider(CMD.references) };

const documentHighlightProvider = {
    async provideDocumentHighlights(doc, position) {
        const target = await forwardTarget(doc, position);
        if (!target) return undefined;
        const highlights = (await run(CMD.documentHighlights, target.jsUri, target.jsPosition)) || [];
        return highlights
            .map((h) => {
                const range = toXmlRange(target, h.range);
                return range ? new vscode.DocumentHighlight(range, h.kind) : null;
            })
            .filter(Boolean);
    },
};

// ---------------------------------------------------------------- rename

const renameProvider = {
    async prepareRename(doc, position) {
        const target = await forwardTarget(doc, position);
        if (!target) return undefined;
        let prepared;
        try {
            prepared = await vscode.commands.executeCommand(CMD.prepareRename, target.jsUri, target.jsPosition);
        } catch (e) {
            throw new Error(e && e.message ? e.message : 'This symbol cannot be renamed.');
        }
        if (!prepared) return undefined;
        const range = toXmlRange(target, prepared.range || prepared);
        if (!range) throw new Error('This symbol cannot be renamed here.');
        return prepared.placeholder !== undefined ? { range, placeholder: prepared.placeholder } : range;
    },

    async provideRenameEdits(doc, position, newName) {
        const target = await forwardTarget(doc, position);
        if (!target) return undefined;
        const edit = await vscode.commands.executeCommand(CMD.rename, target.jsUri, target.jsPosition, newName);
        if (!edit) return undefined;
        const result = new vscode.WorkspaceEdit();
        for (const [uri, edits] of edit.entries()) {
            for (const e of edits) {
                if (!isGenerated(target, uri)) {
                    result.replace(uri, e.range, e.newText);
                    continue;
                }
                const range = toXmlRange(target, e.range);
                if (!range) throw new Error('Rename would change text outside the scripts.');
                result.replace(target.xmlDoc.uri, range, e.newText);
            }
        }
        return result;
    },
};

/** @returns {vscode.Disposable[]} */
function registerIntellisense() {
    const l = vscode.languages;
    return [
        l.registerCompletionItemProvider(SELECTOR, completionProvider, '.'),
        l.registerHoverProvider(SELECTOR, hoverProvider),
        l.registerSignatureHelpProvider(SELECTOR, signatureHelpProvider, {
            triggerCharacters: ['(', ','],
            retriggerCharacters: [')'],
        }),
        l.registerDefinitionProvider(SELECTOR, definitionProvider),
        l.registerTypeDefinitionProvider(SELECTOR, typeDefinitionProvider),
        l.registerReferenceProvider(SELECTOR, referenceProvider),
        l.registerDocumentHighlightProvider(SELECTOR, documentHighlightProvider),
        l.registerRenameProvider(SELECTOR, renameProvider),
    ];
}

module.exports = { registerIntellisense, MAX_RESOLVE };
