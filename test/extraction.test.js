'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { findCdataBlocks, commonIndent } = require('../src/core/cdata');
const { buildGeneratedJs, generatedOffsetOf } = require('../src/core/generatedJs');
/** The generated JS text and block count, or null (no embedded JS). */
const generatedText = (xml, tags) => {
    const g = buildGeneratedJs(xml, tags);
    return g ? { text: g.text, blockCount: g.blocks.length } : null;
};

let passed = 0;
function test(name, fn) {
    try {
        fn();
        passed++;
        console.log('  ok  ' + name);
    } catch (e) {
        console.error('  FAIL ' + name + '\n' + e.stack);
        process.exitCode = 1;
    }
}

const sample = fs.readFileSync(path.join(__dirname, 'fixtures/sample.xml'), 'utf8');
const xmlLines = sample.split(/\r\n|\r|\n/);

test('sample: exactly one JS block (outer <script name=...> wrapper ignored)', () => {
    assert.strictEqual(findCdataBlocks(sample).length, 1);
});

test('sample: generated JS is just the code, ending with one line break', () => {
    const { text } = generatedText(sample);
    const firstCode = xmlLines.findIndex((l) => l.includes('<![CDATA[')) + 1;
    const lastCode = xmlLines.findIndex((l) => l.includes(']]>')) - 1;
    const codeLines = xmlLines.slice(firstCode, lastCode + 1);
    const base = commonIndent(codeLines);
    assert.ok(base.length > 0, 'the sample code is indented in the XML');
    assert.deepStrictEqual(text.split('\n'), [...codeLines.map((l) => (/\S/.test(l) ? l.slice(base.length) : '')), '']);
    assert.ok(!text.startsWith('\n'), 'no XML line break at the start');
    assert.ok(/^\S/.test(text), 'starts at column 0: the XML indentation is not part of the JS');
});

test('sample: every char maps back to the same char in the XML', () => {
    const sh = buildGeneratedJs(sample);
    for (let i = 0; i < sh.text.length; i++) {
        if (sh.xmlOffset[i] < 0) continue;
        if (sh.text[i] === '\n') assert.ok(/[\r\n]/.test(sample[sh.xmlOffset[i]]));
        else assert.strictEqual(sh.text[i], sample[sh.xmlOffset[i]], 'char ' + i);
    }
    assert.strictEqual(sh.xmlOffset[sh.text.length - 1], -1, "final line break is the file's");
});

test('sample: shadow parses as a script body (top-level return allowed)', () => {
    new Function(generatedText(sample).text); // throws SyntaxError on failure
});

test('no CDATA -> null; whitespace-only CDATA -> null', () => {
    assert.strictEqual(generatedText('<a><b>text</b></a>'), null);
    assert.strictEqual(generatedText('<a><script><![CDATA[\n   \n]]></script></a>'), null);
});

test('code on the same line as <![CDATA[ is kept; the line breaks around the code are not', () => {
    assert.strictEqual(generatedText('<x><script><![CDATA[go();\nstop();]]></script></x>').text, 'go();\nstop();\n');
    assert.strictEqual(
        generatedText('<x>\n  <script><![CDATA[\n\n    a();\n\n  ]]></script>\n</x>').text,
        '\na();\n\n',
        'blank lines inside the code are code; indentation is not',
    );
    assert.strictEqual(
        generatedText('<x><script><![CDATA[go();\n    stop();]]></script></x>').text,
        'go();\n    stop();\n',
        'code on the CDATA line: taken as it is',
    );
});

test('CRLF: generated JS uses LF, each LF maps to the CRLF', () => {
    const xml = '<x>\r\n<script><![CDATA[\r\nfoo();\r\nbar();\r\n]]></script>\r\n</x>';
    const sh = buildGeneratedJs(xml);
    assert.strictEqual(sh.text, 'foo();\nbar();\n');
    const nl = sh.text.indexOf('\n');
    assert.strictEqual(xml.slice(sh.xmlOffset[nl], sh.xmlOffset[nl] + sh.xmlLength[nl]), '\r\n');
});

test('multiple blocks and custom tag names: separated by one blank line', () => {
    const xml = '<r><js><![CDATA[a();]]></js><other><![CDATA[not js]]></other>\n<js><![CDATA[\n  b();\n]]></js></r>';
    assert.strictEqual(generatedText(xml, ['js']).text, 'a();\n\nb();\n');
    assert.strictEqual(generatedText(xml, ['js']).blockCount, 2);
});

test('generatedOffsetOf: XML offset -> generated JS offset', () => {
    const xml = '<x>\n  <script><![CDATA[\n    a();\n    b();\n  ]]></script>\n</x>';
    const sh = buildGeneratedJs(xml);
    assert.strictEqual(sh.text.slice(generatedOffsetOf(sh, xml.indexOf('b()'))), 'b();\n');
    assert.strictEqual(generatedOffsetOf(sh, 0), 0, 'before the code -> start');
});

console.log(`extraction: ${passed} passed`);
