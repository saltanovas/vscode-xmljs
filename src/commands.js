'use strict';

/** Commands: show the generated JS, show the status report, show the log. */

const vscode = require('vscode');
const { EXTENSIONS, MESSAGES } = require('./constants');
const { logPlain, showLog } = require('./log');
const { sameUri, displayPath, findOpenDocument } = require('./vscodeUtil');
const { setting } = require('./settings');
const { buildGeneratedJs, generatedOffsetOf } = require('./core/generatedJs');
const registry = require('./tracking/registry');
const { ensureTracked } = require('./tracking/tracker');
const { diagnosticsOfGenerated, issuesOnXml } = require('./diagnostics/diagnosticsBridge');

/** The range in the generated JS showing the same code as `xmlRange` (if the file matches the XML). */
function generatedRangeFor(t, jsDoc, xmlRange) {
    const xmlDoc = findOpenDocument(t.xmlUri);
    if (!xmlRange || !xmlDoc) return undefined;
    const generated = buildGeneratedJs(xmlDoc.getText(), setting('tags'));
    if (!generated || jsDoc.getText() !== generated.text) return undefined;
    return new vscode.Range(
        jsDoc.positionAt(generatedOffsetOf(generated, xmlDoc.offsetAt(xmlRange.start))),
        jsDoc.positionAt(generatedOffsetOf(generated, xmlDoc.offsetAt(xmlRange.end))),
    );
}

/** Opens the generated JS beside the XML, at the same code (`range` or the XML's selection). */
async function showGeneratedJs(xmlUri, range) {
    const active = vscode.window.activeTextEditor;
    const uri = xmlUri || (active && active.document.uri);
    if (!uri) return;
    const t = await ensureTracked(await vscode.workspace.openTextDocument(uri));
    if (!t) {
        vscode.window.showInformationMessage(MESSAGES.notCovered);
        return;
    }
    if (t.expectedJs === null) {
        vscode.window.showInformationMessage(MESSAGES.noEmbeddedJs);
        return;
    }
    const jsDoc = await vscode.workspace.openTextDocument(t.generatedUri);
    const xmlRange = range || (active && sameUri(active.document.uri, t.xmlUri) ? active.selection : undefined);
    await vscode.window.showTextDocument(jsDoc, {
        viewColumn: vscode.ViewColumn.Beside,
        preserveFocus: false,
        selection: generatedRangeFor(t, jsDoc, xmlRange),
    });
}

function extensionVersion() {
    const self = vscode.extensions.getExtension(EXTENSIONS.self);
    return self ? self.packageJSON.version : '?';
}

/** Lists the tracked files in the log: each one's generated file, git status and issue counts. */
function showTrackedFiles() {
    logPlain('');
    logPlain(`=== Tracked files (${new Date().toLocaleTimeString()}) ===`);
    logPlain(`Extension version: ${extensionVersion()}`);
    const sonar = vscode.extensions.getExtension(EXTENSIONS.sonarQube);
    logPlain(
        `SonarQube for IDE: ${sonar ? `installed${sonar.isActive ? ', active' : ', not active yet'}` : 'NOT installed'}`,
    );
    logPlain(`Old generated files waiting for VS Code to unload them: ${registry.allRetired().length}`);
    const tracked = registry.allTracked();
    if (!tracked.length)
        logPlain(
            sonar
                ? 'No tracked files. Open an XMLJS file in a tab.'
                : 'Analysis is off: SonarQube for IDE is not installed.',
        );
    for (const t of tracked) {
        const jsDoc = findOpenDocument(t.generatedUri);
        const diagnostics = diagnosticsOfGenerated(t);
        const sources = [...new Set(diagnostics.map((d) => d.source || '?'))].join(', ') || 'none';
        logPlain(
            `- ${displayPath(t.xmlUri)}${t.isLoose ? '  (outside a workspace folder: local SonarQube rules)' : ''}`,
        );
        logPlain(
            `    generated: ${displayPath(t.generatedUri)}${t.expectedJs === null ? ' (none: no CDATA JS found)' : ''}`,
        );
        logPlain(
            `    loaded in VS Code: ${!!jsDoc}${jsDoc ? `; matches the XML: ${jsDoc.getText() === t.expectedJs}${jsDoc.isDirty ? ' (unsaved changes)' : ''}` : ''}`,
        );
        logPlain(`    git: ${t.gitStatus || 'not checked'}`);
        logPlain(
            `    diagnostics on the generated file: ${diagnostics.length} (${sources}); shown on the XML: ${issuesOnXml(t.xmlUri).length}`,
        );
    }
    showLog(true);
}

module.exports = { showGeneratedJs, showTrackedFiles, showLog, extensionVersion };
