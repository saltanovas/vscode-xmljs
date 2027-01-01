'use strict';

/**
 * Layout of embedded JS after formatting: code on lines of its own, indented under its
 * XML tag. Pure: no VS Code dependency.
 */

const { findCdataBlocks, lineBreakOf } = require('./cdata');

/** Indentation of the line that holds `offset`. */
function lineIndentAt(xml, offset) {
    const lineStart = Math.max(xml.lastIndexOf('\n', offset - 1), xml.lastIndexOf('\r', offset - 1)) + 1;
    return /^[ \t]*/.exec(xml.slice(lineStart, offset))[0];
}

/**
 * Puts the code of every block on lines of its own: a line break after `<![CDATA[` and
 * before `]]>`, which goes at the indentation of the `<![CDATA[` line:
 *
 *   <script><![CDATA[return 1;]]></script>   ->   <script><![CDATA[
 *                                                 return 1;
 *                                                 ]]></script>
 *
 * indentCodeUnderTags then indents the code. Blocks with only whitespace are left alone.
 */
function codeOnOwnLines(xml, tags) {
    const lineBreak = lineBreakOf(xml);
    const blocks = findCdataBlocks(xml, tags);
    let out = xml;
    for (let bi = blocks.length - 1; bi >= 0; bi--) {
        const b = blocks[bi];
        let content = xml.slice(b.start, b.end);
        if (!/\S/.test(content)) continue;
        if (!/^[ \t]*(\r\n|\n|\r)/.test(content)) content = lineBreak + content.replace(/^[ \t]+/, '');
        if (!/(\r\n|\n|\r)[ \t]*$/.test(content))
            content = content.replace(/[ \t]+$/, '') + lineBreak + lineIndentAt(xml, b.start);
        out = out.slice(0, b.start) + content + out.slice(b.end);
    }
    return out;
}

/**
 * For each line of JS, whether it starts inside a template literal (`...`), where
 * changing indentation would change the string. A light scanner: strings, comments,
 * template literals with ${} nesting. (Regex literals are not recognised; a backtick
 * inside one is rare.)
 */
function linesStartingInTemplate(code) {
    const result = [false];
    const stack = ['code']; // 'code' | 'tpl' | number (brace depth of a ${ } expression)
    let mode = null; // null | 'line' | 'block' | "'" | '"'
    for (let i = 0; i < code.length; i++) {
        const c = code[i];
        const top = stack[stack.length - 1];
        if (c === '\n') {
            if (mode === 'line') mode = null;
            result.push(top === 'tpl' && mode === null);
            continue;
        }
        if (mode === 'line') continue;
        if (mode === 'block') {
            if (c === '*' && code[i + 1] === '/') {
                mode = null;
                i++;
            }
            continue;
        }
        if (mode === "'" || mode === '"') {
            if (c === '\\') i++;
            else if (c === mode) mode = null;
            continue;
        }
        if (top === 'tpl') {
            if (c === '\\') i++;
            else if (c === '`') stack.pop();
            else if (c === '$' && code[i + 1] === '{') {
                stack.push(0);
                i++;
            }
            continue;
        }
        // code (top level or inside ${ })
        if (c === '/' && code[i + 1] === '/') {
            mode = 'line';
            i++;
        } else if (c === '/' && code[i + 1] === '*') {
            mode = 'block';
            i++;
        } else if (c === "'" || c === '"') mode = c;
        else if (c === '`') stack.push('tpl');
        else if (typeof top === 'number') {
            if (c === '{') stack[stack.length - 1]++;
            else if (c === '}') {
                if (top === 0) stack.pop();
                else stack[stack.length - 1]--;
            }
        }
    }
    return result;
}

/**
 * Indents the JS of every block that starts on its own line one level deeper than the
 * line holding `<![CDATA[`, and puts `]]>` back at that line's indentation. The JS is
 * first shifted left by its common indentation, so the result does not depend on how
 * the formatter indented it. Lines starting inside a template literal are left alone.
 */
function indentCodeUnderTags(xml, tags, unit) {
    const blocks = findCdataBlocks(xml, tags);
    let out = xml;
    for (let bi = blocks.length - 1; bi >= 0; bi--) {
        const b = blocks[bi];
        const content = xml.slice(b.start, b.end);
        if (!/^[ \t]*(\r\n|\n|\r)/.test(content)) continue; // code starts on the CDATA line
        const base = lineIndentAt(xml, b.start);
        const parts = content.split(/(\r\n|\n|\r)/); // [first, eol, line, eol, line, ...]
        const lines = [];
        for (let i = 2; i < parts.length; i += 2) lines.push(parts[i]);
        const last = lines.length - 1; // what precedes ]]> on its own line
        const inTpl = linesStartingInTemplate(lines.join('\n'));
        const movable = (i) => i < last && !inTpl[i] && lines[i].trim() !== '';
        let common = Infinity;
        lines.forEach((l, i) => {
            if (movable(i)) common = Math.min(common, /^[ \t]*/.exec(l)[0].length);
        });
        if (common === Infinity) common = 0;
        const res = lines.map((l, i) => {
            if (i === last) return l.trim() === '' ? base : l;
            if (inTpl[i]) return l;
            if (l.trim() === '') return '';
            return base + unit + l.slice(common);
        });
        let rebuilt = parts[0].replace(/[ \t]+$/, '');
        for (let i = 1, k = 0; i < parts.length; i += 2, k++) rebuilt += parts[i] + res[k];
        out = out.slice(0, b.start) + rebuilt + out.slice(b.end);
    }
    return out;
}

module.exports = { linesStartingInTemplate, codeOnOwnLines, indentCodeUnderTags };
