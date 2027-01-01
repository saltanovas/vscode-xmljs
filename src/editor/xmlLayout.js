'use strict';

/**
 * Per XML document: indent widths and, per line, its guide columns, whether it is
 * inside a CDATA block, and its indentation. Cached per document version and settings.
 */

const { setting, indentWidths } = require('../settings');
const { uriKey } = require('../vscodeUtil');
const { computeGuides } = require('../core/guides');

const cache = new Map();

/**
 * @returns {{xml:number, js:number, lines:{cols:number[], block:number, indent:number}[]}}
 */
function layoutOf(doc) {
    const widths = indentWidths(doc.uri);
    const xmlInJs = setting('guidesXmlInJs');
    const k = uriKey(doc.uri);
    const cached = cache.get(k);
    if (
        cached &&
        cached.version === doc.version &&
        cached.xml === widths.xml &&
        cached.js === widths.js &&
        cached.xmlInJs === xmlInJs
    ) {
        return cached;
    }
    const lines = computeGuides(doc.getText(), {
        xmlUnit: widths.xml,
        tabSize: widths.xml,
        jsUnit: widths.js,
        tags: setting('tags'),
        xmlInJs,
    });
    const layout = { version: doc.version, ...widths, xmlInJs, lines };
    cache.set(k, layout);
    return layout;
}

function isInsideCdata(layout, line) {
    return !!(layout.lines[line] && layout.lines[line].block >= 0);
}

function clearLayouts() {
    cache.clear();
}

module.exports = { layoutOf, isInsideCdata, clearLayouts };
