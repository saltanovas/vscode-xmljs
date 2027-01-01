'use strict';
// Positions between the XML and the generated JS (src/core/positions.js), used by IntelliSense.
const assert = require('assert');
const { buildGeneratedJs } = require('../src/core/generatedJs');
const { generatedOffsetFor, xmlOffsetFor } = require('../src/core/positions');

let passed = 0;
function test(name, fn) {
    try {
        fn();
        passed++;
        console.log('  ok  ' + name);
    } catch (e) {
        console.log('  FAIL ' + name);
        console.error(e);
        process.exitCode = 1;
    }
}
const at = (text, marker, after = 0) => text.indexOf(marker) + after;

const xml =
    '<s>\n  <script><![CDATA[\n    var order = {};\n    order.\n  ]]></script>\n  <code><![CDATA[go(1);]]></code>\n</s>\n';
const g = buildGeneratedJs(xml);

test('every code char maps both ways', () => {
    for (let i = 0; i < g.text.length; i++) {
        if (g.xmlOffset[i] < 0) continue;
        assert.strictEqual(generatedOffsetFor(g, g.xmlOffset[i]), i);
        assert.strictEqual(xmlOffsetFor(g, i), g.xmlOffset[i]);
    }
});

test('cursor right after "order." (end of a line) maps to the same place', () => {
    const x = at(xml, 'order.\n', 6);
    const j = generatedOffsetFor(g, x);
    assert.strictEqual(g.text.slice(j - 6, j), 'order.');
    assert.strictEqual(xmlOffsetFor(g, j), x);
});

test('cursor at the end of a one-line block, before ]]>', () => {
    const x = at(xml, 'go(1);', 6);
    const j = generatedOffsetFor(g, x);
    assert.strictEqual(g.text.slice(j - 6, j), 'go(1);');
    assert.strictEqual(xmlOffsetFor(g, j), x, 'and back');
});

test('indentation maps to the first code on its line; outside the blocks: -1', () => {
    const x = at(xml, '    order.', 1);
    assert.strictEqual(g.text.slice(generatedOffsetFor(g, x)).slice(0, 6), 'order.');
    assert.strictEqual(generatedOffsetFor(g, at(xml, '<s>')), -1, 'markup');
    assert.strictEqual(generatedOffsetFor(g, at(xml, '</script>')), -1, 'closing tag');
    const blankLine = g.text.indexOf('\n\n') + 1;
    assert.strictEqual(xmlOffsetFor(g, blankLine), -1, 'blank line between blocks');
});

test('CRLF: line ends map to the \\r', () => {
    const crlf = xml.replace(/\n/g, '\r\n');
    const gc = buildGeneratedJs(crlf);
    const x = at(crlf, 'order.\r\n', 6);
    const j = generatedOffsetFor(gc, x);
    assert.strictEqual(gc.text[j], '\n');
    assert.strictEqual(xmlOffsetFor(gc, j), x);
});

console.log(`positions: ${passed} passed`);
