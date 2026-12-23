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
