'use strict';

/**
 * Tab, Backspace and Shift+Tab move by the JS indent width while the cursor is inside a
 * CDATA block, and by the XML width elsewhere (`xmljs.jsIndentInCdata`). VS Code has
 * one tab size per document, so it is switched as the cursor moves.
 */

const { setting } = require('../settings');
const { layoutOf, isInsideCdata } = require('./xmlLayout');
const { isXmlJsDocument } = require('../detection/xmlJsDocuments');

function setIndentWidth(editor, width) {
    const options = editor.options || {};
    if (options.insertSpaces === false) return; // with tabs, the tab size would change the display
    if (Number(options.tabSize) === width && (options.indentSize === undefined || Number(options.indentSize) === width))
        return;
    editor.options = { tabSize: width, indentSize: width };
}

/** Sets the editor's tab size for where the cursor is. */
function followCursor(editor) {
    if (!setting('jsIndentInCdata') || !editor.selection || !isXmlJsDocument(editor.document)) return;
    const layout = layoutOf(editor.document);
    setIndentWidth(editor, isInsideCdata(layout, editor.selection.active.line) ? layout.js : layout.xml);
}

/** Sets the XML width wherever the cursor is (before formatting the XML). */
function indentForXml(editor) {
    if (!setting('jsIndentInCdata') || !isXmlJsDocument(editor.document)) return;
    setIndentWidth(editor, layoutOf(editor.document).xml);
}

module.exports = { followCursor, indentForXml };
