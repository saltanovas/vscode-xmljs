# XMLJS Language Support

Language support for JavaScript embedded in XML:

```xml
<script><![CDATA[
    if (order.total > 100) applyDiscount(order);
]]></script>
```

## Features

- **Formatting:** Format Document formats the XML with your XML formatter, and each script with your JavaScript formatter. Any formatter works.
- **Indent guides:** XML and JavaScript each get guides at their own indent width. Tab follows the width of where your cursor is.
- **Code analysis:** SonarQube issues show up right on the XML lines.
- **Two-way editing:** **Show generated JS** opens the scripts as a plain JavaScript file. Changes you make there go back into the XML.

XMLJS works on `.xmljs` files, and on `.xml` files that contain JavaScript in a CDATA block. Other XML files stay plain XML. Files opened without a folder work too.

## Requirements

VS Code 1.75 or later.

## Setup

Using Red Hat's XML formatter? It skips <script> content by default. With version 0.30.0 or later, add a format profile for your script files. List the root elements they use:

```jsonc
"xml.format.profiles": [
  {
    "rootElement": ["script"],
    "preserveSpace": ["xsl:text", "xsl:comment", "xsl:processing-instruction", "literallayout", "programlisting", "screen", "synopsis", "pre", "xd:pre", "style"]
  }
]
```

Other XML files keep Red Hat's defaults. On older versions, set xml.format.preserveSpace to the same list instead, which applies to all XML.

## Integrations

- **SonarQube for IDE:** when installed, its issues show inline, right on the JavaScript inside your XML.
- **Prettier** runs in the background. Other formatters briefly open the generated file.

## How it works

XMLJS copies the JavaScript into a generated file under `.xmljs/` in your workspace. Analyzers and formatters work on that file, and their results map back to the XML.

The `.xmljs/` folder is kept out of git through `.git/info/exclude`. Don't add it to `.gitignore`, because SonarQube skips ignored files.

## Troubleshooting

- **XMLJS: Show log** shows what the extension did, step by step.
- **XMLJS: Show Tracked Files** lists the files being tracked, with each one's generated file and how many SonarQube issues it found.

## Settings

| Setting | Default | What it does |
|---|---|---|
| `xmljs.enabled` | `true` | Turns the extension on or off |
| `xmljs.include` | `**/*.{xml,xmljs}` | Files to look at |
| `xmljs.tags` | `["script","code"]` | Elements that hold JavaScript |
| `xmljs.diagnosticSources` | `["sonarqube","sonarlint"]` | Which analyzer problems to show on the XML |
| `xmljs.looseFiles` | `true` | Also works on files opened without a folder |
| `xmljs.manageGitExclude` | `true` | Keeps `.xmljs/` out of git |
| `xmljs.syncBack` | `true` | Copies changes in the generated file back to the XML |
| `xmljs.formatKey` | `true` | Format Document formats both XML and JavaScript |
| `xmljs.formatIndentJs` | `true` | Indents formatted JavaScript under its tag |
| `xmljs.guides` | `true` | Draws the indent guides |
| `xmljs.guidesHighlightActive` | `true` | Highlights the guide of the current block |
| `xmljs.guidesXmlInJs` | `outer` | XML guides inside scripts: `outer`, `all` or `none` |
| `xmljs.jsIndentInCdata` | `true` | Tab moves by the JavaScript width inside scripts |

## Roadmap

- [ ] JavaScript syntax highlighting inside CDATA
- [ ] IntelliSense and Copilot for embedded JavaScript
- [ ] Analyze each script block on its own, instead of all blocks of a file together
- [ ] Show each issue once in the Problems panel, not also on the generated file
- [ ] SonarQube rule descriptions and quick fixes on the XML, not only in the generated file
- [ ] Format with non-Prettier formatters without briefly opening the generated file
- [ ] SonarQube server rules for files opened without a folder (they get local rules today)
- [ ] Set up Red Hat's XML format profile automatically, so formatting inside `<script>` works without manual settings
- [ ] Own `xmljs` language
- [ ] Publish the extension to the VS Code Marketplace

## Contributing

```sh
npm test          # run the tests
./build.sh   # build dist/xmljs-<version>.vsix
./install.sh # build and install it into VS Code
```

| Path | What it holds |
|---|---|
| `src/extension.js` | Activation and wiring: commands, events, settings |
| `src/commands.js` | Show generated JS, Show Tracked Files, Show log |
| `src/detection/` | Which files are XMLJS |
| `src/core/` | Text logic without VS Code: finding scripts, the generated JS, mapping edits back, indentation, guide columns |
| `src/tracking/` | Generated files and the two-way sync |
| `src/diagnostics/` | SonarQube issues shown on the XML |
| `src/formatting/` | Formatting with Prettier or any other formatter |
| `src/editor/` | Indent guides and Tab width |
| `src/git/` | Keeping `.xmljs/` out of git |
| `src/integrations.js` | Optional extensions XMLJS works with |
| `src/constants.js`, `settings.js`, `log.js`, `vscodeUtil.js` | Names and timings, settings, the log, small VS Code helpers |

## Changelog

### 1.0.0

- Formatting of XML and embedded JavaScript in one go
- Indent guides and Tab at each language's own width
- Code analysis with SonarQube for IDE, shown on the XML
- Two-way editing through the generated JavaScript file
- `.xmljs` files, and detection of JavaScript in `.xml` files
