'use strict';

/**
 * Shows the issues reported on a generated JS file (by SonarQube for IDE, or any analyzer
 * listed in `xmljs.diagnosticSources`) on the XML file, at the same code.
 */

const vscode = require('vscode');
const { setting } = require('../settings');
const { log } = require('../log');
const { uriKey, sameUri, displayPath, findOpenDocument } = require('../vscodeUtil');
const { buildGeneratedJs } = require('../core/generatedJs');
const { jsEditsToXml, xmlOffsetOf } = require('../core/jsToXml');
const { offsetAt } = require('../core/textEdits');
const registry = require('../tracking/registry');

/** @type {vscode.DiagnosticCollection} */
let collection;

function initDiagnostics(diagnosticCollection) {
    collection = diagnosticCollection;
}

function isFromWantedSource(diagnostic) {
    const sources = setting('diagnosticSources') || [];
    if (!sources.length) return true;
    const source = (diagnostic.source || '').toLowerCase();
    return sources.some((s) => source.includes(String(s).toLowerCase()));
}

/**
 * All diagnostics for the generated file. Looked up by normalized path, because the
 * analyzer may report the file under a differently spelled URI (drive-letter case, encoding).
 */
function diagnosticsOfGenerated(t) {
    const all = [];
    for (const [uri, diagnostics] of vscode.languages.getDiagnostics()) {
        if (uriKey(uri) === t.generatedKey) all.push(...diagnostics);
    }
    return all;
}

/**
 * Maps ranges in the generated JS to the XML. Uses the generated JS's char map when the
 * file is exactly what the XML produces; otherwise (edited, or the XML changed since)
 * aligns the two first.
 */
function rangeMapperFor(t) {
    const jsDoc = findOpenDocument(t.generatedUri);
    const xmlDoc = findOpenDocument(t.xmlUri);
    if (!jsDoc || !xmlDoc || t.expectedJs === null) return (range) => range;
    const js = jsDoc.getText();
    const xml = xmlDoc.getText();
    const cacheKey = `${jsDoc.version}|${xmlDoc.version}`;
    if (!t.offsetMap || t.offsetMap.key !== cacheKey) {
        const tags = setting('tags');
        const exact = js === t.expectedJs && xml === t.xmlAtLastSync;
        const toXml = exact ? buildGeneratedJs(xml, tags).xmlOffset : jsEditsToXml(xml, tags, js).toXml;
        t.offsetMap = { key: cacheKey, toXml };
    }
    const { toXml } = t.offsetMap;
    return (range) => {
        const start = offsetAt(js, range.start);
        const end = offsetAt(js, range.end);
        const xmlStart = xmlOffsetOf(toXml, js, start);
        if (xmlStart < 0) return range;
        const xmlEnd = end > start ? Math.max(xmlStart, xmlOffsetOf(toXml, js, end - 1) + 1) : xmlStart;
        return new vscode.Range(xmlDoc.positionAt(xmlStart), xmlDoc.positionAt(xmlEnd));
    };
}

function copyToXml(diagnostic, t, toXmlRange) {
    const copy = new vscode.Diagnostic(toXmlRange(diagnostic.range), diagnostic.message, diagnostic.severity);
    copy.source = diagnostic.source;
    copy.code = diagnostic.code;
    if (diagnostic.tags) copy.tags = diagnostic.tags;
    if (diagnostic.relatedInformation) {
        copy.relatedInformation = diagnostic.relatedInformation.map((info) => {
            const location = sameUri(info.location.uri, t.generatedUri)
                ? new vscode.Location(t.xmlUri, toXmlRange(info.location.range))
                : info.location;
            return new vscode.DiagnosticRelatedInformation(location, info.message);
        });
    }
    return copy;
}

/** Shows the generated file's issues on the XML. `reason` (optional) is logged. */
function showIssuesOnXml(t, reason) {
    const all = diagnosticsOfGenerated(t);
    const wanted = all.filter(isFromWantedSource);
    const toXmlRange = rangeMapperFor(t);
    collection.set(
        t.xmlUri,
        wanted.map((d) => copyToXml(d, t, toXmlRange)),
    );
    if (reason) {
        const ignoredSources = [
            ...new Set(all.filter((d) => !isFromWantedSource(d)).map((d) => d.source || '(no source)')),
        ];
        log(
            `${reason}: ${wanted.length} issue(s) on ${displayPath(t.xmlUri)}` +
                (ignoredSources.length
                    ? `; ignored ${all.length - wanted.length} from ${ignoredSources.join(', ')}`
                    : ''),
        );
    }
}

function clearIssuesOnXml(t) {
    collection.delete(t.xmlUri);
}

function issuesOnXml(xmlUri) {
    return collection.get(xmlUri) || [];
}

function onDiagnosticsChanged(event) {
    for (const uri of event.uris) {
        const t = registry.trackedForGenerated(uri);
        if (!t) continue;
        // When VS Code unloads the background document, the analyzer clears its issues.
        // Ignore that: the document is reopened and analyzed again.
        if (!findOpenDocument(t.generatedUri)) continue;
        showIssuesOnXml(t, 'Analysis result');
    }
}

module.exports = {
    initDiagnostics,
    diagnosticsOfGenerated,
    showIssuesOnXml,
    clearIssuesOnXml,
    issuesOnXml,
    onDiagnosticsChanged,
};
