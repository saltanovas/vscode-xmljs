'use strict';

/** The extension's output channel ("XMLJS"). */

/** @type {import('vscode').OutputChannel | undefined} */
let channel;

function initLog(outputChannel) {
    channel = outputChannel;
}

function log(message) {
    if (channel) channel.appendLine(`[${new Date().toLocaleTimeString()}] ${message}`);
}

/** A line without a timestamp (for reports such as the status). */
function logPlain(line) {
    if (channel) channel.appendLine(line);
}

function showLog(preserveFocus = false) {
    if (channel) channel.show(preserveFocus);
}

module.exports = { initLog, log, logPlain, showLog };
