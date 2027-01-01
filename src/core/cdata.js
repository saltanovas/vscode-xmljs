'use strict';

/**
 * Finding JavaScript in XML CDATA blocks:
 *
 *   <script><![CDATA[
 *       ...js...
 *   ]]></script>
 *
 * Pure: no VS Code dependency.
 */

const CDATA_OPEN = '<![CDATA[';
const DEFAULT_CDATA_TAGS = ['script', 'code'];

function escapeRegExp(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The configured tags, or the defaults when none are configured. */
function cdataTags(tags) {
    return tags && tags.length ? tags : DEFAULT_CDATA_TAGS;
}

/**
 * Finds `<tag ...><![CDATA[ JS ]]></tag>` blocks. Only a CDATA that is the direct, sole
 * content of one of the tags counts, so a wrapper like `<script name="..."><label>…` is
 * not mistaken for code.
 * @returns {{start:number, end:number, tag:string}[]} offsets of the text inside each CDATA
 */
function findCdataBlocks(xml, tags = DEFAULT_CDATA_TAGS) {
    const names = cdataTags(tags).map(escapeRegExp).join('|');
    const re = new RegExp(`<(${names})\\b[^>]*>\\s*<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>\\s*</\\1\\s*>`, 'g');
    const blocks = [];
    let m;
    while ((m = re.exec(xml)) !== null) {
        const start = m.index + m[0].indexOf(CDATA_OPEN) + CDATA_OPEN.length;
        if (m[2].length > 0) blocks.push({ start, end: start + m[2].length, tag: m[1] });
    }
    return blocks;
}

/**
 * The code of a block: its CDATA content without the XML layout around it, i.e. without
 * the line break after <![CDATA[ (and whitespace before it on that line) and without the
 * line break before ]]> (and the indentation of the ]]> line).
 */
function codeRange(xml, block) {
    let start = block.start;
    let end = block.end;
    const lead = /^[ \t]*(\r\n|\n|\r)/.exec(xml.slice(start, end));
    if (lead) start += lead[0].length;
    const trail = /(\r\n|\n|\r)[ \t]*$/.exec(xml.slice(start, end));
    if (trail) end = start + trail.index;
    return { start, end: Math.max(start, end) };
}

/** Longest common leading whitespace of the non-blank lines. */
function commonIndent(lines) {
    let base = null;
    for (const line of lines) {
        if (!/\S/.test(line)) continue;
        const ws = /^[ \t]*/.exec(line)[0];
        if (base === null) {
            base = ws;
            continue;
        }
        let k = 0;
        while (k < base.length && k < ws.length && base[k] === ws[k]) k++;
        base = base.slice(0, k);
    }
    return base || '';
}

/** The line break style of a text: CRLF if it has any, else LF. */
function lineBreakOf(text) {
    return /\r\n/.test(text) ? '\r\n' : '\n';
}

module.exports = { DEFAULT_CDATA_TAGS, escapeRegExp, cdataTags, findCdataBlocks, codeRange, commonIndent, lineBreakOf };
