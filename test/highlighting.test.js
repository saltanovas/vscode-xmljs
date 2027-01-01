'use strict';
// JavaScript highlighting in CDATA: the grammar (src/core/grammar.js), the copy shipped in
// syntaxes/, and keeping the installed copy in step with the settings (src/editor/highlighting.js).
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const fake = require('./load-extension');
const { state, ev, ext } = fake;
const { GRAMMAR, buildGrammar, grammarJson } = require('../src/core/grammar');
const { syncGrammar } = require('../src/editor/highlighting');
const pkg = require('../package.json');

const root = path.join(__dirname, '..');
const shipped = () => JSON.parse(fs.readFileSync(path.join(root, GRAMMAR.file), 'utf8'));

// ---------------------------------------------------------------- shipped grammar
assert.deepStrictEqual(shipped(), buildGrammar(), 'syntaxes/ is up to date: run `npm run grammar`');
const [contribution] = pkg.contributes.grammars;
assert.strictEqual(contribution.scopeName, GRAMMAR.scopeName);
assert.strictEqual(contribution.path, './' + GRAMMAR.file);
assert.deepStrictEqual(contribution.injectTo, ['text.xml']);
assert.deepStrictEqual(contribution.embeddedLanguages, { [GRAMMAR.embeddedScope]: 'javascript' });
assert.ok(
    fs.readFileSync(path.join(root, '.vscodeignore'), 'utf8').includes('!syntaxes/**'),
    'the .vsix includes syntaxes/',
);
console.log('  ok  shipped grammar matches the generator and package.json');

// ---------------------------------------------------------------- the regexes
// TextMate uses Oniguruma; these patterns use nothing that JavaScript reads differently.
const g = buildGrammar();
const { element, cdata } = g.repository;
const begin = new RegExp(element.begin, 'y');
const startsElement = (line) => {
    begin.lastIndex = 0;
    return begin.test(line);
};
assert.ok(startsElement('<script>') && startsElement('<code name="a">') && startsElement('<script/>'));
assert.ok(!startsElement('<scripts>') && !startsElement('<label>') && !startsElement('</script>'));

// The element ends after the CDATA, after a self-closing tag, or at the first non-CDATA.
const endAt = (line, pos) => {
    const re = new RegExp(element.end, 'y');
    re.lastIndex = pos;
    return re.test(line);
};
const line = '  <script><![CDATA[ var a; ]]></script>';
assert.ok(!endAt(line, line.indexOf('<![CDATA[')), 'a CDATA continues the element');
assert.ok(endAt(line, line.indexOf(']]>') + 3), 'ends right after ]]>');
assert.ok(endAt('  <label>', 2), 'a child element ends it: wrapper stays XML');
assert.ok(endAt('<script>text</script>', 8), 'text content ends it');
assert.ok(endAt('<script/>', 9), 'a self-closing tag ends it');
assert.ok(!endAt('    ', 0), 'whitespace keeps it open (CDATA on the next line)');
assert.ok(new RegExp(cdata.begin).test('<![CDATA[') && new RegExp(cdata.end).test(']]>'));
assert.strictEqual(cdata.patterns[0].include, 'source.js');
assert.ok(cdata.contentName.split(' ').includes(GRAMMAR.embeddedScope));

const custom = buildGrammar(['ns:script', 'a.b']);
assert.strictEqual(custom.repository.element.begin, '(<)(ns:script|a\\.b)\\b', 'tags escaped');
assert.deepStrictEqual(buildGrammar([]), buildGrammar(), 'no tags: the defaults, like detection');
const off = buildGrammar(['script'], false);
assert.deepStrictEqual([off.patterns, off.repository], [[], {}], 'off: colors nothing');
assert.strictEqual(off.scopeName, GRAMMAR.scopeName);
console.log('  ok  grammar: tags, element boundaries, CDATA embeds JavaScript, off');

// ---------------------------------------------------------------- installed copy follows settings
(async () => {
    const extDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xmljs-hl-'));
    const installed = path.join(extDir, GRAMMAR.file);
    fs.mkdirSync(path.dirname(installed), { recursive: true });
    fs.copyFileSync(path.join(root, GRAMMAR.file), installed);
    const reloads = [];
    const exec = fake.vscode.commands.executeCommand;
    fake.vscode.commands.executeCommand = async (id, ...a) => {
        if (id === 'workbench.action.reloadWindow') reloads.push(id);
        return exec(id, ...a);
    };
    const infos = () => state.messages.filter((m) => m.startsWith('INFO') && m.includes('highlighting'));
    const settingsChanged = (...names) =>
        ev.config.fire({ affectsConfiguration: (s) => s === 'xmljs' || names.includes(s) });

    // Default settings: the shipped grammar is right, nothing happens.
    await ext.activate({ subscriptions: [], extensionPath: extDir });
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(installed, 'utf8')), buildGrammar());
    assert.strictEqual(infos().length, 0, 'no reload prompt with default settings');
    console.log('  ok  default settings: installed grammar left alone');

    // Changing the tags rewrites it and offers a reload.
    state.answer = 'Reload Window';
    state.settings.tags = ['js'];
    settingsChanged('xmljs.tags');
    await fake.sleep(10);
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(installed, 'utf8')), buildGrammar(['js']));
    assert.strictEqual(infos().length, 1, 'reload offered');
    assert.deepStrictEqual(reloads, ['workbench.action.reloadWindow'], 'Reload Window reloads');
    assert.strictEqual(syncGrammar(), false, 'in step: no second rewrite');
    console.log('  ok  tags changed: installed grammar rewritten, reload offered');

    // Turning highlighting off, then the whole extension off, then on again.
    state.answer = undefined;
    state.settings.highlighting = false;
    settingsChanged('xmljs.highlighting');
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(installed, 'utf8')).patterns, [], 'highlighting off');
    state.settings.highlighting = true;
    state.settings.enabled = false;
    settingsChanged('xmljs.enabled');
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(installed, 'utf8')).patterns, [], 'extension off');
    state.settings.enabled = true;
    delete state.settings.tags;
    settingsChanged('xmljs.enabled', 'xmljs.tags');
    assert.strictEqual(fs.readFileSync(installed, 'utf8'), grammarJson(buildGrammar()), 'back to the shipped grammar');
    console.log('  ok  xmljs.highlighting and xmljs.enabled turn the coloring off and on');

    // Other settings don't touch it.
    const before = infos().length;
    state.settings.guides = false;
    settingsChanged('xmljs.guides');
    assert.strictEqual(infos().length, before);

    // An installed copy that can't be written: logged, no prompt, no crash.
    fs.chmodSync(installed, 0o444);
    state.settings.tags = ['other'];
    if (process.getuid && process.getuid() !== 0) {
        assert.strictEqual(syncGrammar(), false);
        assert.ok(
            state.messages.some((m) => m.includes('could not update')),
            'logged',
        );
        assert.strictEqual(infos().length, before, 'no reload prompt');
    }
    fs.chmodSync(installed, 0o644);
    console.log('  ok  other settings ignored; unwritable grammar is logged, not fatal');

    await ext.deactivate();
    fs.rmSync(extDir, { recursive: true, force: true });
    console.log('highlighting: all passed');
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
