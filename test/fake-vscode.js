'use strict';
// Minimal fake of the VS Code API, just enough to drive src/extension.js in Node.
const fs = require('fs');
const path = require('path');

class Emitter {
    constructor() {
        this.listeners = [];
        this.event = (fn) => {
            this.listeners.push(fn);
            return { dispose() {} };
        };
    }
    fire(e) {
        for (const l of this.listeners) l(e);
    }
}

class Uri {
    constructor(scheme, p) {
        this.scheme = scheme;
        this.path = p;
    }
    static file(p) {
        return new Uri('file', p.replace(/\\/g, '/'));
    }
    static joinPath(base, ...parts) {
        return new Uri(base.scheme, path.posix.join(base.path, ...parts));
    }
    get fsPath() {
        return this.path;
    }
    with(c) {
        return new Uri(c.scheme || this.scheme, c.path || this.path);
    }
    toString() {
        return `${this.scheme}://${this.path}`;
    }
}

class Position {
    constructor(l, c) {
        this.line = l;
        this.character = c;
    }
}
class Range {
    constructor(a, b, c, d) {
        if (a instanceof Position) {
            this.start = a;
            this.end = b;
        } else {
            this.start = new Position(a, b);
            this.end = new Position(c, d);
        }
    }
    isEqual(o) {
        return (
            this.start.line === o.start.line &&
            this.start.character === o.start.character &&
            this.end.line === o.end.line &&
            this.end.character === o.end.character
        );
    }
}
class Diagnostic {
    constructor(range, message, severity) {
        this.range = range;
        this.message = message;
        this.severity = severity;
    }
}
class DiagnosticRelatedInformation {
    constructor(location, message) {
        this.location = location;
        this.message = message;
    }
}
class Location {
    constructor(uri, range) {
        this.uri = uri;
        this.range = range;
    }
}
class CodeAction {
    constructor(title, kind) {
        this.title = title;
        this.kind = kind;
    }
}
class FileSystemError extends Error {
    constructor(msg, code) {
        super(msg);
        this.code = code;
    }
}
class TabInputText {
    constructor(uri) {
        this.uri = uri;
    }
}
class TabInputTextDiff {
    constructor(o, m) {
        this.original = o;
        this.modified = m;
    }
}
class TextEdit {
    constructor(range, newText) {
        this.range = range;
        this.newText = newText;
    }
    static replace(r, t) {
        return new TextEdit(r, t);
    }
}
class WorkspaceEdit {
    constructor() {
        this.edits = [];
    }
    replace(uri, range, text) {
        this.edits.push({ uri, range, text });
    }
    entries() {
        const byUri = new Map();
        for (const e of this.edits) {
            if (!byUri.has(e.uri.fsPath)) byUri.set(e.uri.fsPath, [e.uri, []]);
            byUri.get(e.uri.fsPath)[1].push({ range: e.range, newText: e.text });
        }
        return [...byUri.values()];
    }
}
class CompletionItem {
    constructor(label, kind) {
        this.label = label;
        this.kind = kind;
    }
}
class CompletionList {
    constructor(items, isIncomplete) {
        this.items = items;
        this.isIncomplete = isIncomplete;
    }
}
class Hover {
    constructor(contents, range) {
        this.contents = Array.isArray(contents) ? contents : [contents];
        this.range = range;
    }
}
class RelativePattern {
    constructor(base, pattern) {
        this.baseUri = base.uri || base;
        this.pattern = pattern;
    }
}
class DocumentHighlight {
    constructor(range, kind) {
        this.range = range;
        this.kind = kind;
    }
}

class TextDocument {
    constructor(uri, text) {
        this.uri = uri;
        this._text = text;
        this.version = 1;
        this.isDirty = false;
        this.diskText = text;
        this.languageId = /\.xml(js)?$/i.test(uri.fsPath)
            ? 'xml'
            : /\.js$/.test(uri.fsPath)
              ? 'javascript'
              : 'plaintext';
    }
    get text() {
        return this._text;
    }
    set text(t) {
        this._text = t;
        this.version++;
    }
    offsetAt(p) {
        const ls = this._text.split('\n');
        let o = 0;
        for (let i = 0; i < p.line && i < ls.length; i++) o += ls[i].length + 1;
        return Math.min(o + p.character, this._text.length);
    }
    getText() {
        return this.text;
    }
    positionAt(o) {
        const before = this.text.slice(0, o).split('\n');
        return new Position(before.length - 1, before[before.length - 1].length);
    }
    async save() {
        // Like VS Code: refuse when the file on disk changed behind the editor's back.
        if (fs.existsSync(this.uri.fsPath) && fs.readFileSync(this.uri.fsPath, 'utf8') !== this.diskText) {
            state.conflicts++;
            throw new Error('The content of the file is newer.');
        }
        // Save participants (trim whitespace, final newlines, format on save, ...).
        if (state.onSave) {
            const t = state.onSave(this.text, this);
            if (t !== this.text) {
                this.text = t;
                ev.change.fire({ document: this, contentChanges: [{}] });
            }
        }
        fs.writeFileSync(this.uri.fsPath, this.text);
        this.diskText = this.text;
        this.isDirty = false;
        state.saves++;
        return true;
    }
}

/** What VS Code's own save settings do (files.trimTrailingWhitespace, trimFinalNewlines, insertFinalNewline). */
function vscodeWhitespaceSave(text) {
    let t = text
        .split('\n')
        .map((l) => l.replace(/[ \t]+$/, ''))
        .join('\n');
    t = t.replace(/\n+$/, '');
    return t ? t + '\n' : t;
}

const state = {
    settings: {},
    folder: null,
    docs: [],
    tabs: [],
    diagnostics: new Map(),
    saves: 0,
    conflicts: 0,
    messages: [],
    onSave: null,
};
const ev = {
    tabs: new Emitter(),
    visible: new Emitter(),
    open: new Emitter(),
    change: new Emitter(),
    close: new Emitter(),
    diags: new Emitter(),
    config: new Emitter(),
    activeEditor: new Emitter(),
    visibleRanges: new Emitter(),
    selection: new Emitter(),
    editorOptions: new Emitter(),
};

function findDoc(uri) {
    return state.docs.find((d) => d.uri.fsPath === uri.fsPath);
}

const collections = [];
const vscode = {
    Uri,
    Position,
    Range,
    Diagnostic,
    DiagnosticRelatedInformation,
    Location,
    CodeAction,
    FileSystemError,
    TabInputText,
    TabInputTextDiff,
    WorkspaceEdit,
    TextEdit,
    CompletionItem,
    CompletionList,
    Hover,
    DocumentHighlight,
    RelativePattern,
    CodeActionKind: { QuickFix: 'quickfix' },
    DecorationRangeBehavior: { ClosedClosed: 1 },
    ConfigurationTarget: { Global: 1, Workspace: 2, WorkspaceFolder: 3 },
    ViewColumn: { Beside: -2 },
    workspace: {
        getConfiguration: (section, scope) => {
            // 'editor' (per language), 'prettier', and this extension's own section.
            const src =
                section === 'editor'
                    ? (state.editorSettings || {})[scope && scope.languageId] || {}
                    : section === 'prettier'
                      ? state.prettierSettings || {}
                      : state.settings;
            return {
                get: (k, def) => (k in src ? src[k] : def),
                update: async (k, v) => {
                    src[k] = v;
                    state.configUpdates = (state.configUpdates || []).concat(`${section}.${k}=${v}`);
                },
            };
        },
        getWorkspaceFolder: (uri) => (uri.fsPath.startsWith(state.folder.uri.fsPath + '/') ? state.folder : undefined),
        asRelativePath: (uri) => path.relative(state.folder.uri.fsPath, uri.fsPath),
        get textDocuments() {
            return state.docs;
        },
        get workspaceFolders() {
            return state.folder ? [state.folder] : [];
        },
        fs: {
            createDirectory: async (u) => fs.mkdirSync(u.fsPath, { recursive: true }),
            writeFile: async (u, buf) => {
                fs.writeFileSync(u.fsPath, buf);
                // Like VS Code: an open, unmodified document is reloaded from disk, but only when
                // the file is watched, i.e. inside a workspace folder.
                const d = findDoc(u);
                const watched = state.folder && u.fsPath.startsWith(state.folder.uri.fsPath + '/');
                if (d && watched && !d.isDirty) {
                    d.text = d.diskText = buf.toString('utf8');
                    ev.change.fire({ document: d, contentChanges: [{}] });
                }
            },
            delete: async (u) => {
                if (!fs.existsSync(u.fsPath)) throw new FileSystemError('missing', 'FileNotFound');
                fs.statSync(u.fsPath).isDirectory() ? fs.rmdirSync(u.fsPath) : fs.unlinkSync(u.fsPath);
            },
            readDirectory: async (u) => fs.readdirSync(u.fsPath).map((n) => [n, 1]),
            readFile: async (u) => fs.readFileSync(u.fsPath),
        },
        openTextDocument: async (uri) => {
            let d = findDoc(uri);
            if (!d) {
                d = new TextDocument(uri, fs.readFileSync(uri.fsPath, 'utf8'));
                state.docs.push(d);
                ev.open.fire(d);
            }
            return d;
        },
        applyEdit: async (edit) => {
            const byDoc = new Map();
            for (const e of edit.edits) {
                const d = findDoc(e.uri);
                if (!byDoc.has(d)) byDoc.set(d, []);
                byDoc.get(d).push(e);
            }
            for (const [d, es] of byDoc) {
                let t = d.text;
                const withOff = es.map((e) => ({
                    s: e.range ? d.offsetAt(e.range.start) : 0,
                    e: e.range ? d.offsetAt(e.range.end) : t.length,
                    text: e.text,
                }));
                withOff.sort((a, b) => b.s - a.s);
                for (const o of withOff) t = t.slice(0, o.s) + o.text + t.slice(o.e);
                d.text = t;
                d.isDirty = d.text !== d.diskText;
                ev.change.fire({ document: d, contentChanges: [{}] });
            }
            return true;
        },
        onDidOpenTextDocument: ev.open.event,
        onDidChangeTextDocument: ev.change.event,
        onDidCloseTextDocument: ev.close.event,
        onDidChangeConfiguration: ev.config.event,
        onDidChangeWorkspaceFolders: new Emitter().event,
        // findFiles: XML files under the pattern's folder (the include setting's default), minus .xmljs/ and node_modules/
        findFiles: async (pattern) => {
            const out = [];
            const walk = (dir) => {
                for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
                    const p = path.join(dir, e.name);
                    if (e.isDirectory()) {
                        if (e.name !== '.xmljs' && e.name !== 'node_modules' && e.name !== '.git') walk(p);
                    } else if (/\.xml(js)?$/i.test(e.name)) out.push(Uri.file(p));
                }
            };
            walk(pattern.baseUri.fsPath);
            return out;
        },
        // File watchers: state.watcher.create / .change / .delete fire like changes on disk.
        createFileSystemWatcher: () => {
            state.watcher = { create: new Emitter(), change: new Emitter(), delete: new Emitter() };
            return {
                onDidCreate: state.watcher.create.event,
                onDidChange: state.watcher.change.event,
                onDidDelete: state.watcher.delete.event,
                dispose() {},
            };
        },
    },
    window: {
        tabGroups: {
            get all() {
                return [{ tabs: state.tabs.map((u) => ({ input: new TabInputText(u) })) }];
            },
            onDidChangeTabs: ev.tabs.event,
            close: async (tab) => {
                state.tabs = state.tabs.filter((u) => u.fsPath !== tab.input.uri.fsPath);
                ev.tabs.fire({});
                return true;
            },
        },
        onDidChangeVisibleTextEditors: ev.visible.event,
        onDidChangeActiveTextEditor: ev.activeEditor.event,
        onDidChangeTextEditorVisibleRanges: ev.visibleRanges.event,
        onDidChangeTextEditorSelection: ev.selection.event,
        onDidChangeTextEditorOptions: ev.editorOptions.event,
        createTextEditorDecorationType: () => ({ dispose() {} }),
        createOutputChannel: () => ({ appendLine: (l) => state.messages.push(l), show() {}, dispose() {} }),
        showInformationMessage: async (m, ...buttons) => {
            state.messages.push('INFO ' + m);
            return buttons.length ? state.answer : undefined;
        },
        showWarningMessage: (m) => state.messages.push('WARN ' + m),
        // showInformationMessage with buttons: state.answer picks one
        activeTextEditor: undefined,
        get visibleTextEditors() {
            if (state.editors) return state.editors;
            return (state.visible || []).map((u) => ({ document: findDoc(u) || { uri: u }, setDecorations() {} }));
        },
        showTextDocument: async (doc, opts = {}) => {
            if (!state.tabs.some((u) => u.fsPath === doc.uri.fsPath)) {
                state.tabs.push(doc.uri);
                ev.tabs.fire({});
            }
            const ed = {
                document: doc,
                viewColumn: opts.viewColumn ?? 1,
                options: { tabSize: 4, insertSpaces: true },
                selection: opts.selection || { isEmpty: true },
            };
            vscode.window.activeTextEditor = ed;
            state.shown = (state.shown || []).concat(doc.uri.fsPath);
            return ed;
        },
    },
    languages: {
        match: (sel, doc) => (/\.xml(js)?$/.test(doc.uri.fsPath) ? 10 : 0),
        createDiagnosticCollection: () => {
            const m = new Map();
            const c = {
                set: (u, d) => m.set(u.fsPath, d),
                delete: (u) => m.delete(u.fsPath),
                get: (u) => m.get(u.fsPath),
                dispose() {},
                _map: m,
            };
            collections.push(c);
            return c;
        },
        getDiagnostics: (uri) =>
            uri ? state.diagnostics.get(uri.fsPath) || [] : [...state.diagnostics].map(([p, d]) => [Uri.file(p), d]),
        onDidChangeDiagnostics: ev.diags.event,
        registerCodeActionsProvider: (sel, provider) => {
            state.codeActions = provider;
            return { dispose() {} };
        },
        registerDocumentFormattingEditProvider: (sel, p) => {
            state.xmlFormatter = p;
            return { dispose() {} };
        },
        registerDocumentRangeFormattingEditProvider: (sel, p) => {
            state.xmlRangeFormatter = p;
            return { dispose() {} };
        },
        // IntelliSense providers: state.providers.completion, .hover, ...
        registerCompletionItemProvider: (sel, p) => {
            (state.providers ||= {}).completion = p;
            return { dispose() {} };
        },
        registerHoverProvider: (sel, p) => {
            (state.providers ||= {}).hover = p;
            return { dispose() {} };
        },
        registerSignatureHelpProvider: (sel, p) => {
            (state.providers ||= {}).signatureHelp = p;
            return { dispose() {} };
        },
        registerDefinitionProvider: (sel, p) => {
            (state.providers ||= {}).definition = p;
            return { dispose() {} };
        },
        registerTypeDefinitionProvider: (sel, p) => {
            (state.providers ||= {}).typeDefinition = p;
            return { dispose() {} };
        },
        registerReferenceProvider: (sel, p) => {
            (state.providers ||= {}).references = p;
            return { dispose() {} };
        },
        registerDocumentHighlightProvider: (sel, p) => {
            (state.providers ||= {}).highlights = p;
            return { dispose() {} };
        },
        registerRenameProvider: (sel, p) => {
            (state.providers ||= {}).rename = p;
            return { dispose() {} };
        },
    },
    commands: {
        registerCommand: (id, fn) => {
            (state.commands ||= {})[id] = fn;
            return { dispose() {} };
        },
        // state.jsFormatter / state.xmlFormatterFn (text) -> formatted text (undefined: no formatter)
        executeCommand: async (id, uri, value) => {
            if (id === 'setContext') {
                (state.context ||= {})[uri] = value;
                return;
            }
            if (id === 'editor.action.formatDocument' || id === 'editor.action.formatSelection') {
                // VS Code's own command: the configured formatter for the active editor's language.
                const d = vscode.window.activeTextEditor && vscode.window.activeTextEditor.document;
                if (!d) return;
                state.formatCalls = (state.formatCalls || []).concat(id + ' ' + path.extname(d.uri.fsPath));
                const isJs = d.uri.fsPath.endsWith('.js');
                const f = isJs ? state.jsFormatter : state.xmlFormatterFn;
                if (!f) return;
                const out = f(d.text);
                if (out === d.text) return;
                const we = new WorkspaceEdit();
                we.replace(d.uri, null, out);
                await vscode.workspace.applyEdit(we);
                return;
            }
            return undefined;
        },
    },
    extensions: {
        onDidChange: new Emitter().event,
        getExtension: (id) =>
            id === 'SonarSource.sonarlint-vscode'
                ? state.noSonarQube
                    ? undefined
                    : {}
                : id === 'vscode.git'
                  ? state.gitExt
                  : id === 'esbenp.prettier-vscode'
                    ? state.prettierExt
                    : undefined,
    },
};

module.exports = { vscode, state, ev, collections, TextDocument, Uri, vscodeWhitespaceSave };
