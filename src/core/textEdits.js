'use strict';

/** Offset-based text edits `{start, end, text}`. Pure: no VS Code dependency. */

/** Applies edits to a string (any order; they must not overlap). */
function applyOffsetEdits(text, edits) {
    const sorted = [...edits].sort((a, b) => b.start - a.start || b.end - a.end);
    let out = text;
    for (const e of sorted) out = out.slice(0, e.start) + e.text + out.slice(e.end);
    return out;
}

/** The smallest edit turning `before` into `after`: common prefix and suffix left out. */
function minimalEdit(before, after, offset = 0) {
    if (before === after) return null;
    let pre = 0;
    while (pre < before.length && pre < after.length && before[pre] === after[pre]) pre++;
    let suf = 0;
    while (
        suf < before.length - pre &&
        suf < after.length - pre &&
        before[before.length - 1 - suf] === after[after.length - 1 - suf]
    )
        suf++;
    return { start: offset + pre, end: offset + before.length - suf, text: after.slice(pre, after.length - suf) };
}

/** Edits on `xml` turning the content of each CDATA block into the matching block of `newXml`. */
function blockEdits(xml, blocks, newXml, newBlocks) {
    const edits = [];
    blocks.forEach((b, i) => {
        const edit = minimalEdit(
            xml.slice(b.start, b.end),
            newXml.slice(newBlocks[i].start, newBlocks[i].end),
            b.start,
        );
        if (edit) edits.push(edit);
    });
    return edits;
}

/** Offset of a `{line, character}` position in a text with `\n` line breaks. */
function offsetAt(text, position) {
    let offset = 0;
    for (let line = 0; line < position.line; line++) {
        const nl = text.indexOf('\n', offset);
        if (nl < 0) return text.length;
        offset = nl + 1;
    }
    const lineEnd = text.indexOf('\n', offset);
    return Math.min(offset + position.character, lineEnd < 0 ? text.length : lineEnd);
}

module.exports = { applyOffsetEdits, blockEdits, offsetAt };
