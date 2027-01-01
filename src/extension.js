'use strict';

/**
 * XMLJS Language Support: JavaScript embedded in XML (CDATA).
 *
 * For every XML file open in a tab, the JavaScript in its CDATA blocks is written to a
 * generated .js file that SonarQube for IDE analyzes; its issues are shown on the XML,
 * and changes made to the generated JS are carried back. This file only wires the parts
 * together; see the modules for each job:
 *
 *   detection/     which files are XMLJS (.xmljs, or XML with JavaScript in CDATA)
 *   integrations   optional extensions XMLJS works with (SonarQube for IDE)
 *   core/          pure logic (no VS Code): CDATA, generated JS, mapping, diff, guides
 *   tracking/      which XML files are tracked, their generated files, XML <-> JS sync
 *   diagnostics/   issues from the generated JS shown on the XML
 *   formatting/    Option+Shift+F: XML formatter + JavaScript formatter
 *   editor/        indent guides, the cursor-dependent tab size, JavaScript highlighting
 *   intellisense/  completion, hover, go to definition, ... answered on the generated JS
 *   declarations/  scripts calling each other by name: declarations from every script's header
 *   git/           keeping generated files out of git
 */

const vscode = require('vscode');
const { CONFIG_SECTION, COMMANDS, EXTENSIONS, NAMES } = require('./constants');
const { initLog, log } = require('./log');
const registry = require('./tracking/registry');
const { initGeneratedFiles, cleanStaleGeneratedFiles } = require('./tracking/generatedFiles');
const tracker = require('./tracking/tracker');
const sync = require('./tracking/sync');
const { initDiagnostics, showIssuesOnXml, onDiagnosticsChanged } = require('./diagnostics/diagnosticsBridge');
const { OpenInGeneratedJsAction } = require('./diagnostics/openInGeneratedJsAction');
const { formatXmlAndJs, formatEmbeddedJsOnly } = require('./formatting/formatCommands');
const { initIndentGuides, scheduleGuidesUpdate } = require('./editor/indentGuides');
const { clearLayouts } = require('./editor/xmlLayout');
const { initHighlighting, onHighlightingSettingsChanged } = require('./editor/highlighting');
const { registerIntellisense } = require('./intellisense/providers');
const { initScriptDeclarations, onScriptEdited, onDeclarationSettingsChanged } = require('./declarations/scriptIndex');
const { ensureGitExclude } = require('./git/gitExclude');
const { hasSonarQube } = require('./integrations');
const { showGeneratedJs, showTrackedFiles, showLog, extensionVersion } = require('./commands');
const { isXmlFile, detectionChanged, resetDetections, updateContextKey } = require('./detection/xmlJsDocuments');

function registerCommands() {
    return [
        vscode.commands.registerCommand(COMMANDS.showGeneratedJs, showGeneratedJs),
        vscode.commands.registerCommand(COMMANDS.showTrackedFiles, showTrackedFiles),
        vscode.commands.registerCommand(COMMANDS.showLog, () => showLog()),
        vscode.commands.registerCommand(COMMANDS.formatDocument, formatXmlAndJs),
        vscode.commands.registerCommand(COMMANDS.formatEmbeddedJs, formatEmbeddedJsOnly),
        vscode.languages.registerCodeActionsProvider({ scheme: 'file' }, new OpenInGeneratedJsAction(), {
            providedCodeActionKinds: [vscode.CodeActionKind.QuickFix],
        }),
    ];
}

function onDocumentChanged(event) {
    if (!event.contentChanges.length) return;
    const doc = event.document;
    if (isXmlFile(doc)) {
        scheduleGuidesUpdate();
        onScriptEdited(doc);
        if (detectionChanged(doc)) {
            updateContextKey();
            tracker.reconcileWithTabs();
        }
    }
    const forGenerated = registry.trackedForGenerated(doc.uri);
    if (forGenerated) {
        sync.onGeneratedChanged(forGenerated, doc);
        return;
    }
    const forXml = registry.trackedForXml(doc.uri);
    if (forXml) sync.onXmlChanged(forXml, doc);
}

async function onSettingsChanged(event) {
    const ours = event.affectsConfiguration(CONFIG_SECTION);
    if (ours || event.affectsConfiguration('editor')) {
        clearLayouts();
        scheduleGuidesUpdate(0);
    }
    if (!ours) return;
    onHighlightingSettingsChanged(event);
    onDeclarationSettingsChanged(event);
    resetDetections();
    updateContextKey();
    if (
        event.affectsConfiguration(`${CONFIG_SECTION}.tags`) ||
        event.affectsConfiguration(`${CONFIG_SECTION}.include`)
    ) {
        await tracker.stopTrackingAll('settings changed');
    }
    for (const t of registry.allTracked()) showIssuesOnXml(t);
    await tracker.reconcileWithTabs();
}

function registerEvents() {
    const reconcile = () => tracker.reconcileWithTabs();
    return [
        vscode.window.tabGroups.onDidChangeTabs(reconcile),
        vscode.workspace.onDidOpenTextDocument(reconcile),
        vscode.window.onDidChangeVisibleTextEditors(() => {
            reconcile();
            scheduleGuidesUpdate(0);
        }),
        vscode.window.onDidChangeActiveTextEditor(updateContextKey),
        vscode.window.onDidChangeTextEditorVisibleRanges(() => scheduleGuidesUpdate()),
        vscode.window.onDidChangeTextEditorSelection(() => scheduleGuidesUpdate()),
        vscode.workspace.onDidChangeTextDocument(onDocumentChanged),
        vscode.workspace.onDidCloseTextDocument((doc) => tracker.onDocumentClosed(doc)),
        vscode.languages.onDidChangeDiagnostics(onDiagnosticsChanged),
        vscode.workspace.onDidChangeConfiguration(onSettingsChanged),
    ];
}

function logIntegrations() {
    if (!hasSonarQube()) log(`SonarQube for IDE (${EXTENSIONS.sonarQube}) is not installed: code analysis is off.`);
}

async function activate(context) {
    const output = vscode.window.createOutputChannel(NAMES.outputChannel);
    const diagnostics = vscode.languages.createDiagnosticCollection(NAMES.diagnosticCollection);
    initLog(output);
    initDiagnostics(diagnostics);
    initGeneratedFiles(context.globalStorageUri);
    context.subscriptions.push(
        output,
        diagnostics,
        initIndentGuides(context),
        ...registerCommands(),
        ...registerEvents(),
        ...registerIntellisense(),
        ...initScriptDeclarations(),
    );

    log(`Activated (v${extensionVersion()})`);
    logIntegrations();
    initHighlighting(context);
    cleanStaleGeneratedFiles();
    updateContextKey();
    scheduleGuidesUpdate(0);
    await tracker.reconcileWithTabs();
}

function deactivate() {
    return tracker.shutdown();
}

module.exports = {
    activate,
    deactivate,
    // for tests
    _internal: {
        tracked: registry.tracked,
        retired: registry.retired,
        reconcile: tracker.reconcileWithTabs,
        ensureGitExclude,
    },
};
