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
| @duckdb/duckdb-wasm | 1.32.0 | MIT | SQL view. Loaded only when someone runs a query |
| ↳ duckdb-mvp.wasm, duckdb-eh.wasm | from the same package | MIT (DuckDB) | The DuckDB engine compiled to WebAssembly. Copied to `public/wasm/duckdb/` by `scripts/copy-wasm-assets.mjs` and served from this site |
| ↳ apache-arrow (nested copy) | 17.0.0 | Apache-2.0 | dependency of DuckDB-WASM |
| ↳ flatbuffers (nested copy) | 24.12.23 | Apache-2.0 | dependency |
| ↳ tslib | 2.8.1 | 0BSD | dependency |
| ↳ @swc/helpers, json-bignum, command-line-args, command-line-usage | 0.5.15, 0.0.3, 5.2.1, 7.0.4 | Apache-2.0, MIT, MIT, MIT | Listed by apache-arrow 17; only its command-line tools use the last three, which are not bundled |
| @monaco-editor/react | 4.7.0 | MIT | SQL editor (already used by SQL Playground) |
| ↳ @monaco-editor/loader | 1.7.0 | MIT | Loads monaco-editor 0.55.1 (MIT) from cdn.jsdelivr.net, as the site's other code editors do. Only the editor code is fetched; no data is sent |
| ↳ state-local | 1.0.7 | MIT | dependency |
| lucide-react | as in package.json | ISC | Icons (shared across the site) |

The LZ4 frame decoder for Arrow (`src/lib/data/readers/arrowCodecs.ts`) is our own code, written from the public LZ4 frame specification.

The formula language (`src/lib/data/expr.ts`), steps (`ops.ts`), profiling (`profile.ts`) and schema mapping (`mapping.ts`) are our own code.

No fonts, images or WebAssembly modules beyond those listed are added by this tool. DuckDB's extensions are never downloaded: autoloading and installing are switched off before the first query.
