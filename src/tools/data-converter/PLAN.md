# FreeTool Data Studio: implementation plan

Upgrade of `/data-converter/` (registry id `parquet-converter`) into a browser-based data studio. The route, registry id and current conversions are kept. Nothing is uploaded.

## 1. What exists today

| Area | Where | State | Reuse |
| --- | --- | --- | --- |
| Data converter | `src/tools/data-converter/` (index.tsx 505 lines, utils.ts 426) | Reads CSV, TSV, JSON, JSONL, Excel, Parquet. Writes 11 formats. Column pick, rename, trim, dedupe, type guessing. Already on the Editor layout. | Its UI pieces and option names. The value model is replaced: everything becomes `Record<string, unknown>`, which loses big integers, decimals, time zones and binary. |
| SQL Playground | `src/tools/sql-playground/` | PGlite (Postgres in WASM, Apache-2.0) with the Monaco editor. | Monaco setup, result grid ideas. PGlite can run Postgres SQL scripts (§3). |
| JSON Formatter | `src/tools/json-formatter/` | Tree view, worker, repair. | Tree view component for JSON/XML views. Hand-off target. |
| Data Visualizer | `src/tools/data-visualizer/` | Recharts with a small DataTable. | Hand-off target for charts from a dataset. |
| OCR Scanner | `src/tools/ocr-tool/` | tesseract.js 7 (Apache-2.0). Already accepts hand-offs. | Table extraction from scans (§14). |
| Pipeline Builder | `src/features/pipeline/` (reactflow, about 960 lines) | Tool nodes run in sequence through `executionEngine.tsx`. | Add a "Data recipe" node that runs a saved Studio recipe (§12). |
| Word to PDF engine | `src/tools/word-to-pdf/engine/docx.ts` | Full DOCX reader with tables. | DOCX table extraction. |
| Merge PDF / pdf.js | `src/tools/merge-pdf/ui/pdf.ts` | pdf.js loader. | PDF text and table extraction. |
| Hand-off | `src/lib/handoff` | IndexedDB, files, images. | Studio ⇄ Visualizer, OCR, JSON Formatter, SQL Playground. |

### Security problems in current dependencies (`npm audit`)

| Package | Installed | Problem | Fix |
| --- | --- | --- | --- |
| xlsx (SheetJS) | 0.18.5 | Prototype pollution, ReDoS. No fix on npm: SheetJS publishes newer versions only on its own CDN. | SheetJS CE 0.20.3 from `cdn.sheetjs.com` (Apache-2.0), pinned by URL and integrity hash. **Needs your approval.** |
| papaparse | 5.5.3 | Quadratic time on quoted CSV (DoS). | 5.7.2 |
| fast-xml-parser | 5.5.8 | Quadratic CPU, comment/CDATA injection in the builder. | 5.12.1 |
| js-yaml | 4.1.1 | Quadratic merge-key aliases (DoS). | Latest patched 4.x |

These upgrades help every tool that uses them, not only the Studio.

## 2. Library choices

Pinned exact versions. MIT, BSD, ISC or Apache-2.0 only. Every WASM file and codec is listed in `THIRD_PARTY_LICENSES.md`.

| Need | Choice | Licence | Why / notes |
| --- | --- | --- | --- |
| CSV/TSV | papaparse 5.7.2 (already used) | MIT | Streaming in a worker, chunked. Our own type inference on top. |
| Excel (xlsx, xls, xlsb, ods) | SheetJS CE 0.20.3 (CDN tarball) | Apache-2.0 | The only permissive library that reads and writes all four. ExcelJS (MIT) does xlsx only and is heavier. |
| Parquet | hyparquet 1.25 + hyparquet-writer 0.13 (already used) | MIT | Small, pure JS. Row-group metadata, selective column reads. Codecs: snappy built in, others via hyparquet-compressors (MIT, to verify). |
| Arrow, Feather v2 (Arrow IPC) | apache-arrow 21.2.0 | Apache-2.0 | IPC read/write. Also used to exchange data with DuckDB. Feather v1 (pre-2017) is not supported. |
| SQL engine | @duckdb/duckdb-wasm (stable release, pinned) | MIT | Loads only when SQL, large files or joins on large data need it. About 35 MB per WASM build (about 7–9 MB compressed), hosted on our own site. Extension auto-loading from the internet is turned off (§8). **Size needs your approval.** |
| SQLite | sql.js 1.17.0 | MIT | About 1 MB WASM. Reads tables from `.sqlite`/`.db` and writes new databases. |
| Postgres SQL scripts | PGlite 0.4.4 (already used) | Apache-2.0 | Runs a Postgres dump locally, in memory, with no network, then reads its tables. |
| MySQL SQL scripts | Own INSERT/CREATE parser | — | A documented subset: CREATE TABLE and INSERT … VALUES. Other statements are reported and skipped. |
| XML | fast-xml-parser 5.12.1 | MIT | No DTD or entity expansion (stops XXE and billion-laughs attacks). Size and depth limits. |
| YAML | js-yaml (patched) | MIT | Safe schema only, alias limits. |
| TOML | smol-toml 1.9.1 | BSD-3-Clause | Small, spec-complete. |
| MessagePack | @msgpack/msgpack 3.1.3 | ISC | Big-integer mode. |
| CBOR | cbor-x 1.6.9 | MIT | Tags for dates, big integers, binary. |
| BSON | bson 8.0.0 | Apache-2.0 | Decimal128, Long, ObjectId, Binary kept as typed values. |
| Avro | avsc 5.7.9 | MIT | Object container files. The browser build needs checking. |
| Protobuf | protobufjs 8 `.proto` parser + reflection decoding | BSD-3-Clause | protobufjs builds decoders with `new Function`. I'll use its parser only and decode by reflection, so nothing is generated at run time. **To confirm in a spike.** |
| ZIP / GZIP | fflate 0.8.2 (already used) | MIT | Streaming, with limits on expanded size, ratio and entry count (stops decompression bombs). |
| Virtual table | @tanstack/react-virtual 3.15 | MIT | 2-D virtual scrolling, about 15 KB. |
| SQL editor | Monaco (already used) | MIT | Highlighting, autocomplete from the schema. Loaded only for SQL. |
| Expressions | Own parser | — | Calculated columns, filters, conditions. Never uses `eval` or `new Function` (§6). |

**Not supported:**

| Format | Status |
| --- | --- |
| ORC | No maintained permissive browser reader, and DuckDB-WASM cannot read ORC offline. Not offered until that changes. |
| XLSB writing | Only if SheetJS CE round-trip tests pass. Otherwise read-only. |
| PDF/DOCX | Extraction only (read). Writing PDF/DOCX is a "report export" of a table, offered only where the output is real (DOCX table, PDF table through the Word to PDF engine). |

## 3. Architecture

```
src/lib/data/                       shared, dependency-light, unit-tested
  dataset.ts        typed columnar Dataset (see §4)
  types.ts          logical types, inference, casting rules, loss checks
  registry.ts       format registry: id, names, extensions, magic bytes, reader?, writer?, options schema, capabilities
  matrix.ts         compatibility matrix generated from the registry (UI + docs)
  readers/*.ts      one adapter per format: (bytes | stream, options, limits) → Dataset | Dataset[]
  writers/*.ts      one adapter per format: (Dataset, options) → { bytes, warnings: Loss[] }
  expr/             tokenizer → parser → AST → { evaluate(row), toSQL(dialect), toPandas() }
  transform/        steps: clean, cast, filter, sort, select, split/merge, join, union, group, pivot, unpivot, transpose, sample, distinct, map
  profile.ts        exact and sampled statistics
  schema.ts         schema import/export (JSON Schema, Arrow, SQL DDL), validation
  sql/              dialect-aware identifier and literal escaping, DDL/DML/COPY generation
  recipe.ts         versioned recipe JSON: validate, sanitize, migrate, run
  limits.ts         memory budget, row/size caps, decompression limits
src/tools/data-converter/
  worker/           data.worker.ts (read, transform, profile, write), duck.worker.ts (DuckDB), client.ts (bounded queue, cancel, retry)
  ui/               Workspace (sidebar, grid, inspector, pipeline), QuickConvert, panels, grid, tree views, SQL panel
  store/            projects in IndexedDB: datasets (bytes and parsed), recipes, query history
```

- **Readers and writers are independent.** A conversion is always reader → Dataset → (steps) → writer. The matrix is derived from the registry, so the UI can only offer directions that really work.
- **Workers.** Parsing, transforms, profiling and writing run in `data.worker.ts`; DuckDB in its own worker. The main thread holds only the visible window of rows plus the schema. Every request can be cancelled, which terminates the worker if needed.
- **Two engines.**
  - **In-memory engine** (own code): datasets within the memory budget (default about 1–2 M cells per GB of `navigator.deviceMemory`, capped).
  - **DuckDB engine:** above the budget, for SQL, and optionally for joins and group-by on large data. The grid then pages with `LIMIT/OFFSET` and nothing is materialised in JavaScript. Both engines run the same recipe steps: steps compile to closures or to SQL.
- **Local project storage.** IndexedDB holds file bytes, recipes and query history, removable per project. Nothing goes to a server. An optional server API or cloud storage is out of scope (§20) and nothing depends on it.

## 4. Typed dataset

Own columnar format, with lossless conversion to and from Arrow:

```ts
type LogicalType =
  | { t: 'null' } | { t: 'bool' }
  | { t: 'int'; bits: 8|16|32|64; signed: boolean }     // 64-bit and unsigned stored as BigInt64Array / BigUint64Array
  | { t: 'bigint' }                                       // beyond 64-bit: bigint[]
  | { t: 'float'; bits: 32|64 }
  | { t: 'decimal'; precision: number; scale: number }   // unscaled bigint + scale: never through a float
  | { t: 'date' } | { t: 'time'; unit } | { t: 'timestamp'; unit: 's'|'ms'|'us'|'ns'; tz?: string }
  | { t: 'string' } | { t: 'binary' } | { t: 'json' }    // json: arbitrary nested values
  | { t: 'list'; of: LogicalType } | { t: 'struct'; fields: Field[] } | { t: 'map'; key; value };
interface Column { name: string; type: LogicalType; values: TypedStore; valid: Uint8Array /* null bitmap */; meta?: Record<string,string> }
interface Dataset { columns: Column[]; rows: number; meta: { source, format, schemaMeta, warnings } }
```

- **Why not Arrow inside?** Arrow JS tables are immutable and awkward for cell edits and step-by-step transforms, and their decimal support is thin. Arrow remains the exchange format with DuckDB, Parquet and Feather.
- **No silent loss.** Every writer declares what it can represent. Before writing, `checkLoss(dataset, writer)` lists each loss with column, rows affected and an example, for instance:
  - "CSV has no types: 3 columns become text."
  - "JSON numbers: 12 values in `id` are beyond 2^53 and will be written as strings."
  - "XML/CSV: time zone kept as an offset text."
  - "Excel: decimals above 15 digits lose precision in 4 cells."

  Each loss has a chosen fallback (string, ISO text, base64) that is shown before export.
- **CSV and text inference** is opt-in per column: leading zeros, phone numbers and IDs stay text. Values above 2^53 become bigint. Decimals keep their exact digits. Dates are recognised only in unambiguous formats or with a chosen locale.

## 5. Formats and phases

Legend: R = read, W = write. "—" = not offered.

| Format | R | W | Phase | Notes |
| --- | --- | --- | --- | --- |
| CSV, TSV, custom delimiter | R | W | 1 | Encoding (UTF-8/16, Windows-125x, ISO-8859-x via TextDecoder), quote, escape, header rows, null text, BOM, line endings, formula-injection guard on export |
| JSON, JSONL/NDJSON | R | W | 1 | Record path (`$.data.items`), nested kept as struct/list, big numbers kept exactly (own number scanner) |
| XML | R | W | 1 | Record element path, attributes, no DTD/entities |
| YAML | R | W | 1 | Safe schema |
| XLSX, XLS, ODS | R | W | 1 | Sheet choice, header row, date cells as dates |
| XLSB | R | W? | 1 | Write only if tests pass |
| Parquet | R | W | 1 | Row groups, column selection, compression choice, logical types |
| Arrow IPC (file and stream), Feather v2 | R | W | 1 | |
| TOML | R | W | 2 | Array of tables as records |
| HTML table, Markdown table | R | W | 2 | HTML read via parse5 (already a dependency); output escaped |
| Fixed width | R | W | 2 | Column positions picked in the UI |
| LaTeX table | — | W | 2 | tabular/booktabs with escaping. Reading LaTeX is not offered |
| SQL scripts: Postgres, MySQL, SQLite | R | W | 3 | Read: PGlite for Postgres, own subset parser for MySQL, sql.js for SQLite. Write: CREATE, INSERT, batch INSERT, COPY CSV |
| SQLite database | R | W | 3 | sql.js |
| MessagePack, CBOR, BSON | R | W | 4 | |
| Avro | R | W | 4 | Container files with schema |
| Protobuf | R | W | 4 | Needs a `.proto` and a message name; delimited streams |
| ZIP, GZIP | R | W | 4 | Batch input; output compression for any text format |
| PDF tables and text, scanned images | R | — | 4 | pdf.js text positions → column detection; OCR via tesseract. Uncertain cells flagged for review |
| DOCX tables | R | — | 4 | Word to PDF's DOCX reader |
| ORC | — | — | — | See §2 |
| OFX, QIF, MT940, CAMT.053, BAI2, QBO/QFX, NACHA, UBL, XRechnung, Factur-X/ZUGFeRD, cXML, GeoJSON, KML, GPX | — | — | later | Adapter interface ready. Each is added only after checking its spec and any parser licence. GeoJSON/GPX/KML are likely first (open specs, no library needed) |

## 6. Expressions (calculated columns, filters, conditions)

- **Small language:** literals, column refs (`[Order total]`), `+ - * / %`, comparisons, `and/or/not`, `if(c, a, b)`, `case`, `in`, `is null`, and a whitelist of about 40 functions (text, number, date, null handling).
- **Pipeline:** tokenizer → Pratt parser → typed AST → interpreter over columns. No `eval`, `new Function`, property access or prototype lookups. Map keys are checked with `Object.hasOwn`, and maps use `Object.create(null)`.
- **Same AST, other outputs:** it compiles to SQL (DuckDB, Postgres, MySQL, SQLite) and to pandas, for the "equivalent code" view. A step that cannot be expressed exactly shows "no exact SQL" instead of guessing.

## 7. Studio features by phase

**Phase 1: core** (done)
- Format registry, typed dataset, Phase-1 readers and writers, loss warnings, compatibility matrix.
- Import: drag-drop, many files, paste, clipboard button, URL (fetch with CORS; failures explained), detection by signature with a manual override, parse options, errors with row and line.
- Viewer: virtual grid (sort, filter, search, resize, pin, select, edit), JSON/XML tree, schema panel, file metadata, Parquet row groups and column selection.
- Quick Convert mode: drop → pick target → options → download, with real output size and row count.
- Export options: delimiter, encoding, line endings, quoting, date and decimal format, field selection, nested handling, compression where applicable.
- Fix the four dependency advisories.

**Phase 2: clean, profile, map, SQL, relational** (done: Steps panel, Profile view, schema mapping step, SQL view. Regex safety is a pattern check before running rather than a time limit, because a running regex cannot be interrupted in JavaScript.)
- Cleaning steps (non-destructive, each a step in the pipeline panel): nulls, trim, dedupe (exact or by key, case options), find/replace (text or safe regex with a time limit), normalise text and dates, split/merge, rename, cast with error report, filter, sort, select, calculated columns.
- Relational: inner, left, right, full and cross joins (cross capped by output rows with a warning), union/append, group-by, pivot/unpivot, transpose, conditional columns, distinct, sampling (random with seed, first N, stratified).
- Profiling: exact for in-memory data, marked "sampled (n rows)" otherwise. Nulls, unique, duplicates, histogram, top values, min/max/mean/median/std. Mixed types, invalid dates and malformed values shown with example rows.
- Schema mapping: source → target columns, names, types, defaults, required, JSON path, flatten, explode arrays, validation, templates, import/export as JSON Schema. Preview before applying.
- SQL workspace (DuckDB): all datasets as tables, Monaco with schema autocomplete, history, cancel, export results to any writer.

**Phase 3: pipelines, recipes, batch, database export, integrations** (done. The pipeline panel came with Phase 2's Steps panel. Per-file overrides in batch: each file can keep its own steps.)
- Pipeline panel: ordered steps (add, configure, reorder, disable, duplicate, preview at each step).
- Recipes: versioned JSON (`{ "freetool": "data-recipe", "v": 1, steps }`), validated against a schema and sanitized on import. Apply to new datasets with a column-match check. Equivalent SQL and pandas where exact.
- Pipeline Builder: a "Data recipe" node runs a recipe on its input.
- Batch: many files, each converted or combined, shared settings with per-file overrides, bounded concurrency (2 workers, or 1 when `deviceMemory` ≤ 4 GB), progress, cancel, retry failed, ZIP output.
- Database export: Postgres, MySQL and SQLite DDL with chosen types, primary key, NOT NULL, batched INSERT (configurable size), Postgres COPY-ready CSV. Identifiers quoted per dialect, literals escaped (including backslash rules for MySQL), Unicode safe. Nothing is ever run against a real database.
- Hand-offs: send to Data Visualizer, SQL Playground, JSON Formatter. Receive from OCR.

**Phase 4: more formats, documents, performance** (done, except streaming into DuckDB. Avro and CBOR are our own code, because avsc and cbor-x compile functions at run time. Protobuf uses protobufjs for the schema only, as planned. Also added: SQLite, SQL dumps and .tar.gz. Archive limits are 200× and 10,000 entries. Benchmarks for the new formats use 250,000 rows on desktop Node only. **Not done:** streaming CSV/JSONL straight into DuckDB (files are still read into memory within the limits), phone tuning and phone benchmarks.)
- MessagePack, CBOR, BSON, Avro, Protobuf, TOML/HTML/MD/fixed-width if not already done, ZIP/GZIP, PDF/DOCX/scan extraction with review, first specialised adapters (GeoJSON/GPX/KML) after spec review.
- Performance: streaming CSV/JSONL straight into DuckDB for big files, benchmarks, mobile tuning.

## 8. Security and privacy

| Risk | Defence |
| --- | --- |
| Uploads | Nothing is uploaded. URL import fetches directly from the browser, and only when the user asks. No analytics on content. Nothing from the data is logged (`console` calls are reviewed in tests). |
| Decompression bombs | Caps on total expanded bytes (256 MB to 2 GB by device memory), ratio (200×) and entry count (10 000), counted while unpacking. |
| Resource exhaustion | Row and cell budgets, cross-join and pivot output caps, regex time limits, nesting depth limits for JSON/XML/YAML, workers terminable at any time. |
| XXE / entity expansion | XML DTDs and entities are never processed. |
| YAML aliases | Safe schema, alias count limit. |
| CSV formula injection | On by default for CSV/TSV/Excel export: cells starting with `= + - @ \t \r` are prefixed with `'`, with an opt-out explained. |
| Unsafe HTML | Grid and previews render text only. HTML output is escaped. HTML input is parsed, never inserted into the page. |
| Prototype pollution | `__proto__`, `constructor`, `prototype` keys are kept as data in Maps, never set on plain objects. Records are built with `Object.create(null)`. |
| Expressions | Own parser (§6). No `eval` or `new Function` anywhere in the data code (checked by a test that scans the bundle sources). |
| DuckDB | Extension auto-install/auto-load off. `enable_external_access` off after registering files, if DuckDB-WASM allows reading registered buffers with it off (to verify), otherwise httpfs is blocked. `lock_configuration` on. No file system or URL access from user SQL unless the user turns on "Allow URLs in SQL" for that session. |
| Imported recipes | JSON Schema validation, unknown keys dropped, step limits, expressions re-parsed, no code. |

## 9. User interface (Editor design language)

- **Toolbar:** Import · Convert · Clean · Profile · SQL · Export, plus a "Quick convert" / "Studio" switch. Quick convert is the default on first visit, and the current converter's look stays recognisable.
- **Left:** datasets and their schemas (columns with type chips).
- **Centre:** grid, or tree, or SQL results.
- **Right:** settings for the selected step or the export.
- **Pipeline panel:** step list under the left sidebar on desktop, a sheet on mobile.
- **General:** pastel tokens, thin lines, ⓘ hints, no big descriptions. Dark mode, keyboard shortcuts (⌘K actions, ⌘Enter run SQL, arrow keys and Enter in the grid), ARIA grid semantics, focus rings.

## 10. Tests and benchmarks

- **Round trips** per format pair in the matrix, on fixtures with: Unicode (RTL, emoji, combining marks), big integers (2^63−1, −2^63, 2^64−1), decimals (38 digits), nulls vs empty strings, booleans, dates before 1970 and after 2038, time zones, nested lists and structs, binary, duplicate and empty column names.
- **Explicit silent-loss tests:** for each writer, a value it cannot represent must produce a warning and the documented fallback, never a changed value.
- **Malformed files:** truncated, wrong magic, bad encodings, huge nesting, zip bombs, XML entities, prototype keys, formula cells.
- **Engine tests:** expression parser (fuzzed), SQL escaping per dialect (identifiers, quotes, backslashes, NUL), recipe sanitising, cancellation.
- **Benchmarks** (`scripts/bench-data.mjs` plus a browser page): 10 k, 1 M and 10 M rows CSV/Parquet on desktop Chrome/Safari/Firefox and a mid-range phone (via Playwright device emulation plus one real device run if you can share results). Measured: parse time, peak memory, export time. Published in the README with the machine used.
- **Browser checks** with Playwright, like the other tools.

## 11. Deliverables

- Production code, tests (`npm run test:data-converter`), `README.md` (architecture, matrix, limits, benchmarks), `THIRD_PARTY_LICENSES.md` (exact versions, WASM files, codecs, transitive licences).
- Registry/FAQ/SEO text updated to list only what works.
- One commit per phase, local only.

## 12. Decisions needed before starting

1. **SheetJS from its CDN** (0.20.3, Apache-2.0) instead of the vulnerable npm 0.18.5. The alternative is ExcelJS (MIT), but it handles xlsx only and drops xls/xlsb/ods.
2. **DuckDB-WASM size:** about 7–9 MB compressed download, only when SQL or large-file mode is used, hosted on freetool.shop. Note that npm's "latest" tag is a dev build: I would pin the newest stable release.
3. **ORC not offered** for now (no permissive offline reader).
4. **Protobuf via parser plus reflection** (no runtime code generation), pending a spike.
5. **Order:** Phase 1 first, then each phase in turn with a check-in, as with earlier tools.
