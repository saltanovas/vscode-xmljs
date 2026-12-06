'use strict';

/**
 * Optional integrations: XMLJS works without them, and uses them when installed.
 *
 *   SonarQube for IDE   code analysis of the embedded JavaScript (needs the generated files)
 *   Prettier            formats scripts directly (see formatting/prettier.js)
 */

const vscode = require('vscode');
const { EXTENSIONS } = require('./constants');

/** Whether SonarQube for IDE is installed, so generated files are worth creating. */
function hasSonarQube() {
  return !!vscode.extensions.getExtension(EXTENSIONS.sonarQube);
}

module.exports = { hasSonarQube };
