'use strict';

/**
 * Keeping generated files out of git without hiding them from SonarQube for IDE.
 *
 * SonarQube for IDE skips files matched by .gitignore rules, but it does not read the
 * repository's local `.git/info/exclude`. So the generated folder is listed there: git
 * never shows or commits it, the analyzer still analyzes it, and nothing is committed.
 */

const vscode = require('vscode');
const path = require('path');
const fs = require('fs');
const { NAMES } = require('../constants');
const { setting } = require('../settings');
const { log } = require('../log');
const { displayPath } = require('../vscodeUtil');
const { generatedRootFor } = require('../tracking/generatedFiles');
const { runGit } = require('./git');

/** Adds `/<generated folder>/` to the repository's `.git/info/exclude`, once. */
async function ensureGitExclude(folder) {
    if (!setting('manageGitExclude')) return;
    const generatedRoot = generatedRootFor(folder);
    if (!generatedRoot) return;
    const cwd = folder.uri.fsPath;

    const top = await runGit(['rev-parse', '--show-toplevel'], cwd);
    if (top.code !== 0) return; // not a git repository
    const relative = path.relative(top.stdout.trim(), generatedRoot).split(path.sep).join('/');
    if (!relative || relative.startsWith('..')) return; // outside the repository

    // `--git-path` also resolves worktrees and submodules, where .git is a file.
    const exclude = await runGit(['rev-parse', '--git-path', 'info/exclude'], cwd);
    if (exclude.code !== 0) return;
    const excludePath = path.resolve(cwd, exclude.stdout.trim());
    const pattern = `/${relative}/`;

    let content = '';
    try {
        content = fs.readFileSync(excludePath, 'utf8');
    } catch {
        /* no exclude file yet */
    }
    if (content.split(/\r?\n/).some((line) => line.trim() === pattern)) return;
    try {
        fs.mkdirSync(path.dirname(excludePath), { recursive: true });
        const separator = content && !content.endsWith('\n') ? '\n' : '';
        fs.appendFileSync(excludePath, `${separator}${NAMES.gitExcludeMarker}\n${pattern}\n`);
        log(`Added "${pattern}" to ${excludePath} so git never commits the generated files`);
    } catch (e) {
        log(`Could not update ${excludePath}: ${e.message}. Add "${pattern}" to it yourself.`);
    }
}

function nearestExistingFolder(p) {
    while (!fs.existsSync(p) && path.dirname(p) !== p) p = path.dirname(p);
    return p;
}

let warnedAboutGitignore = false;

/**
 * Warns when a .gitignore rule (or a global excludes file) matches the generated file:
 * SonarQube for IDE would then skip it. Records the result for the status report.
 */
async function checkGitIgnoreOf(t) {
    if (t.expectedJs === null || t.generatedUri.scheme !== 'file') return;
    const file = t.generatedUri.fsPath;
    const res = await runGit(['check-ignore', '-v', '--', file], nearestExistingFolder(path.dirname(file)));
    // exit 0: ignored; 1: not ignored; other: not a repository or no git
    if (res.code === 1) {
        t.gitStatus = 'not ignored (shows as untracked in Source Control)';
        return;
    }
    if (res.code !== 0) {
        t.gitStatus = 'not in a git repository';
        return;
    }
    // "<source>:<line>:<pattern>\t<path>"; the source may contain ':' on Windows
    const m = /^(.*):(\d+):(.*)\t/.exec(res.stdout);
    const source = m ? m[1] : '?';
    if (/info[\\/]exclude$/.test(source)) {
        t.gitStatus = 'ignored via .git/info/exclude (never committed, still analyzed)';
        return;
    }
    t.gitStatus = `ignored via ${source}:${m ? m[2] : '?'} (SonarQube for IDE will skip it)`;
    log(
        `WARNING: ${displayPath(t.generatedUri)} is ignored by ${source} (line ${m ? m[2] : '?'}: "${m ? m[3] : '?'}"). ` +
            'SonarQube for IDE skips files matched by .gitignore rules. Remove that rule; the extension keeps the folder out of commits via .git/info/exclude.',
    );
    if (!warnedAboutGitignore) {
        warnedAboutGitignore = true;
        vscode.window.showWarningMessage(
            `The generated JS folder is ignored by ${path.basename(source)}, so SonarQube for IDE will not analyze it. See "XMLJS: Show log".`,
        );
    }
}

module.exports = { ensureGitExclude, checkGitIgnoreOf };
