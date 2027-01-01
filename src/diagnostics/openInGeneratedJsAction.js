'use strict';

/**
 * Quick fix on an issue shown on the XML: open the generated JS at the same code, where
 * the analyzer's own rule details and quick fixes are available (fixes made there are
 * carried back to the XML).
 */

const vscode = require('vscode');
const { COMMANDS } = require('../constants');
const registry = require('../tracking/registry');
const { issuesOnXml } = require('./diagnosticsBridge');

class OpenInGeneratedJsAction {
    provideCodeActions(document, range, context) {
        if (!registry.trackedForXml(document.uri)) return [];
        // Diagnostics arrive here as copies, so recognise ours by message and range.
        const ours = issuesOnXml(document.uri);
        const matching = context.diagnostics.filter((d) =>
            ours.some((o) => o.message === d.message && o.range.isEqual(d.range)),
        );
        if (!matching.length) return [];
        const action = new vscode.CodeAction(
            'SonarQube: open in generated JS (rule details & quick fixes; fixes are applied to this XML)',
            vscode.CodeActionKind.QuickFix,
        );
        action.diagnostics = matching;
        action.command = {
            title: action.title,
            command: COMMANDS.showGeneratedJs,
            arguments: [document.uri, matching[0].range],
        };
        return [action];
    }
}

module.exports = { OpenInGeneratedJsAction };
