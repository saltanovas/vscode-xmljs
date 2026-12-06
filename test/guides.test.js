'use strict';
const assert = require('assert');
const { computeGuides, activeGuide } = require('../src/core/guides');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.log('  FAIL ' + name); console.error(e); process.exitCode = 1; }
}

// Your screenshot: XML indented by 2, JS inside the CDATA by 4.
const xml = [
  '<script name="x">',                 // 0
  '  <label>a</label>',                // 1
  '  <parameterList>',                 // 2
  '    <parameter name="p">',          // 3
  '      <mandatory>true</mandatory>', // 4
  '    </parameter>',                  // 5
  '  </parameterList>',                // 6
  '  <script><![CDATA[',               // 7
  '    var order = get();',            // 8
  '',                                  // 9
  '    if (order.status) {',           // 10
  '        log(1);',                   // 11
  '',                                  // 12
  '        if (x) {',                  // 13
  '            go();',                 // 14
  '        }',                         // 15
  '    }',                             // 16
  '  ]]></script>',                    // 17
  '</script>',                         // 18
].join('\n');

test('XML lines: a guide every XML unit (2)', () => {
  const g = computeGuides(xml, { xmlUnit: 2, tabSize: 2, jsUnit: 4 });
  assert.deepStrictEqual(g[0].cols, []);
  assert.deepStrictEqual(g[1].cols, [0]);
  assert.deepStrictEqual(g[4].cols, [0, 2, 4]);
  assert.deepStrictEqual(g[17].cols, [0], ']]> line is XML');
});

test('JS lines: XML guides below the base, then every 4 from the base (no guide at 6)', () => {
  const g = computeGuides(xml, { xmlUnit: 2, tabSize: 2, jsUnit: 4, xmlInJs: 'all' });
  assert.deepStrictEqual(g[8].cols, [0, 2], 'top-level JS at base 4');
  assert.deepStrictEqual(g[11].cols, [0, 2, 4]);
  assert.deepStrictEqual(g[14].cols, [0, 2, 4, 8]);
  assert.strictEqual(g[11].block, 0);
});

test('blank lines continue the surrounding guides', () => {
  const g = computeGuides(xml, { xmlUnit: 2, tabSize: 2, jsUnit: 4, xmlInJs: 'all' });
  assert.deepStrictEqual(g[9].cols, [0, 2]);
  assert.deepStrictEqual(g[12].cols, [0, 2, 4]);
});

test('XML 4 / JS 4 lines up like one rhythm', () => {
  const x4 = xml.split('\n').map((l) => l.replace(/^( *)/, (s) => s.replace(/  /g, '    '))).join('\n')
    .replace(/^        var order/m, '        var order');
  const g = computeGuides(x4, { xmlUnit: 4, tabSize: 4, jsUnit: 4 });
  assert.deepStrictEqual(g[4].cols, [0, 4, 8]);
});

test('xmlInJs: outer (default) drops the <script> element\'s own guide, none drops all XML guides in the JS', () => {
  const outer = computeGuides(xml, { xmlUnit: 2, tabSize: 2, jsUnit: 4 });
  assert.deepStrictEqual(outer[8].cols, [0], 'the <script> guide (col 2) is gone, col 0 stays');
  assert.deepStrictEqual(outer[14].cols, [0, 4, 8]);
  assert.deepStrictEqual(outer[9].cols, [0], 'blank line in the JS too');
  assert.deepStrictEqual(outer[4].cols, [0, 2, 4], 'XML lines unchanged');
  assert.deepStrictEqual(outer[17].cols, [0], ']]> line unchanged');
  const none = computeGuides(xml, { xmlUnit: 2, tabSize: 2, jsUnit: 4, xmlInJs: 'none' });
  assert.deepStrictEqual(none[8].cols, []);
  assert.deepStrictEqual(none[14].cols, [4, 8]);
});

test('one oddly indented JS line does not change the guides of the others', () => {
  const odd = xml.replace('        log(1);', '          log(1);');
  const g = computeGuides(odd, { xmlUnit: 2, tabSize: 2, jsUnit: 4, xmlInJs: 'all' });
  assert.deepStrictEqual(g[11].cols, [0, 2, 4, 8], 'only multiples of 4 from the base');
  assert.deepStrictEqual(g[14].cols, [0, 2, 4, 8], 'other lines unchanged');
});

test('tabs measured with the tab size', () => {
  const t = '<a>\n\t<b>\n\t\t<c/>\n\t</b>\n</a>';
  const g = computeGuides(t, { xmlUnit: 4, tabSize: 4, jsUnit: 4 });
  assert.deepStrictEqual(g[2].cols, [0, 4]);
});

test('active guide: block opener highlights its body guide; inside, the innermost', () => {
  const g = computeGuides(xml, { xmlUnit: 2, tabSize: 2, jsUnit: 4, xmlInJs: 'all' });
  assert.deepStrictEqual(activeGuide(g, 10), { col: 4, from: 11, to: 15 });
  assert.deepStrictEqual(activeGuide(g, 14), { col: 8, from: 14, to: 14 });
  assert.strictEqual(activeGuide(g, 0).col, 0);
});

console.log(`guides: ${passed} passed`);
