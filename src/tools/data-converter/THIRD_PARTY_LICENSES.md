# Third-party licences: Data Converter

These are all the packages the Data Converter ships to the browser, with exact versions from `package-lock.json`. All are free for commercial use. None is GPL or AGPL, and none calls a paid service.

| Package | Version | Licence | Used for |
| --- | --- | --- | --- |
| xlsx (SheetJS Community Edition) | 0.20.3, from cdn.sheetjs.com | Apache-2.0 | Reading and writing .xlsx, .xls, .xlsb and .ods |
| papaparse | 5.7.2 | MIT | CSV and TSV parsing |
| fast-xml-parser | 5.12.1 | MIT | XML parsing (entities off) |
| ↳ fast-xml-builder | 1.3.2 | MIT | dependency |
| ↳ @nodable/entities | 3.1.0 | MIT | dependency |
| ↳ is-unsafe | 2.0.3 | MIT | dependency |
| ↳ path-expression-matcher | 1.6.2 | MIT | dependency |
| ↳ strnum | 2.5.1 | MIT | dependency |
| ↳ anynum | 1.0.1 | MIT | dependency |
| ↳ xml-naming | 0.3.1 | MIT | dependency |
| js-yaml | 4.3.3 | MIT | YAML parsing |
| ↳ argparse | 2.0.1 | Python-2.0 (PSF, permissive) | Only js-yaml's command-line tool uses it; not bundled for the browser |
| apache-arrow | 21.2.0 | Apache-2.0 | Arrow IPC file and stream, Feather v2 |
| ↳ flatbuffers | 25.9.23 | Apache-2.0 | dependency |
| ↳ json-with-bigint | 3.5.14 | MIT | dependency |
| ↳ tslib | 2.8.1 | 0BSD | dependency |
| hyparquet | 1.25.6 | MIT | Parquet reading |
| hyparquet-writer | 0.13.0 | MIT | Parquet writing |
| hyparquet-compressors | 1.1.5 | MIT | Parquet codecs: Snappy, gzip, Brotli, LZ4, Zstandard |
| ↳ hysnappy | 1.1.1 | MIT | Snappy; its WebAssembly is embedded in the JavaScript, compiled from the project's own MIT code |
| fzstd | 0.1.1 | MIT | Zstandard for Parquet and Arrow |
| fflate | 0.8.2 | MIT | Listing ZIP entries to detect formats; ZIP output in Quick mode |
| @tanstack/react-virtual | 3.15.4 | MIT | Virtual table |
| ↳ @tanstack/virtual-core | 3.22.2 | MIT | dependency |
| lucide-react | as in package.json | ISC | Icons (shared across the site) |

The LZ4 frame decoder for Arrow (`src/lib/data/readers/arrowCodecs.ts`) is our own code, written from the public LZ4 frame specification.

No fonts, images or WebAssembly modules beyond those listed are added by this tool. DuckDB-WASM (MIT) is planned for Phase 2 and will be listed here when it is added.
