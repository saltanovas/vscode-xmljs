'use strict';

/**
 * Calling Prettier directly, the way the Prettier extension does: Prettier from
 * `prettier.prettierPath`, else the project's node_modules, else the copy bundled with
 * the Prettier extension; options from your Prettier config found from the XML's folder,
 * else from the `prettier.*` settings.
 */

const vscode = require('vscode');
const path = require('path');
const fs = require('fs');
const { EXTENSIONS, LANGUAGES } = require('../constants');
const { defaultFormatter, prettierSettings } = require('../settings');
const { log } = require('../log');

/** Prettier options that can be set as `prettier.*` settings. */
const OPTION_SETTINGS = [
    'printWidth',
    'tabWidth',
    'useTabs',
    'semi',
    'singleQuote',
    'quoteProps',
    'jsxSingleQuote',
    'trailingComma',
    'bracketSpacing',
    'bracketSameLine',
    'arrowParens',
    'endOfLine',
    'objectWrap',
    'experimentalTernaries',
    'experimentalOperatorPosition',
];

/** Whether the JavaScript formatter to use is Prettier (configured, or none set and Prettier installed). */
function usesPrettierFor(uri) {
    const formatter = defaultFormatter(LANGUAGES.javascript, uri);
    const preferred =
        formatter === EXTENSIONS.prettier || (!formatter && !!vscode.extensions.getExtension(EXTENSIONS.prettier));
    return preferred && prettierSettings(uri).get('enable') !== false;
}

/** Folders that may hold Prettier, in the order the Prettier extension looks. */
function prettierCandidates(fromDir) {
    const candidates = [];
    const custom = prettierSettings().get('prettierPath');
    if (custom) {
        const folder = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0];
        candidates.push(path.isAbsolute(custom) ? custom : path.join(folder ? folder.uri.fsPath : fromDir, custom));
    }
    for (let dir = fromDir; ; dir = path.dirname(dir)) {
        candidates.push(path.join(dir, 'node_modules', 'prettier'));
        if (path.dirname(dir) === dir) break;
    }
    const extension = vscode.extensions.getExtension(EXTENSIONS.prettier);
    if (extension) candidates.push(path.join(extension.extensionPath, 'node_modules', 'prettier'));
    return candidates;
}

const loadedModules = new Map();

function loadPrettier(fromDir) {
    for (const dir of prettierCandidates(fromDir)) {
        if (!fs.existsSync(path.join(dir, 'package.json'))) continue;
        if (!loadedModules.has(dir)) {
            try {
                loadedModules.set(dir, require(dir));
            } catch (e) {
                log(`Could not load Prettier from ${dir}: ${e.message}`);
                loadedModules.set(dir, null);
            }
        }
        if (loadedModules.get(dir)) return { prettier: loadedModules.get(dir), dir };
    }
    return null;
}

async function optionsFor(prettier, filepath, uri) {
    const settings = prettierSettings(uri);
    const configPath = settings.get('configPath');
    const fromConfig = await prettier.resolveConfig(filepath, {
        editorconfig: settings.get('useEditorConfig') !== false,
        config: configPath ? path.resolve(path.dirname(filepath), configPath) : undefined,
    });
    if (fromConfig) return fromConfig;
    if (settings.get('requireConfig')) return null;
    const options = {};
    for (const name of OPTION_SETTINGS) {
        const value = settings.get(name);
        if (value !== undefined && value !== null) options[name] = value;
    }
    return options;
}

/**
 * Formats JS code as if it were a .js file next to the XML.
 * @param {{rangeStart:number, rangeEnd:number}} [range] format only this part
 * @returns {Promise<{text:string, via:string} | {text:null, note:string}>}
 * @throws when Prettier is missing or cannot parse the code
 */
async function formatWithPrettier(code, xmlUri, range) {
    const xmlDir = path.dirname(xmlUri.fsPath);
    const loaded = loadPrettier(xmlDir);
    if (!loaded) throw new Error('Prettier is not installed (neither in your project nor in the Prettier extension)');
    const filepath = path.join(xmlDir, path.basename(xmlUri.fsPath).replace(/\.[^.]*$/, '') + '.js');
    const options = await optionsFor(loaded.prettier, filepath, xmlUri);
    if (!options)
        return { text: null, note: 'prettier.requireConfig is on and no Prettier config applies to this XML' };
    const text = await loaded.prettier.format(code, { ...options, ...range, filepath });
    return { text, via: `Prettier ${loaded.prettier.version} (${loaded.dir})` };
}

module.exports = { usesPrettierFor, formatWithPrettier };
