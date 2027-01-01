'use strict';

/**
 * Indent guides in XMLJS files: every XML indent width for the markup, and for JS inside a
 * CDATA block its own guides at the JS indent width (VS Code's own guides use one width
 * for the whole file).
 *
 * Plain XML files get them only when VS Code's own guides for XML are turned off (which
 * the extension offers), so they don't lose their guides; there they match VS Code's.
 *
 * Each visible line gets one zero-width decoration that paints the line's guides as 1px
 * lines in the theme's indent-guide colours; that also works on blank lines.
 */

const vscode = require('vscode');
const { LANGUAGES, NAMES, TIMINGS, GUIDES } = require('../constants');
const { setting, updateSetting, editorSettings } = require('../settings');
const { log } = require('../log');
const { activeGuide } = require('../core/guides');
const { layoutOf } = require('./xmlLayout');
const { followCursor } = require('./indentWidthSwitch');
const { isXmlFile, isXmlJsDocument } = require('../detection/xmlJsDocuments');

/** @type {vscode.TextEditorDecorationType} */
let decorationType;
/** @type {vscode.ExtensionContext} */
let extensionContext;
let redrawTimer;

function initIndentGuides(context) {
    extensionContext = context;
    decorationType = vscode.window.createTextEditorDecorationType({
        rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed,
    });
    return decorationType;
}

function builtinXmlGuidesOn(doc) {
    return editorSettings(LANGUAGES.xml, doc.uri).get('guides.indentation') !== false;
}

function drawsGuides(editor) {
    const doc = editor.document;
    if (!setting('guides') || !setting('enabled') || !isXmlFile(doc)) return false;
    return isXmlJsDocument(doc) || !builtinXmlGuidesOn(doc);
}

/** CSS for one line: a 1px line per guide column, positioned in `ch` (character widths). */
function guideCss(cols, activeCol) {
    const images = cols.map((c) => {
        const color = c === activeCol ? GUIDES.activeColor : GUIDES.color;
        return `linear-gradient(${color}, ${color})`;
    });
    const positions = cols.map((c) => `${c}ch 0`);
    return (
        'none; position: absolute; left: 0; top: 0; height: 100%; pointer-events: none; ' +
        `width: ${cols[cols.length - 1] + 1}ch; background-image: ${images.join(', ')}; ` +
        `background-size: 1px 100%; background-repeat: no-repeat; background-position: ${positions.join(', ')}`
    );
}

function guideDecorations(editor, layout) {
    const active =
        setting('guidesHighlightActive') && editor.selection
            ? activeGuide(layout.lines, editor.selection.active.line)
            : null;
    const drawn = new Set();
    const decorations = [];
    for (const visible of editor.visibleRanges || []) {
        const from = Math.max(0, visible.start.line - GUIDES.marginLines);
        const to = Math.min(layout.lines.length - 1, visible.end.line + GUIDES.marginLines);
        for (let line = from; line <= to; line++) {
            const { cols } = layout.lines[line];
            if (drawn.has(line) || !cols.length) continue;
            drawn.add(line);
            const activeCol = active && line >= active.from && line <= active.to ? active.col : -1;
            decorations.push({
                range: new vscode.Range(line, 0, line, 0),
                renderOptions: { before: { contentText: '', textDecoration: guideCss(cols, activeCol) } },
            });
        }
    }
    return decorations;
}

function updateEditor(editor) {
    if (!decorationType || !editor) return;
    followCursor(editor);
    if (!drawsGuides(editor)) {
        editor.setDecorations(decorationType, []);
        return;
    }
    editor.setDecorations(decorationType, guideDecorations(editor, layoutOf(editor.document)));
    if (isXmlJsDocument(editor.document)) offerToTurnOffBuiltinGuides();
}

/** Redraws the guides of all visible editors (after scrolling, typing, cursor moves, settings). */
function scheduleGuidesUpdate(delay = TIMINGS.guidesDelayMs) {
    clearTimeout(redrawTimer);
    redrawTimer = setTimeout(() => {
        for (const editor of vscode.window.visibleTextEditors) updateEditor(editor);
    }, delay);
}

let offering = false;

/** Once: offer to turn off VS Code's own indent guides for XML, so the two don't overlap. */
async function offerToTurnOffBuiltinGuides() {
    const state = extensionContext && extensionContext.globalState;
    if (offering || !state || state.get(NAMES.askedBuiltinGuidesKey)) return;
    const xmlEditor = editorSettings(LANGUAGES.xml);
    if (xmlEditor.get('guides.indentation') === false) return;
    offering = true;
    await state.update(NAMES.askedBuiltinGuidesKey, true);
    const turnOff = 'Turn off for XML';
    const keepBuiltin = "Use only VS Code's";
    const pick = await vscode.window.showInformationMessage(
        "XMLJS draws its own indent guides. Turn off VS Code's XML guides so the two don't overlap?",
        turnOff,
        keepBuiltin,
    );
    if (pick === turnOff) {
        await xmlEditor.update('guides.indentation', false, vscode.ConfigurationTarget.Global, true);
        log('Turned off VS Code\'s built-in indent guides for XML ("[xml]": { "editor.guides.indentation": false })');
    } else if (pick === keepBuiltin) {
        await updateSetting('guides', false);
    }
}

module.exports = { initIndentGuides, scheduleGuidesUpdate };
