# XMLJS Language Support

Language support for JavaScript embedded in XML:

```xml
<script><![CDATA[
    if (order.total > 100) applyDiscount(order);
]]></script>
```

## Features

- **Syntax highlighting:** JavaScript inside a script's CDATA is colored as JavaScript.
- **JavaScript editing:** inside a script, the editor behaves as in a `.js` file. Cmd+/ (Ctrl+/ on Windows and Linux) toggles `//` comments, typing `(`, `[` or `{` adds the closing bracket, and Enter after `{` indents the next line.
- **IntelliSense:** inside a script, VS Code's JavaScript support works as in a `.js` file: suggestions as you type (and after `.`), documentation on hover, parameter hints, go to definition, find references, rename, and highlighting of the other uses of the symbol under the cursor.
- **Scripts calling scripts:** any script can call another by its name, such as `Samples.Shop.SonarQubeCheck(basketId)`, with completion, parameter hints, the script's label and parameters on hover, and go to definition into its file.
- **Formatting:** Format Document formats the XML with your XML formatter, and each script with your JavaScript formatter. Any formatter works.
- **Indent guides:** XML and JavaScript each get guides at their own indent width. Tab follows the width of where your cursor is.
- **Code analysis:** SonarQube issues show up right on the XML lines.
- **Two-way editing:** **Show generated JS** opens the scripts as a plain JavaScript file. Changes you make there go back into the XML.

XMLJS works on `.xmljs` files, and on `.xml` files that contain JavaScript in a CDATA block. Other XML files stay plain XML. Files opened without a folder work too.

## Requirements

VS Code 1.75 or later.

## Setup

XMLJS works without any settings. On first use, it offers to turn off VS Code's own XML indent guides, which would overlap its own. Guides and Tab follow your `[xml]` and `[javascript]` tab sizes.

<details>
<summary><strong>Red Hat XML</strong></summary>

If you format XML with [Red Hat XML](https://marketplace.visualstudio.com/items?itemName=redhat.vscode-xml), add:

```jsonc
"xml.format.profiles": [
  {
    "rootElement": ["script", "event_handler"], // your XML files' root elements
    "preserveSpace": ["xsl:text", "xsl:comment", "xsl:processing-instruction", "literallayout", "programlisting", "screen", "synopsis", "pre", "xd:pre", "style"]
  }
],
"[xml]": {
    "editor.defaultFormatter": "redhat.vscode-xml",
    "editor.autoClosingBrackets": "languageDefined"
}
```

- `xml.format.profiles`: since version 0.30.0, Red Hat XML formats `<script>` content only in files whose root element is listed.
- `editor.autoClosingBrackets`: Red Hat XML turns bracket completion off for XML; this brings it back inside scripts. If Red Hat XML then warns about a conflict with `xml.completion.autoCloseTags`, select **Ignore**: the warning dates back to [2018](https://github.com/redhat-developer/vscode-xml/pull/62), when VS Code closed `<` brackets in XML, and [it no longer does](https://github.com/microsoft/vscode/blob/main/extensions/xml/xml.language-configuration.json).
- Leave `xml.format.joinCDATALines` off (the default): it joins each script into one line, and a `//` comment then hides the code after it.

</details>

<details>
<summary><strong>JavaScript formatter</strong></summary>

Scripts are formatted with your JavaScript formatter, so any formatter works. Prettier is recommended: XMLJS runs it in the background, while other formatters briefly open the generated file:

```jsonc
"[javascript]": {
    "editor.defaultFormatter": "esbenp.prettier-vscode",
    "editor.tabSize": 4,
    "prettier.tabWidth": 4,
    "prettier.printWidth": 120,
    "prettier.singleQuote": true
}
```

Prettier comes with its VS Code extension and uses your `.prettierrc` or `prettier.*` settings, as for a `.js` file next to the XML. Keep its `tabWidth` equal to your `[javascript]` tab size, so the guides match.

</details>

## Integrations

- **SonarQube for IDE:** when installed, its issues show inline, right on the JavaScript inside your XML.
- **Prettier** runs in the background. Other formatters briefly open the generated file.

## How it works

XMLJS copies the JavaScript into a generated file under `.xmljs/` in your workspace. Analyzers, formatters and VS Code's JavaScript support work on that file, and their results map back to the XML.

All scripts of an XML file share one generated file, so IntelliSense sees them together: a function from one `<script>` block is suggested in another block of the same file.

For scripts calling each other, XMLJS reads the header of every script in the workspace: its `name`, `label` and `<parameterList>`. It writes them as declarations to `.xmljs/scripts.d.ts`, with a `.xmljs/jsconfig.json` that makes VS Code's JavaScript support read them. Both are updated as you add, change or delete scripts, even before you save. A call returns `any`; non-mandatory parameters at the end of the list are optional.

The `.xmljs/` folder is kept out of git through `.git/info/exclude`. Don't add it to `.gitignore`, because SonarQube skips ignored files.

Highlighting comes from a grammar that VS Code loads once per window. When you change `xmljs.tags` or `xmljs.highlighting`, XMLJS updates it and asks you to reload the window. Like `<script>` in HTML, an unclosed `{` makes the JavaScript coloring run on until it is closed.

## Troubleshooting

- **XMLJS: Show log** shows what the extension did, step by step.
- **XMLJS: Show Tracked Files** lists the files being tracked, with each one's generated file and how many SonarQube issues it found.

## Settings

| Setting | Default | What it does |
|---------|---------|--------------|
| `xmljs.enabled` | `true` | Turns the extension on or off |
| `xmljs.include` | `**/*.{xml,xmljs}` | Files to look at |
| `xmljs.tags` | `["script","code"]` | Elements that hold JavaScript |
| `xmljs.highlighting` | `true` | Colors the JavaScript inside scripts |
| `xmljs.intellisense` | `true` | Completion, hover, go to definition and more inside scripts |
| `xmljs.scriptDeclarations` | `true` | Scripts can call each other by name, with completion and parameter hints |
| `xmljs.diagnosticSources` | `["sonarqube","sonarlint"]` | Which analyzer problems to show on the XML |
| `xmljs.looseFiles` | `true` | Also works on files opened without a folder |
| `xmljs.manageGitExclude` | `true` | Keeps `.xmljs/` out of git |
| `xmljs.syncBack` | `true` | Copies changes in the generated file back to the XML |
| `xmljs.formatKey` | `true` | Format Document formats both XML and JavaScript |
| `xmljs.formatCodeOnOwnLines` | `true` | Formatting puts the JavaScript on its own lines, never on the `<![CDATA[` line |
| `xmljs.formatIndentJs` | `true` | Indents formatted JavaScript under its tag |
| `xmljs.guides` | `true` | Draws the indent guides |
| `xmljs.guidesHighlightActive` | `true` | Highlights the guide of the current block |
| `xmljs.guidesXmlInJs` | `outer` | XML guides inside scripts: `outer`, `all` or `none` |
| `xmljs.jsIndentInCdata` | `true` | Tab moves by the JavaScript width inside scripts |

## Roadmap

- [ ] Analyze each script block on its own, instead of all blocks of a file together
- [ ] Show each issue once in the Problems panel, not also on the generated file
- [ ] SonarQube rule descriptions and quick fixes on the XML, not only in the generated file
- [ ] ECMAScript version for IntelliSense: suggest only the built-in objects and methods your runtime has. Flag syntax your runtime (e.g. Rhino) doesn't support
- [ ] IntelliSense for the XML around the scripts: read XML schemas (XSD) from a configured folder and associate them with the script files, so tags and attributes get completion, hover and validation (through Red Hat XML's `xml.fileAssociations`)
- [ ] Format with non-Prettier formatters without briefly opening the generated file
- [ ] SonarQube server rules for files opened without a folder (they get local rules today)
- [ ] Set up Red Hat's XML format profile automatically, so formatting inside `<script>` works without manual settings
- [ ] Register `xmljs` as its own language in VS Code, instead of opening the files as XML
- [ ] Publish the extension to the VS Code Marketplace

## Contributing

```sh
make install # build and install it into VS Code
make build   # build dist/xmljs-<version>.vsix
make test    # run the tests
make format  # format all files with Prettier
make grammar # rewrite syntaxes/ after changing src/core/grammar.js
```

Needs Node.js and VS Code's `code` command on your PATH. Without Make, run `npm install`, then `npm run install:vscode`, `npm run package`, `npm test` or `npm run grammar`.

GitHub Actions runs the tests and the build on pull requests and on `main`. To publish a release, update the version in `package.json`, then push its tag:

```sh
git tag v1.2.0
git push origin v1.2.0   # creates the GitHub Release with the .vsix attached
```

| Path | What it holds |
|------|---------------|
| `src/extension.js` | Activation and wiring: commands, events, settings |
| `src/commands.js`     | Show generated JS, Show Tracked Files, Show log |
| `src/detection/` | Which files are XMLJS |
| `src/core/` | Text logic without VS Code: finding scripts, the generated JS, mapping edits and positions back, indentation, guide columns, the highlighting grammar |
| `src/tracking/` | Generated files and the two-way sync |
| `src/diagnostics/` | SonarQube issues shown on the XML |
| `src/intellisense/` | Completion, hover, go to definition and more, asked on the generated JS and mapped back |
| `src/declarations/` | Declarations of every script, from their headers, for scripts calling each other |
| `src/formatting/` | Formatting with Prettier or any other formatter |
| `src/editor/` | Indent guides, Tab width, and keeping the highlighting grammar in step with the settings |
| `syntaxes/` | The highlighting grammar, generated by `src/core/grammar.js` |
| `src/git/` | Keeping `.xmljs/` out of git |
| `src/integrations.js` | Optional extensions XMLJS works with |
| `src/constants.js`, `settings.js`, `log.js`, `vscodeUtil.js` | Names and timings, settings, the log, small VS Code helpers |
