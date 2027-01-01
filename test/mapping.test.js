'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { findCdataBlocks } = require('../src/core/cdata');
const { buildGeneratedJs } = require('../src/core/generatedJs');
const generatedText = (xml, tags) => {
    const g = buildGeneratedJs(xml, tags);
    return g ? { text: g.text } : null;
};
const { jsEditsToXml, xmlOffsetOf } = require('../src/core/jsToXml');
const { applyOffsetEdits } = require('../src/core/textEdits');
const { diffText } = require('../src/core/diff');
const { codeOnOwnLines, indentCodeUnderTags, linesStartingInTemplate } = require('../src/core/indent');
const { vscodeWhitespaceSave } = require('./fake-vscode');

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
const sample = fs.readFileSync(path.join(__dirname, 'fixtures/sample.xml'), 'utf8');
const apply = (xml, r) => applyOffsetEdits(xml, r.edits);
const code = (t) =>
    t
        .split(/\r\n|\r|\n/)
        .map((l) => l.trim())
        .filter(Boolean);

test('buildGeneratedJs text is exactly generatedText text', () => {
    for (const x of [
        sample,
        sample.replace(/\n/g, '\r\n'),
        '<r><js><![CDATA[a();]]></js> <js><![CDATA[\n  b();\n]]></js></r>',
    ]) {
        assert.strictEqual(buildGeneratedJs(x, ['script', 'js']).text, generatedText(x, ['script', 'js']).text);
    }
});

test('every mapped shadow char is the XML char it came from', () => {
    const sh = buildGeneratedJs(sample);
    for (let i = 0; i < sh.text.length; i++)
        if (sh.xmlOffset[i] >= 0 && sh.text[i] !== '\n') assert.strictEqual(sh.text[i], sample[sh.xmlOffset[i]]);
});

test('unchanged shadow -> no XML edits', () => {
    const r = jsEditsToXml(sample, undefined, generatedText(sample).text);
    assert.deepStrictEqual(r.edits, []);
    assert.ok(!r.error);
});

test('VS Code save settings: trailing XML-only lines dropped -> XML untouched; trailing spaces in JS -> trimmed in the CDATA', () => {
    const xml = '<s>\n  <script><![CDATA[\n    var a = 1;   \n    go();\n  ]]></script>\n</s>\n';
    const saved = vscodeWhitespaceSave(generatedText(xml).text);
    const r = jsEditsToXml(xml, undefined, saved);
    assert.ok(!r.error, r.error);
    assert.strictEqual(apply(xml, r), '<s>\n  <script><![CDATA[\n    var a = 1;\n    go();\n  ]]></script>\n</s>\n');
    const sampleSaved = vscodeWhitespaceSave(generatedText(sample).text);
    const rs = jsEditsToXml(sample, undefined, sampleSaved);
    assert.ok(!rs.error);
    const nx = apply(sample, rs);
    assert.strictEqual(
        nx.replace(/[ \t]+\n/g, '\n'),
        sample.replace(/[ \t]+\n/g, '\n'),
        'only trailing whitespace changed',
    );
});

test('re-indenting formatter (Prettier-like): code lands in the CDATA, markup untouched', () => {
    const xml =
        '<script name="x">\n  <code><![CDATA[\n        if (a) {\n              b( 1,2 );\n        }\n        return  c;\n  ]]></code>\n</script>';
    const formatted = 'if (a) {\n  b(1, 2);\n}\nreturn c;\n';
    const r = jsEditsToXml(xml, undefined, formatted);
    assert.ok(!r.error, r.error);
    const nx = apply(xml, r);
    assert.ok(nx.startsWith('<script name="x">\n  <code><![CDATA[') && nx.endsWith(']]></code>\n</script>'), nx);
    assert.deepStrictEqual(code(generatedText(nx).text), code(formatted));
    assert.strictEqual(findCdataBlocks(nx).length, 1);
});

test('manual edit: new statement and a changed line', () => {
    const xml = '<x><script><![CDATA[\nvar a = 1;\nvar b = 2;\n]]></script></x>';
    const sh = generatedText(xml).text;
    const edited = sh.replace('var b = 2;', 'var b = 3;\nlog(b);');
    const nx = apply(xml, jsEditsToXml(xml, undefined, edited));
    assert.strictEqual(nx, '<x><script><![CDATA[\nvar a = 1;\nvar b = 3;\nlog(b);\n]]></script></x>');
});

test('code on the CDATA line: padding removed by a formatter -> markup kept', () => {
    const xml = '<r><script><![CDATA[go( 1 );\nstop();]]></script></r>';
    const nx = apply(xml, jsEditsToXml(xml, undefined, 'go(1);\nstop();\n'));
    assert.strictEqual(
        nx,
        '<r><script><![CDATA[go(1);\nstop();]]></script></r>',
        "the formatter's final newline is the file's, not the code's",
    );
});

test('formatter dropping leading/trailing blank lines keeps the CDATA line breaks', () => {
    const xml = '<s>\n  <code><![CDATA[\n      a( 1 );\n      b();\n  ]]></code>\n</s>';
    const nx = apply(xml, jsEditsToXml(xml, undefined, 'a(1);\nb();'));
    assert.strictEqual(
        nx,
        '<s>\n  <code><![CDATA[\n      a(1);\n      b();\n  ]]></code>\n</s>',
        'blank lines gone, XML indentation kept',
    );
});

test('two blocks: each change goes to its own block', () => {
    const xml = '<r>\n<js><![CDATA[\n  a( );\n]]></js>\n<other/>\n<js><![CDATA[\n  b( );\n]]></js>\n</r>';
    const nx = apply(
        xml,
        jsEditsToXml(xml, ['js'], generatedText(xml, ['js']).text.replace('a( )', 'a()').replace('b( )', 'b(2)')),
    );
    assert.strictEqual(nx, xml.replace('a( )', 'a()').replace('b( )', 'b(2)'));
});

test('CRLF XML: inserted lines use CRLF', () => {
    const xml = '<x>\r\n<script><![CDATA[\r\nfoo();\r\n]]></script>\r\n</x>';
    const edited = generatedText(xml).text.replace('foo();', 'foo();\nbar();');
    const nx = apply(xml, jsEditsToXml(xml, undefined, edited));
    assert.strictEqual(nx, '<x>\r\n<script><![CDATA[\r\nfoo();\r\nbar();\r\n]]></script>\r\n</x>');
});

test('code containing "]]>" is refused', () => {
    const xml = '<x><script><![CDATA[\nvar a = b;\n]]></script></x>';
    const r = jsEditsToXml(xml, undefined, generatedText(xml).text.replace('b;', 'x[y[0]]>1;'));
    assert.ok(r.error && r.edits.length === 0, JSON.stringify(r.error));
});

test('emptying a block is refused', () => {
    const xml = '<x><script><![CDATA[go();]]></script></x>';
    const r = jsEditsToXml(xml, undefined, '');
    assert.ok(r.error);
});

test('issue positions map through a reformat', () => {
    const xml = '<s>\n  <code><![CDATA[\n        var   x = 1;\n        bad( x );\n  ]]></code>\n</s>';
    const formatted = 'var x = 1;\nbad(x);\n';
    const r = jsEditsToXml(xml, undefined, formatted);
    const off = formatted.indexOf('bad');
    assert.strictEqual(
        xml.slice(xmlOffsetOf(r.toXml, formatted, off), xmlOffsetOf(r.toXml, formatted, off) + 3),
        'bad',
    );
});

test('random edits round-trip: XML code ends up as the edited JS code', () => {
    let seed = 7;
    const rnd = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    const sh = generatedText(sample).text;
    for (let t = 0; t < 40; t++) {
        let ed = sh.split('\n');
        for (let k = 0; k < 5; k++) {
            const li = rnd(ed.length - 1);
            const op = rnd(3);
            if (op === 0) ed[li] = ed[li].replace(/^\s+/, ' '.repeat(rnd(5)));
            else if (op === 1) ed.splice(li, 0, '  extra' + t + '_' + k + '();');
            else ed[li] = ed[li].replace(/;$/, ' ;');
        }
        const edited = ed.join('\n');
        const r = jsEditsToXml(sample, undefined, edited);
        assert.ok(!r.error, r.error);
        const nx = apply(sample, r);
        assert.strictEqual(findCdataBlocks(nx).length, 1);
        assert.deepStrictEqual(code(generatedText(nx).text), code(edited), 'round ' + t);
    }
});

test('diff is fast on a full re-indent of the sample', () => {
    const sh = generatedText(sample).text;
    const formatted =
        sh
            .split('\n')
            .map((l) => l.trimStart())
            .filter(Boolean)
            .join('\n') + '\n';
    const t0 = Date.now();
    const r = jsEditsToXml(sample, undefined, formatted);
    assert.ok(!r.error);
    assert.deepStrictEqual(code(generatedText(apply(sample, r)).text), code(formatted));
    assert.ok(Date.now() - t0 < 1500, 'took ' + (Date.now() - t0) + 'ms');
});

test('indentCodeUnderTags: JS one level under the tag, ]]> at the tag indentation', () => {
    const xml = '<script name="s">\n    <code><![CDATA[\nvar a = 1;\nif (a) {\n  go();\n}\n\n]]></code>\n</script>';
    assert.strictEqual(
        indentCodeUnderTags(xml, undefined, '    '),
        '<script name="s">\n    <code><![CDATA[\n        var a = 1;\n        if (a) {\n          go();\n        }\n\n    ]]></code>\n</script>',
    );
});

test('indentCodeUnderTags is idempotent and independent of the incoming indentation', () => {
    const xml = '<s>\n  <code><![CDATA[\n            a();\n              b();\n  ]]></code>\n</s>';
    const once = indentCodeUnderTags(xml, undefined, '  ');
    assert.strictEqual(once, '<s>\n  <code><![CDATA[\n    a();\n      b();\n  ]]></code>\n</s>');
    assert.strictEqual(indentCodeUnderTags(once, undefined, '  '), once);
});

test('indentCodeUnderTags leaves lines inside template literals alone', () => {
    const xml = '<s>\n  <code><![CDATA[\nconst t = `line1\nline2 ${x + `in\nner`}\n  line3`;\ngo();\n]]></code>\n</s>';
    const out = indentCodeUnderTags(xml, undefined, '  ');
    assert.ok(out.includes('    const t = `line1\nline2 ${x + `in\nner`}\n  line3`;\n    go();'), out);
    assert.deepStrictEqual(linesStartingInTemplate("a = '`';\nb = `x\ny`; // `\nc = /* ` */ 1;\nd"), [
        false,
        false,
        true,
        false,
        false,
    ]);
});

test('indentCodeUnderTags skips blocks whose code starts on the CDATA line, CRLF kept', () => {
    const xml = '<s><code><![CDATA[go();\r\nstop();]]></code></s>';
    assert.strictEqual(indentCodeUnderTags(xml, undefined, '  '), xml);
    const crlf = '<s>\r\n  <code><![CDATA[\r\na();\r\n]]></code>\r\n</s>';
    assert.strictEqual(
        indentCodeUnderTags(crlf, undefined, '  '),
        '<s>\r\n  <code><![CDATA[\r\n    a();\r\n  ]]></code>\r\n</s>',
    );
});

test('formatter removing extra blank lines at the start and end of a block: removed in the XML too', () => {
    const xml = '<s>\n  <code><![CDATA[\n\n\n      a( 1 );\n      b();\n\n\n  ]]></code>\n</s>';
    const nx = jsEditsToXml(xml, undefined, 'a(1);\nb();\n').newXml;
    assert.strictEqual(nx, '<s>\n  <code><![CDATA[\n      a(1);\n      b();\n  ]]></code>\n</s>');
    const crlf = xml.replace(/\n/g, '\r\n');
    assert.strictEqual(
        jsEditsToXml(crlf, undefined, 'a(1);\nb();\n').newXml,
        '<s>\r\n  <code><![CDATA[\r\n      a(1);\r\n      b();\r\n  ]]></code>\r\n</s>',
    );
    // and the indentation step afterwards
    assert.strictEqual(
        indentCodeUnderTags(nx, undefined, '  '),
        '<s>\n  <code><![CDATA[\n    a(1);\n    b();\n  ]]></code>\n</s>',
    );
});

test('blank lines inside the code are left to the formatter', () => {
    const xml = '<s><code><![CDATA[\na();\n\n\nb();\n]]></code></s>';
    assert.strictEqual(
        apply(xml, jsEditsToXml(xml, undefined, 'a();\n\nb();\n')),
        '<s><code><![CDATA[\na();\n\nb();\n]]></code></s>',
    );
});

test('formatting pipeline: Prettier-like output + indent leaves no blank edge lines (generic)', () => {
    const xml = '<s>\n    <code><![CDATA[\n\n\n        a( 1 );\n\n\n    ]]></code>\n</s>';
    const r = jsEditsToXml(xml, undefined, 'a(1);\n');
    const out = indentCodeUnderTags(r.newXml, undefined, '    ');
    assert.strictEqual(out, '<s>\n    <code><![CDATA[\n        a(1);\n    ]]></code>\n</s>');
});

test('codeOnOwnLines + indentCodeUnderTags: a one-liner gets lines of its own', () => {
    const xml =
        '<script name="s">\n  <label>x</label>\n  <script><![CDATA[return JSON.stringify({ value: \'SUCCESS\' });]]></script>\n</script>\n';
    const own = codeOnOwnLines(xml);
    assert.strictEqual(
        own,
        '<script name="s">\n  <label>x</label>\n  <script><![CDATA[\nreturn JSON.stringify({ value: \'SUCCESS\' });\n  ]]></script>\n</script>\n',
    );
    assert.strictEqual(
        indentCodeUnderTags(own, undefined, '  '),
        '<script name="s">\n  <label>x</label>\n  <script><![CDATA[\n    return JSON.stringify({ value: \'SUCCESS\' });\n  ]]></script>\n</script>\n',
    );
    assert.strictEqual(codeOnOwnLines(own), own, 'idempotent');
});

test('codeOnOwnLines: only the missing line break is added; spaces at the edges dropped; CRLF kept', () => {
    assert.strictEqual(
        codeOnOwnLines('<s><code><![CDATA[  a();\n  b();\n]]></code></s>'),
        '<s><code><![CDATA[\na();\n  b();\n]]></code></s>',
    );
    assert.strictEqual(
        codeOnOwnLines('  <code><![CDATA[\n  a();  ]]></code>'),
        '  <code><![CDATA[\n  a();\n  ]]></code>',
    );
    assert.strictEqual(
        codeOnOwnLines('<s>\r\n  <code><![CDATA[a();]]></code>\r\n</s>'),
        '<s>\r\n  <code><![CDATA[\r\na();\r\n  ]]></code>\r\n</s>',
    );
    const blank = '<s><code><![CDATA[   ]]></code><label><![CDATA[a();]]></label></s>';
    assert.strictEqual(codeOnOwnLines(blank), blank, 'whitespace-only blocks and other tags untouched');
    assert.strictEqual(
        codeOnOwnLines('<js><![CDATA[a();]]></js>', ['js']),
        '<js><![CDATA[\na();\n]]></js>',
        'configured tags',
    );
});

console.log(`mapping: ${passed} passed`);
