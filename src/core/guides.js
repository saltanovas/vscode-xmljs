'use strict';

/**
 * Indent guides for XML with embedded JS. Pure: no VS Code dependency.
 *
 * VS Code draws one guide per tabSize columns for the whole file. Here the XML part gets
 * guides every `xmlUnit` columns, while JS inside a CDATA block keeps the enclosing XML
 * guides up to the block's base column and then gets its own guides every JS unit.
 */

const { findCdataBlocks } = require('./cdata');

/** Splits into lines: [{start, end}] (end excludes the line break). */
function lineSpans(text) {
    const spans = [];
    const re = /\r\n|\r|\n/g;
    let start = 0;
    let m;
    while ((m = re.exec(text)) !== null) {
        spans.push({ start, end: m.index });
        start = m.index + m[0].length;
    }
    spans.push({ start, end: text.length });
    return spans;
}

/** Visual indentation width and offset of the first non-whitespace char (-1 if blank). */
function measure(text, span, tabSize) {
    let w = 0;
    for (let i = span.start; i < span.end; i++) {
        const c = text[i];
        if (c === ' ') w++;
        else if (c === '\t') w += tabSize - (w % tabSize);
        else return { width: w, first: i };
    }
    return { width: w, first: -1 };
}

/**
 * @param {string} text   the XML document
 * @param {{xmlUnit:number, tabSize:number, jsUnit:number, tags?:string[], xmlInJs?:'all'|'outer'|'none'}} opts
 *   xmlInJs: which XML guides continue through the JS lines: all of them, all but the
 *   guide of the element holding the CDATA ('outer', default), or none
 * @returns {{cols:number[], block:number, indent:number}[]} per line: guide columns, the JS block
 *   index (-1 for XML) and the line's indentation width (-1 for a blank line)
 */
function computeGuides(text, opts) {
    const { xmlUnit, tabSize, jsUnit, tags } = opts;
    const xmlInJs = opts.xmlInJs || 'outer';
    const spans = lineSpans(text);
    const blocks = findCdataBlocks(text, tags);
    const ms = spans.map((s) => measure(text, s, tabSize || xmlUnit));

    const blockOf = (offset) => {
        for (let b = 0; b < blocks.length; b++) if (offset >= blocks[b].start && offset < blocks[b].end) return b;
        return -1;
    };
    const region = ms.map((m) => (m.first < 0 ? null : blockOf(m.first)));

    // Each block: base column (least indentation of its code) and unit.
    const base = blocks.map(() => Infinity);
    ms.forEach((m, i) => {
        if (region[i] !== null && region[i] >= 0) base[region[i]] = Math.min(base[region[i]], m.width);
    });

    // Indentation of the line holding each block's <![CDATA[ (its element's own guide column).
    const tagIndent = blocks.map((b) => {
        const i = spans.findIndex((sp) => b.start >= sp.start && b.start <= sp.end);
        return i >= 0 ? ms[i].width : 0;
    });
    const xmlLimit = (reg) =>
        xmlInJs === 'none' ? 0 : xmlInJs === 'outer' ? Math.min(base[reg], tagIndent[reg]) : base[reg];

    const colsFor = (reg, indent) => {
        const cols = [];
        if (reg === -1 || reg === null || base[reg] === Infinity) {
            for (let c = 0; c < indent; c += xmlUnit) cols.push(c);
            return cols;
        }
        const b = base[reg];
        for (let c = 0; c < Math.min(indent, xmlLimit(reg)); c += xmlUnit) cols.push(c);
        for (let c = b; c < indent; c += jsUnit) cols.push(c);
        return cols;
    };

    // Blank lines continue the guides of the lines around them.
    const prev = new Array(spans.length).fill(-1);
    const next = new Array(spans.length).fill(-1);
    for (let i = 0, p = -1; i < spans.length; i++) {
        prev[i] = p;
        if (ms[i].first >= 0) p = i;
    }
    for (let i = spans.length - 1, n = -1; i >= 0; i--) {
        next[i] = n;
        if (ms[i].first >= 0) n = i;
    }

    return ms.map((m, i) => {
        if (m.first >= 0) return { cols: colsFor(region[i], m.width), block: region[i], indent: m.width };
        const p = prev[i];
        const n = next[i];
        if (p < 0 || n < 0) return { cols: [], block: -1, indent: -1 };
        const indent = Math.min(ms[p].width, ms[n].width);
        const reg = region[p] === region[n] ? region[p] : -1;
        return { cols: colsFor(reg, indent), block: reg, indent: -1 };
    });
}

/**
 * The guide to highlight for the cursor's line (like VS Code's active indent guide):
 * on a line that opens a block, that block's guide; else the innermost guide of the line.
 * @returns {{col:number, from:number, to:number} | null}
 */
function activeGuide(guides, line) {
    if (line < 0 || line >= guides.length) return null;
    const indentOf = (i) => guides[i].indent;
    let col = -1;
    const own = indentOf(line);
    let n = line + 1;
    while (n < guides.length && indentOf(n) < 0) n++;
    if (own >= 0 && n < guides.length && guides[n].cols.includes(own) && indentOf(n) > own) col = own;
    if (col < 0) {
        const cols = guides[line].cols;
        if (!cols.length) return null;
        col = cols[cols.length - 1];
    }
    const has = (i) => guides[i].cols.includes(col);
    let from = line;
    let to = line;
    if (!has(line)) from = to = line + 1;
    while (from - 1 >= 0 && has(from - 1)) from--;
    while (to + 1 < guides.length && has(to + 1)) to++;
    if (!has(from)) return null;
    return { col, from, to };
}

module.exports = { computeGuides, activeGuide };
