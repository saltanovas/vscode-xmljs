'use strict';

/**
 * The generated JS for an XML file: the code of its CDATA blocks, as a normal JS file.
 * Pure: no VS Code dependency.
 *
 * - Each block contributes its code (see codeRange) without the code's common
 *   indentation: both are XML layout, not JS. A block whose code starts on the
 *   `<![CDATA[` line is taken as it is.
 * - Blocks are separated by one blank line; the file ends with a line break.
 * - Every char knows the XML offset it came from, so issues and edits map back.
 */

const { findCdataBlocks, codeRange, commonIndent } = require('./cdata');

/**
 * @typedef {object} GeneratedJs
 * @property {string} text
 * @property {Int32Array} xmlOffset  per char: XML offset it came from; -1 for separators and the final line break
 * @property {Uint8Array} xmlLength  per char: XML chars it stands for (2 for a CRLF line break)
 * @property {Int16Array} blockOf    per char: block index; -1 for separators
 * @property {{block:number, xmlStart:number, xmlEnd:number, start:number, end:number}[]} lines
 *           per generated line: its block (-1 for separator lines), its XML line [xmlStart, xmlEnd)
 *           and its range [start, end) in `text` (end = its line break)
 * @property {{start:number,end:number,tag:string}[]} blocks   CDATA blocks
 * @property {{start:number,end:number}[]} codes               per block: its code range in the XML
 * @property {string[]} indents                                per block: the indentation left out
 */

/** XML lines of a code range: [{start, end, lineBreak, lineBreakLength}] (lineBreak -1 for the last). */
function xmlLinesOf(xml, range) {
    const lines = [];
    const re = /\r\n|\r|\n/g;
    re.lastIndex = range.start;
    let start = range.start;
    let m;
    while ((m = re.exec(xml)) !== null && m.index < range.end) {
        lines.push({ start, end: m.index, lineBreak: m.index, lineBreakLength: m[0].length });
        start = m.index + m[0].length;
    }
    lines.push({ start, end: range.end, lineBreak: -1, lineBreakLength: 0 });
    return lines;
}

/** @returns {GeneratedJs | null} null when the XML has no embedded JS */
function buildGeneratedJs(xml, tags) {
    const blocks = findCdataBlocks(xml, tags);
    if (!blocks.length) return null;

    const chars = [];
    const xmlOffset = [];
    const xmlLength = [];
    const blockOf = [];
    const lines = [];
    const push = (char, offset, length, block) => {
        chars.push(char);
        xmlOffset.push(offset);
        xmlLength.push(length);
        blockOf.push(block);
    };

    const codes = blocks.map((b) => codeRange(xml, b));
    const indents = [];
    let hasCode = false;
    codes.forEach((range, bi) => {
        const xmlLines = xmlLinesOf(xml, range);
        const startsOnOwnLine = range.start > blocks[bi].start;
        const indent = startsOnOwnLine ? commonIndent(xmlLines.map((l) => xml.slice(l.start, l.end))) : '';
        indents.push(indent);
        if (!/\S/.test(xml.slice(range.start, range.end))) return;

        if (hasCode) {
            push('\n', -1, 1, -1); // ends the previous block's last line
            lines.push({ block: -1, xmlStart: -1, xmlEnd: -1, start: chars.length, end: chars.length });
            push('\n', -1, 1, -1); // the blank separator line
        }
        hasCode = true;

        for (const l of xmlLines) {
            const lineText = xml.slice(l.start, l.end);
            const skip = /\S/.test(lineText) ? indent.length : lineText.length;
            const start = chars.length;
            for (let i = l.start + skip; i < l.end; i++) push(xml[i], i, 1, bi);
            lines.push({ block: bi, xmlStart: l.start, xmlEnd: l.end, start, end: chars.length });
            if (l.lineBreak >= 0) push('\n', l.lineBreak, l.lineBreakLength, bi);
        }
    });
    if (!hasCode) return null;
    push('\n', -1, 1, -1);

    return {
        text: chars.join(''),
        xmlOffset: Int32Array.from(xmlOffset),
        xmlLength: Uint8Array.from(xmlLength),
        blockOf: Int16Array.from(blockOf),
        lines,
        blocks,
        codes,
        indents,
    };
}

/** Offset in the generated JS for an XML offset (the next generated char at or after it). */
function generatedOffsetOf(generated, xmlOffset) {
    const { xmlOffset: offsets, xmlLength: lengths } = generated;
    for (let i = 0; i < offsets.length; i++) if (offsets[i] >= 0 && offsets[i] + lengths[i] > xmlOffset) return i;
    return generated.text.length;
}

module.exports = { buildGeneratedJs, generatedOffsetOf };
