'use strict';

/**
 * Text diff used to align the generated JS before and after it was edited.
 * Pure: no VS Code dependency.
 */

/**
 * Myers O(ND) diff. Returns ops in order: ['=', ai, bi] | ['-', ai] | ['+', ai, bi]
 * ('+' inserts b[bi] before a[ai]). Returns null when more than maxD edits are needed.
 */
function myers(a, b, eq, maxD) {
    const n = a.length;
    const m = b.length;
    const max = n + m;
    const off = max + 1;
    const v = new Int32Array(2 * max + 3);
    const trace = [];
    for (let d = 0; d <= max; d++) {
        if (d > maxD) return null;
        for (let k = -d; k <= d; k += 2) {
            let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
            let y = x - k;
            while (x < n && y < m && eq(a[x], b[y])) {
                x++;
                y++;
            }
            v[off + k] = x;
            if (x >= n && y >= m) {
                trace.push(v.slice(off - d, off + d + 1));
                return backtrack(trace, n, m);
            }
        }
        trace.push(v.slice(off - d, off + d + 1));
    }
    return null;
}

function backtrack(trace, n, m) {
    let x = n;
    let y = m;
    const ops = [];
    for (let d = trace.length - 1; d > 0; d--) {
        const vp = trace[d - 1];
        const get = (k) => vp[k + d - 1];
        const k = x - y;
        const prevK = k === -d || (k !== d && get(k - 1) < get(k + 1)) ? k + 1 : k - 1;
        const prevX = get(prevK);
        const prevY = prevX - prevK;
        while (x > prevX && y > prevY) ops.push(['=', --x, --y]);
        if (x === prevX) ops.push(['+', x, --y]);
        else ops.push(['-', --x]);
    }
    while (x > 0 && y > 0) ops.push(['=', --x, --y]);
    return ops.reverse();
}

function splitLines(text) {
    const lines = [];
    let start = 0;
    for (let i = 0; i < text.length; i++) {
        if (text[i] === '\n') {
            lines.push({ start, text: text.slice(start, i + 1) });
            start = i + 1;
        }
    }
    if (start < text.length) lines.push({ start, text: text.slice(start) });
    return lines;
}

const CHAR_EQ = (x, y) => x === y;
const MAX_CHAR_EDITS = 4000;

function charDiff(a, aOff, b, bOff, out) {
    const ops = myers(a, b, CHAR_EQ, MAX_CHAR_EDITS);
    if (!ops) {
        // Too different to align finely: replace the whole stretch.
        for (let i = 0; i < a.length; i++) out.push(['-', aOff + i]);
        for (let j = 0; j < b.length; j++) out.push(['+', aOff + a.length, bOff + j]);
        return;
    }
    for (const op of ops) {
        if (op[0] === '=') out.push(['=', aOff + op[1], bOff + op[2]]);
        else if (op[0] === '-') out.push(['-', aOff + op[1]]);
        else out.push(['+', aOff + op[1], bOff + op[2]]);
    }
}

/**
 * Character diff of two texts. Lines are first aligned ignoring indentation and trailing
 * whitespace (so a re-indenting formatter still lines up), then diffed char by char.
 */
function diffText(a, b) {
    const al = splitLines(a);
    const bl = splitLines(b);
    const keyOf = (l) => l.text.trim();
    const lineOps = myers(al.map(keyOf), bl.map(keyOf), CHAR_EQ, Infinity);
    const out = [];
    let i = 0;
    let j = 0;
    const flush = (i1, j1) => {
        if (i1 === i && j1 === j) return;
        const aStart = i < al.length ? al[i].start : a.length;
        const aEnd = i1 < al.length ? al[i1].start : a.length;
        const bStart = j < bl.length ? bl[j].start : b.length;
        const bEnd = j1 < bl.length ? bl[j1].start : b.length;
        charDiff(a.slice(aStart, aEnd), aStart, b.slice(bStart, bEnd), bStart, out);
    };
    for (const op of lineOps) {
        if (op[0] !== '=') continue;
        flush(op[1], op[2]); // the unmatched lines before this pair
        charDiff(al[op[1]].text, al[op[1]].start, bl[op[2]].text, bl[op[2]].start, out);
        i = op[1] + 1;
        j = op[2] + 1;
    }
    flush(al.length, bl.length);
    return out;
}

module.exports = { diffText };
