# Changelog

## 1.1.1 - 2026-12-10

### Fixed

- Prettier settings in a `[javascript]` block (e.g. `"[javascript]": { "prettier.printWidth": 120 }`) now apply to the scripts too, as they do in a `.js` file

## 1.1.0 - 2026-12-07

### Added

- JavaScript syntax highlighting inside CDATA, with comment toggling, bracket matching and auto-indent as in a `.js` file
- `xmljs.highlighting` setting to turn the highlighting off
- Scripts can call each other by name (`Samples.Shop.SonarQubeCheck(basketId)`) with completion, parameter hints and go to definition, from declarations of every script's header (`xmljs.scriptDeclarations`)
- IntelliSense inside scripts: completion, hover, parameter hints, go to definition and type definition, find references, rename, and highlighting of the symbol under the cursor (`xmljs.intellisense`)
- Formatting places embedded JavaScript on separate lines from the enclosing CDATA tags: `<script><![CDATA[a();]]></script>` becomes three lines (`xmljs.formatCodeOnOwnLines`)

### Changed

- The generated JavaScript file is made for every XMLJS file, also without SonarQube for IDE (IntelliSense uses it)

### Fixed

- An edit in the generated JavaScript could be undone right away, when it was the first edit after the file was saved
- A revert of the generated JavaScript ("Don't Save", Revert File) now drops its unsaved edits in the XML too

## 1.0.0 - 2026-12-07

### Added

- Formatting of XML and embedded JavaScript in one go
- Indent guides and Tab at each language's own width
- Code analysis with SonarQube for IDE, shown on the XML
- Two-way editing through the generated JavaScript file
- `.xmljs` files, and detection of JavaScript in `.xml` files
