'use strict';

/** Reading settings: this extension's own, and the editor/Prettier settings it follows. */

const vscode = require('vscode');
const { CONFIG_SECTION, LANGUAGES } = require('./constants');
const { DEFAULT_CDATA_TAGS } = require('./core/cdata');

/** Defaults, kept equal to package.json. */
const DEFAULTS = {
    enabled: true,
    include: '**/*.{xml,xmljs}',
    tags: DEFAULT_CDATA_TAGS,
    highlighting: true,
    intellisense: true,
    scriptDeclarations: true,
    looseFiles: true,
    manageGitExclude: true,
    diagnosticSources: ['sonarqube', 'sonarlint'],
    syncBack: true,
    formatCodeOnOwnLines: true,
    formatIndentJs: true,
    guides: true,
    guidesHighlightActive: true,
    guidesXmlInJs: 'outer',
    jsIndentInCdata: true,
    /** Read by the Option+Shift+F keybinding's `when` clause in package.json. */
    formatKey: true,
};

/** @param {keyof typeof DEFAULTS} name */
function setting(name) {
    return vscode.workspace.getConfiguration(CONFIG_SECTION).get(name, DEFAULTS[name]);
}

function updateSetting(name, value) {
    return vscode.workspace.getConfiguration(CONFIG_SECTION).update(name, value, vscode.ConfigurationTarget.Global);
}

function editorSettings(languageId, uri) {
    return vscode.workspace.getConfiguration('editor', { languageId, uri });
}

/**
 * Indent widths from your settings: `editor.indentSize` (or `editor.tabSize`) as it
 * applies to XML and to JavaScript, falling back to the general value, then 4.
 */
function indentWidths(uri) {
    const positive = (v) => (typeof v === 'number' && v > 0 ? v : 0);
    const widthFor = (languageId) => {
        const c = editorSettings(languageId, uri);
        return positive(c.get('indentSize')) || positive(c.get('tabSize')) || 4;
    };
    return { xml: widthFor(LANGUAGES.xml), js: widthFor(LANGUAGES.javascript) };
}

/** The `editor.defaultFormatter` that applies to a language, if any. */
function defaultFormatter(languageId, uri) {
    return editorSettings(languageId, uri).get('defaultFormatter');
}

/** `prettier.*` as they apply to JavaScript, so values set in a `[javascript]` block count too. */
function prettierSettings(uri) {
    return vscode.workspace.getConfiguration('prettier', { uri, languageId: LANGUAGES.javascript });
}

module.exports = { setting, updateSetting, editorSettings, indentWidths, defaultFormatter, prettierSettings };
