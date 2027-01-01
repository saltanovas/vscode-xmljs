'use strict';

/**
 * Positions between the XML and its generated JS, for IntelliSense (completion, hover,
 * go to definition, ...). Unlike ranges of issues, these must be exact at the edges: the
 * cursor right after the last character of a block, or at the end of a line, is a valid
 * place to ask for completions. Pure: no VS Code dependency.
 */

/**
 * The generated JS offset for an XML offset inside a CDATA block, or -1 outside the blocks.
 * Indentation the generated JS leaves out maps to the first code on that line; whitespace
 * before or after the code maps to the start or end of the block's code.
 * @param {import('./generatedJs').GeneratedJs} generated
 * @param {number} xmlOffset
 */
function generatedOffsetFor(generated, xmlOffset) {
    const block = generated.blocks.findIndex((b) => xmlOffset >= b.start && xmlOffset <= b.end);
    if (block < 0) return -1;
    const { xmlOffset: offsets, xmlLength: lengths, blockOf } = generated;
    let last = -1;
    for (let i = 0; i < offsets.length; i++) {
        if (blockOf[i] !== block) continue;
        if (offsets[i] + lengths[i] > xmlOffset) return i; // the char at the offset, or the next one
        last = i;
    }
    // After the block's last char (or a block without code).
    if (last >= 0) return last + 1;
    return -1;
}

/**
 * The XML offset for a generated JS offset, or -1 for one that is not in a block's code
 * (the blank lines between blocks). An offset right after a block's last char maps to
 * right after that char in the XML.
 * @param {import('./generatedJs').GeneratedJs} generated
 * @param {number} offset
 */
function xmlOffsetFor(generated, offset) {
    const { xmlOffset: offsets, xmlLength: lengths, blockOf } = generated;
    if (offset < offsets.length && offsets[offset] >= 0) return offsets[offset];
    const prev = offset - 1;
    if (prev >= 0 && prev < offsets.length && offsets[prev] >= 0 && blockOf[prev] >= 0)
        return offsets[prev] + lengths[prev];
    return -1;
}

module.exports = { generatedOffsetFor, xmlOffsetFor };
