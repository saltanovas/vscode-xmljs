'use strict';
// Loads the extension against the fake VS Code API (test/fake-vscode.js).
const Module = require('module');
const fake = require('./fake-vscode');

const originalResolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
    return request === 'vscode' ? require.resolve('./fake-vscode') : originalResolve.call(this, request, ...rest);
};
require.cache[require.resolve('./fake-vscode')].exports = fake.vscode;

const { TIMINGS } = require('../src/constants');
const ext = require('../src/extension');

/** Short delays so tests run fast. */
function fastTimings(overrides = {}) {
    Object.assign(
        TIMINGS,
        { syncDebounceMs: 20, syncBackDebounceMs: 30, closeGraceMs: 20, reopenDelayMs: 20, guidesDelayMs: 5 },
        overrides,
    );
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = { ...fake, ext, TIMINGS, fastTimings, sleep };
