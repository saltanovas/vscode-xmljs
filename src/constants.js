'use strict';

/**
 * Fixed names, ids and timings. Things users can change are settings (see settings.js
 * and package.json); everything else that would otherwise be a literal lives here.
 */

const CONFIG_SECTION = 'xmljs';

const COMMANDS = {
    showGeneratedJs: 'xmljs.showGeneratedJs',
    showLog: 'xmljs.showLog',
    showTrackedFiles: 'xmljs.showTrackedFiles',
    formatEmbeddedJs: 'xmljs.formatEmbeddedJs',
    formatDocument: 'xmljs.formatDocument',
};

/** VS Code's own commands. */
const VSCODE_COMMANDS = {
    reloadWindow: 'workbench.action.reloadWindow',
    // Ask the language support of a document (here: JavaScript, on the generated file).
    completion: 'vscode.executeCompletionItemProvider',
    hover: 'vscode.executeHoverProvider',
    signatureHelp: 'vscode.executeSignatureHelpProvider',
    definition: 'vscode.executeDefinitionProvider',
    typeDefinition: 'vscode.executeTypeDefinitionProvider',
    references: 'vscode.executeReferenceProvider',
    documentHighlights: 'vscode.executeDocumentHighlights',
    prepareRename: 'vscode.prepareRename',
    rename: 'vscode.executeDocumentRenameProvider',
};

/** Other extensions this one works with. */
const EXTENSIONS = {
    self: 'local.xmljs',
    sonarQube: 'SonarSource.sonarlint-vscode',
    prettier: 'esbenp.prettier-vscode',
    git: 'vscode.git',
};

const LANGUAGES = { xml: 'xml', javascript: 'javascript' };

/** Context keys for keybindings and menus (package.json `when` clauses). */
const CONTEXT_KEYS = {
    /** The active editor is an XMLJS document (see detection/). */
    isXmlJs: 'xmljs.isXmlJs',
};

const NAMES = {
    /** Files with this extension are always XMLJS; VS Code opens them as XML. */
    xmlJsFileExtension: '.xmljs',
    outputChannel: 'XMLJS',
    diagnosticCollection: 'xmljs',
    /** Folder for generated files inside a workspace folder. */
    generatedFolder: '.xmljs',
    /** In the generated folder: declarations of all scripts, and the project file that makes JavaScript support read them. */
    declarationsFile: 'scripts.d.ts',
    jsConfigFile: 'jsconfig.json',
    /** Folder for generated files of XML opened without a workspace folder (in the extension's storage). */
    looseStorageFolder: 'loose',
    generatedExtension: '.js',
    /** Storage fallback (temp folder) when VS Code gives the extension no storage folder. */
    tempStorageFolder: 'xmljs',
    /** Comment line written above our entry in .git/info/exclude. */
    gitExcludeMarker: '# XMLJS Language Support: generated files (local only, safe to remove)',
    /** Extension state: whether we already offered to turn off VS Code's indent guides for XML. */
    askedBuiltinGuidesKey: 'xmljs.askedBuiltinGuides',
};

/** Delays and limits. Mutable only so tests can shorten them. */
const TIMINGS = {
    /** After the last keystroke in the XML, regenerate the JS. */
    syncDebounceMs: 700,
    /** After the last change in the generated JS, carry it to the XML. */
    syncBackDebounceMs: 300,
    /** After the last change to a script header, rewrite the script declarations. */
    declarationsDebounceMs: 700,
    /** A tab may vanish briefly (moved, preview replaced); wait before cleaning up. */
    closeGraceMs: 3000,
    /** VS Code unloaded the generated document; reopen it after this delay. */
    reopenDelayMs: 300,
    /** Leftover generated files older than this are removed at startup. */
    staleAfterMs: 10 * 60 * 1000,
    /** Redraw of indent guides after scrolling, typing or moving the cursor. */
    guidesDelayMs: 30,
    gitTimeoutMs: 10000,
};

const GUIDES = {
    /** Lines above and below the visible range that get guides too (smooth scrolling). */
    marginLines: 30,
    color: 'var(--vscode-editorIndentGuide-background1, var(--vscode-editorIndentGuide-background, rgba(128,128,128,0.3)))',
    activeColor:
        'var(--vscode-editorIndentGuide-activeBackground1, var(--vscode-editorIndentGuide-activeBackground, rgba(128,128,128,0.75)))',
};

/** User-facing messages used in more than one place. */
const MESSAGES = {
    notCovered: 'This file is not XMLJS: no JavaScript in CDATA was found, or the "xmljs.include" setting excludes it.',
    noEmbeddedJs: 'No embedded JavaScript (CDATA) found in this file.',
    reloadForHighlighting: 'XMLJS: reload the window to update JavaScript highlighting for the new settings.',
};

module.exports = {
    CONFIG_SECTION,
    COMMANDS,
    VSCODE_COMMANDS,
    EXTENSIONS,
    LANGUAGES,
    CONTEXT_KEYS,
    NAMES,
    TIMINGS,
    GUIDES,
    MESSAGES,
};
