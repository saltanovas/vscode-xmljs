'use strict';

/**
 * Running git. Uses the git executable VS Code's Git extension found (respects the
 * `git.path` setting, and works on Windows without git on the PATH); else `git`.
 */

const vscode = require('vscode');
const { execFile } = require('child_process');
const { EXTENSIONS, TIMINGS } = require('../constants');

let gitPathPromise;

function gitExecutable() {
    if (!gitPathPromise) {
        gitPathPromise = (async () => {
            try {
                const extension = vscode.extensions.getExtension(EXTENSIONS.git);
                const exports = extension && (extension.isActive ? extension.exports : await extension.activate());
                const api = exports && typeof exports.getAPI === 'function' ? exports.getAPI(1) : null;
                return (api && api.git && api.git.path) || 'git';
            } catch {
                return 'git';
            }
        })();
    }
    return gitPathPromise;
}

/** @returns {Promise<{code:number, stdout:string, stderr:string}>} code -1 when git could not run */
async function runGit(args, cwd) {
    const git = await gitExecutable();
    return new Promise((resolve) => {
        execFile(git, args, { cwd, timeout: TIMINGS.gitTimeoutMs, windowsHide: true }, (err, stdout, stderr) => {
            const code = err ? (typeof err.code === 'number' ? err.code : -1) : 0;
            resolve({ code, stdout: String(stdout || ''), stderr: String(stderr || '') });
        });
    });
}

module.exports = { runGit };
