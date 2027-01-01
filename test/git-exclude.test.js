'use strict';
// Generated files go to .xmljs/, which the extension adds to .git/info/exclude:
// git ignores it (never committable, invisible in status) while .gitignore stays untouched.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const fake = require('./load-extension');
const { state, ev, TextDocument, Uri, ext, sleep } = fake;
fake.fastTimings();
const gitOut = (args, cwd) => execFileSync('git', args, { cwd }).toString();

(async () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'xmljs-git-')));
    execFileSync('git', ['init', '-q'], { cwd: root });
    state.folder = { uri: Uri.file(root) };
    const excludeFile = path.join(root, '.git/info/exclude');

    const xmlPath = path.join(root, 'scripts/sample.xml');
    fs.mkdirSync(path.dirname(xmlPath), { recursive: true });
    fs.writeFileSync(xmlPath, fs.readFileSync(path.join(__dirname, 'fixtures/sample.xml')));

    // 1. Activation writes the exclude entry once (no duplicates on later runs).
    await ext.activate({ subscriptions: [] });
    await ext._internal.ensureGitExclude(state.folder);
    const lines = fs.readFileSync(excludeFile, 'utf8').split('\n');
    assert.strictEqual(lines.filter((l) => l === '/.xmljs/').length, 1, 'exactly one entry');
    assert.ok(!fs.existsSync(path.join(root, '.gitignore')), '.gitignore not created or touched');
    console.log('  ok  activation adds /.xmljs/ to .git/info/exclude once');

    // 2. Opening the XML: generated file in .xmljs/, invisible to git, not stageable.
    const doc = new TextDocument(Uri.file(xmlPath), fs.readFileSync(xmlPath, 'utf8'));
    state.docs.push(doc);
    state.tabs.push(doc.uri);
    ev.tabs.fire({});
    await ext._internal.reconcile();
    await sleep(300);
    const entry = [...ext._internal.tracked.values()][0];
    const shadowPath = entry.generatedUri.fsPath;
    assert.strictEqual(path.dirname(shadowPath), path.join(root, '.xmljs/scripts'));
    assert.ok(fs.existsSync(shadowPath), 'generated file written');
    assert.ok(!gitOut(['status', '--porcelain', '-uall'], root).includes('.xmljs'), 'git status does not list it');
    execFileSync('git', ['add', '-A'], { cwd: root });
    const staged = gitOut(['diff', '--cached', '--name-only'], root);
    assert.ok(!staged.includes('.xmljs') && staged.includes('scripts/sample.xml'), 'add -A stages the XML only');
    const ci = spawnSync('git', ['check-ignore', '-v', '--', shadowPath], { cwd: root }).stdout.toString();
    assert.ok(ci.startsWith('.git/info/exclude:'), 'ignored via .git/info/exclude: ' + ci);
    assert.match(entry.gitStatus, /info\/exclude/, 'status reports the intended setup');
    assert.ok(!state.messages.some((m) => m.startsWith('WARN ')), 'no warning');
    console.log('  ok  generated file ignored via .git/info/exclude only: invisible, never staged');

    // 3. A .gitignore rule for the folder would make SonarQube skip it -> warning.
    fs.writeFileSync(path.join(root, '.gitignore'), '.xmljs\n');
    state.tabs = [];
    ev.tabs.fire({});
    await ext._internal.reconcile();
    await sleep(60);
    await ext._internal.reconcile();
    state.tabs = [doc.uri];
    ev.tabs.fire({});
    await ext._internal.reconcile();
    await sleep(300);
    assert.ok(
        state.messages.some((m) => m.startsWith('WARN ') && m.includes('.gitignore')),
        'warns about the .gitignore rule',
    );
    assert.match([...ext._internal.tracked.values()][0].gitStatus, /\.gitignore.*will skip/);
    fs.unlinkSync(path.join(root, '.gitignore'));
    console.log('  ok  warns when a .gitignore rule would make SonarQube skip the files');

    // 4. Workspace folder nested inside a repository: entry anchored to the repo root.
    const sub = path.join(root, 'apps/legacy');
    fs.mkdirSync(sub, { recursive: true });
    await ext._internal.ensureGitExclude({ uri: Uri.file(sub) });
    assert.ok(fs.readFileSync(excludeFile, 'utf8').split('\n').includes('/apps/legacy/.xmljs/'), 'nested entry');
    console.log('  ok  nested workspace folder gets a repo-relative entry');

    // 5. Disabled by setting: nothing written.
    const other = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'xmljs-git2-')));
    execFileSync('git', ['init', '-q'], { cwd: other });
    state.settings.manageGitExclude = false;
    await ext._internal.ensureGitExclude({ uri: Uri.file(other) });
    assert.ok(
        !fs.readFileSync(path.join(other, '.git/info/exclude'), 'utf8').includes('.xmljs'),
        'untouched when disabled',
    );
    console.log('  ok  xmljs.manageGitExclude=false leaves .git/info/exclude alone');

    await ext.deactivate();
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(other, { recursive: true, force: true });
    console.log('git exclude: all passed');
})().catch((e) => {
    console.error(e);
    process.exit(1);
});
