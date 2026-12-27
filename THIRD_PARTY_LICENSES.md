# Third-party licences: JSON Studio and developer tools

These packages were added for the JSON, XML, YAML, code-format, escape and encode tools. All run in the browser. None calls a paid API or sends data anywhere. Licences were read from each installed package's `package.json` and LICENSE file.

| Package | Version | Licence | Used for |
|---|---|---|---|
| @cfworker/json-schema | 4.1.9 | MIT | JSON Schema validation (drafts 4, 7, 2019-09, 2020-12) |
| jmespath | 0.16.0 | Apache-2.0 | JMESPath queries |
| jsonata | 2.3.3 | MIT | JSONata queries (interpreted, no `eval`) |
| prettier | 3.10.3 | MIT | Formatting HTML, CSS, SCSS, Less, JS, TS, JSX, Vue, GraphQL, Markdown, YAML |
| sql-formatter | 15.10.1 | MIT | SQL formatting (depends on nearley, MIT) |
| xpath | 0.0.34 | MIT | XPath 1.0 queries |
| xmllint-wasm | 5.3.0 | MIT (bundles libxml2, MIT) | XSD validation |
| yaml | 2.9.1 | ISC | YAML parsing and formatting with comments |
| json5 | 2.2.3 (dev only) | MIT | Tests only: checking JSON5 output |
| @types/jmespath | 0.15.2 (dev only) | MIT | Type definitions |

Already in the project and reused here: smol-toml (BSD-3-Clause), fast-xml-parser (MIT), @xmldom/xmldom (MIT), parse5 (MIT), pako (MIT and Zlib), @faker-js/faker (MIT), sql.js (MIT), bson (Apache-2.0), @monaco-editor/react (MIT; the Monaco editor, MIT, loads from the jsDelivr CDN).

No GPL, AGPL or commercial packages were added. sql-formatter pulls in `argparse` (Python-2.0, permissive) through its command-line tool only; the browser bundle does not use it.

# Diff Checker

No new packages were added for the Diff Checker. It reuses packages already in the project; licences were read from each installed package's `package.json`.

| Package | Version | Licence | Used for |
|---|---|---|---|
| diff | 8.0.4 | BSD-3-Clause | Line, word and letter diffs, unified patches |
| yaml | 2.9.1 | ISC | Safe YAML parsing (core schema, alias cap) |
| smol-toml | 1.9.1 | BSD-3-Clause | TOML parsing |
| papaparse | 5.7.2 | MIT | CSV and TSV reading |
| xlsx (SheetJS CE) | 0.20.3 | Apache-2.0 | Reading workbooks and writing the annotated workbook (formulas are read, never run) |
| fflate | 0.8.2 | MIT | ZIP reading and report bundles |
| pdfjs-dist | 5.6.205 | Apache-2.0 | PDF text and page rendering (self-hosted worker) |
| pdf-lib | 1.17.1 | MIT | Tests only: building PDF fixtures |
| parse5 | 8.1.1 | MIT | HTML parsing for the DOM comparison |
| entities | 9.0.0 | BSD-2-Clause | HTML entity decoding (via parse5) |
| prettier | 3.10.3 | MIT | Optional reformatting before comparing code |
| @tanstack/react-virtual | 3.15.4 | MIT | Virtualised result lists |
| @monaco-editor/react, @monaco-editor/loader | 4.7.0, 1.7.0 | MIT | Optional Monaco diff view; Monaco 0.55.1 (MIT) loads from the jsDelivr CDN only when chosen |
| tesseract.js, tesseract.js-core | 7.0.0 | Apache-2.0 | Optional OCR of scanned PDF pages |

tesseract.js dependencies: bmp-js (MIT), idb-keyval (Apache-2.0), is-url (MIT), node-fetch (MIT), opencollective-postinstall (MIT), regenerator-runtime (MIT), wasm-feature-detect (Apache-2.0), zlibjs (MIT).

Model asset: OCR uses the English `eng.traineddata` model from the tessdata project (Apache-2.0), downloaded from the jsDelivr CDN (`@tesseract.js-data/eng`) the first time OCR is used, together with the tesseract.js worker script. Only the model and code are downloaded; page images stay on the device.

No GPL, AGPL, paid SDK or commercial API is used.
