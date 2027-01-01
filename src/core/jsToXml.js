'use strict';

/**
 * Carrying changes made to the generated JS (a formatter, save settings, a quick fix,
 * typing in it) back into the XML's CDATA blocks. Pure: no VS Code dependency.
 *
 * Works line by line: the edited JS is aligned with the JS the XML currently produces.
 * Lines that did not change keep their exact XML text; new or changed lines get their
 * block's indentation back. Nothing outside the code of the blocks ever changes.
 */

const { findCdataBlocks, lineBreakOf } = require('./cdata');
const { buildGeneratedJs } = require('./generatedJs');
const { diffText } = require('./diff');
const { blockEdits } = require('./textEdits');

/** Marks a line of the edited JS that is a separator between blocks (not code). */
const SEPARATOR = -2;

/**
 * @param {string} xml        the XML the generated JS came from
 * @param {string[]} tags     element names holding JS
 * @param {string} editedJs   the generated JS as it is now
 * @returns {{
 *   edits: {start:number,end:number,text:string}[],  // on `xml`, inside CDATA only; [] if nothing changed
 *   newXml: string,
 *   toXml: Int32Array,                               // offset in editedJs -> XML offset (-1 unknown)
 *   error?: string
 * }}
 */
function jsEditsToXml(xml, tags, editedJs) {
    const generated = buildGeneratedJs(xml, tags);
    const toXml = new Int32Array(editedJs.length + 1).fill(-1);
    if (!generated) return { edits: [], newXml: xml, toXml, error: 'no embedded JS' };

    // The final line break is the file's, not code: leave it out on both sides.
    const before = generated.text.slice(0, -1);
    const after = editedJs.replace(/(\r\n|\n|\r)$/, '');
    const afterToBefore = alignTexts(before, after, generated, toXml);
    if (after === before) return { edits: [], newXml: xml, toXml };

    const editedLines = classifyEditedLines(generated, before, after, afterToBefore);
    assignNewLinesToBlocks(editedLines);
    const rebuilt = rebuildBlocks(xml, generated, editedLines);
    if (rebuilt.error) return { edits: [], newXml: xml, toXml, error: rebuilt.error };
    if (rebuilt.xml === xml) return { edits: [], newXml: xml, toXml };

    const error = validate(xml, generated.blocks, rebuilt.xml, tags);
    if (error) return { edits: [], newXml: xml, toXml, error };
    const newBlocks = findCdataBlocks(rebuilt.xml, tags);
    return { edits: blockEdits(xml, generated.blocks, rebuilt.xml, newBlocks), newXml: rebuilt.xml, toXml };
}

/** Diffs the two texts; fills `toXml` and returns, per char of `after`, its char in `before` (-1 new). */
function alignTexts(before, after, generated, toXml) {
    const afterToBefore = new Int32Array(after.length + 1).fill(-1);
    for (const op of diffText(before, after)) {
        if (op[0] !== '=') continue;
        afterToBefore[op[2]] = op[1];
        toXml[op[2]] = generated.xmlOffset[op[1]];
    }
    return afterToBefore;
}

/**
 * Each line of the edited JS: `reuse` = index of the generated line it is unchanged from
 * (SEPARATOR for a separator line, -1 for new or changed), and its block (-1 unknown yet).
 */
function classifyEditedLines(generated, before, after, afterToBefore) {
    const { lines } = generated;
    const lineOfChar = new Int32Array(before.length + 1).fill(-1);
    lines.forEach((l, li) => {
        for (let i = l.start; i <= l.end && i <= before.length; i++) lineOfChar[i] = li; // end = its line break
    });

    const result = [];
    for (let start = 0; start <= after.length;) {
        let end = after.indexOf('\n', start);
        if (end < 0) end = after.length;
        const text = after.slice(start, end).replace(/\r$/, '');
        let block = -1;
        let reuse = -1;
        if (text.length) {
            const first = afterToBefore[start];
            const li = first >= 0 ? lineOfChar[first] : -1;
            const unchanged =
                li >= 0 &&
                lines[li].start === first &&
                before.slice(lines[li].start, lines[li].end) === text &&
                afterToBefore[start + text.length - 1] === first + text.length - 1;
            if (unchanged) reuse = li;
            for (let k = start; k < end && block < 0; k++) {
                const b = afterToBefore[k] >= 0 ? generated.blockOf[afterToBefore[k]] : -1;
                if (b >= 0) block = b;
            }
        } else if (end < after.length && afterToBefore[end] >= 0) {
            // An empty line: unchanged if its line break is the one of an empty generated line.
            const li = lineOfChar[afterToBefore[end]];
            if (li >= 0 && lines[li].start === lines[li].end && lines[li].end === afterToBefore[end]) {
                block = lines[li].block;
                reuse = block < 0 ? SEPARATOR : li;
            }
        }
        result.push({ text, block, reuse });
        start = end + 1;
    }
    return result;
}

/** New lines belong to the block around them; whitespace between blocks is dropped. */
function assignNewLinesToBlocks(editedLines) {
    const neighbourBlock = (from, step) => {
        for (let k = from; k >= 0 && k < editedLines.length; k += step) {
            if (editedLines[k].reuse === SEPARATOR) return -1;
            if (editedLines[k].block >= 0) return editedLines[k].block;
        }
        return -1;
    };
    editedLines.forEach((line, i) => {
        if (line.block >= 0 || line.reuse === SEPARATOR) return;
        const prev = neighbourBlock(i - 1, -1);
        const next = neighbourBlock(i + 1, +1);
        if (/\S/.test(line.text)) line.block = prev >= 0 ? prev : next;
        else if (prev >= 0 && (prev === next || next < 0)) line.block = prev;
        else if (prev < 0 && next >= 0) line.block = next;
    });
}

/** The XML with each changed block's code rebuilt from the edited lines. */
function rebuildBlocks(xml, generated, editedLines) {
    const lineBreak = lineBreakOf(xml);
    let out = xml;
    for (let bi = generated.blocks.length - 1; bi >= 0; bi--) {
        const original = generated.lines.map((l, li) => (l.block === bi ? li : -1)).filter((li) => li >= 0);
        if (!original.length) continue; // a block without code is not in the generated JS
        const mine = editedLines.filter((l) => l.block === bi);
        const unchanged = mine.length === original.length && mine.every((l, k) => l.reuse === original[k]);
        if (unchanged) continue;
        if (!mine.some((l) => /\S/.test(l.text))) return { error: 'the change would empty a JS block' };

        const indent = generated.indents[bi];
        const code = mine
            .map((l) => {
                if (l.reuse >= 0) return xml.slice(generated.lines[l.reuse].xmlStart, generated.lines[l.reuse].xmlEnd);
                return l.text === '' ? '' : indent + l.text;
            })
            .join(lineBreak);
        const range = generated.codes[bi];
        out = out.slice(0, range.start) + code + out.slice(range.end);
    }
    return { xml: out };
}

/** Only the code may change: same blocks, no "]]>", identical markup around them. */
function validate(xml, blocks, newXml, tags) {
    const newBlocks = findCdataBlocks(newXml, tags);
    if (newBlocks.length !== blocks.length) return 'the change would empty or split a JS block';
    if (newBlocks.some((b) => newXml.slice(b.start, b.end).includes(']]>'))) {
        return 'the code would contain "]]>", which ends a CDATA section';
    }
    const markup = (text, bs) => {
        let out = '';
        let at = 0;
        for (const b of bs) {
            out += text.slice(at, b.start) + '\u0000';
            at = b.end;
        }
        return out + text.slice(at);
    };
    if (markup(newXml, newBlocks) !== markup(xml, blocks)) return 'the change would alter the XML around the JS';
    return null;
}

/**
 * XML offset for an offset in the edited JS (for placing issues). Chars without an XML
 * counterpart use the nearest mapped char on the same line, then anywhere.
 */
function xmlOffsetOf(toXml, editedJs, offset) {
    if (offset < editedJs.length && toXml[offset] >= 0) return toXml[offset];
    for (let r = offset; r < editedJs.length && editedJs[r] !== '\n'; r++) if (toXml[r] >= 0) return toXml[r];
    for (let l = offset - 1; l >= 0 && editedJs[l] !== '\n'; l--) if (toXml[l] >= 0) return toXml[l] + 1;
    for (let r = offset; r < editedJs.length; r++) if (toXml[r] >= 0) return toXml[r];
    for (let l = offset - 1; l >= 0; l--) if (toXml[l] >= 0) return toXml[l] + 1;
    return -1;
}

module.exports = { jsEditsToXml, xmlOffsetOf };
