'use strict';

/**
 * Detection: is a file XMLJS, i.e. XML with JavaScript embedded in CDATA?
 *
 *   1. A `.xmljs` file always is.
 *   2. Any other XML file is when it has at least one `<tag><![CDATA[ … ]]></tag>` block
 *      with code, for one of the configured tags (`xmljs.tags`, e.g. `script`).
 *   3. Anything else is plain XML, and the extension leaves it alone.
 *
 * New detection rules go here. Pure: no VS Code dependency.
 */

const { NAMES } = require('../constants');
const { findCdataBlocks } = require('../core/cdata');

/**
 * @param {string} fileName file name or path
 * @param {string} text the file's content
 * @param {string[]} tags elements whose CDATA is JavaScript
 * @returns {{isXmlJs: boolean, reason: string}} the result and why, for the log
 */
function detectXmlJs(fileName, text, tags) {
    if (fileName.toLowerCase().endsWith(NAMES.xmlJsFileExtension)) {
        return { isXmlJs: true, reason: `${NAMES.xmlJsFileExtension} file` };
    }
    const blocks = findCdataBlocks(text, tags);
    if (blocks.length) return { isXmlJs: true, reason: `JavaScript in <${blocks[0].tag}><![CDATA[` };
    return { isXmlJs: false, reason: 'no JavaScript in CDATA' };
}

module.exports = { detectXmlJs };
