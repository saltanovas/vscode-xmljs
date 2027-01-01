'use strict';

/**
 * Optional integrations: XMLJS works without them, and uses them when installed.
 *
 *   SonarQube for IDE   code analysis of the embedded JavaScript (needs the generated files)
 *   Prettier            formats scripts directly (see formatting/prettier.js)
 */

const vscode = require('vscode');
const { EXTENSIONS } = require('./constants');

/** Whether SonarQube for IDE is installed (for the log: without it there is no code analysis). */
function hasSonarQube() {
    return !!vscode.extensions.getExtension(EXTENSIONS.sonarQube);
}

module.exports = { hasSonarQube };
