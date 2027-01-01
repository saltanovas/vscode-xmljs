'use strict';

/** The XML files being tracked, and old generated files waiting to be deleted. */

const { uriKey } = require('../vscodeUtil');

/**
 * One XML file open in a tab, with its generated JS.
 * @typedef {object} TrackedXml
 * @property {string} key                    uriKey of the XML
 * @property {import('vscode').Uri} xmlUri
 * @property {import('vscode').Uri} generatedUri  the generated JS file (versioned name)
 * @property {string} generatedKey
 * @property {boolean} isLoose               opened outside a workspace folder (local SonarQube rules)
 * @property {string|null} expectedJs        the JS the XML produced at the last sync; null: no embedded JS
 * @property {string|undefined} xmlAtLastSync the XML text of the last sync
 * @property {string|undefined} lastWrittenJs what this extension last put into the generated file
 * @property {string|null} pendingXml        XML text being set from the generated JS (not to be synced back)
 * @property {boolean} formatting            the generated JS is being formatted for the XML
 * @property {string|null} lastSyncBackError
 * @property {string|undefined} gitStatus    how git treats the generated file (for the status report)
 * @property {{sync?:any, syncBack?:any, close?:any}} timers
 */

/** @type {Map<string, TrackedXml>} XML key -> tracked XML */
const tracked = new Map();
/** @type {Map<string, string>} generated-file key -> XML key */
const xmlKeyByGenerated = new Map();
/** @type {Map<string, TrackedXml>} generated-file key -> retired entry (file waiting for VS Code to unload it) */
const retired = new Map();

function createTrackedXml(xmlUri, generatedUri, isLoose) {
    return {
        key: uriKey(xmlUri),
        xmlUri,
        generatedUri,
        generatedKey: uriKey(generatedUri),
        isLoose,
        expectedJs: null,
        xmlAtLastSync: undefined,
        lastWrittenJs: undefined,
        pendingXml: null,
        formatting: false,
        lastSyncBackError: null,
        gitStatus: undefined,
        timers: {},
    };
}

function add(t) {
    tracked.set(t.key, t);
    xmlKeyByGenerated.set(t.generatedKey, t.key);
}

function remove(t) {
    tracked.delete(t.key);
    xmlKeyByGenerated.delete(t.generatedKey);
    for (const timer of Object.values(t.timers)) clearTimeout(timer);
    t.timers = {};
}

function isTracked(t) {
    return tracked.get(t.key) === t;
}

function trackedForXml(uri) {
    return tracked.get(uriKey(uri));
}

/** The tracked XML whose current generated file this is. */
function trackedForGenerated(uri) {
    const xmlKey = xmlKeyByGenerated.get(uriKey(uri));
    return xmlKey ? tracked.get(xmlKey) : undefined;
}

function allTracked() {
    return [...tracked.values()];
}

function addRetired(t) {
    retired.set(t.generatedKey, t);
}

/** Removes and returns the retired entry of a generated file, if it is one. */
function takeRetired(uri) {
    const k = uriKey(uri);
    const t = retired.get(k);
    retired.delete(k);
    return t;
}

function allRetired() {
    return [...retired.values()];
}

function clearAll() {
    for (const t of allTracked()) remove(t);
    retired.clear();
}

module.exports = {
    tracked,
    retired,
    createTrackedXml,
    add,
    remove,
    isTracked,
    trackedForXml,
    trackedForGenerated,
    allTracked,
    addRetired,
    takeRetired,
    allRetired,
    clearAll,
};
