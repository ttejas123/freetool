# Data Converter (Data Studio)

Route: `/data-converter/` (registry id `parquet-converter`). Opens tabular and semi-structured data files, shows them in a virtual table, cleans and edits them, and writes them in another format. Everything runs in the browser; files are never uploaded.

## Layout

| Path | What it does |
| --- | --- |
| `src/lib/data/` | The engine. No React; it runs in the worker and in the Node tests. |
| `src/lib/data/value.ts`, `types.ts`, `dataset.ts` | The typed dataset: exact decimals, 64-bit and larger integers, dates in any year, nanosecond timestamps with zones, binary, lists and objects. |
| `src/lib/data/readers/`, `writers/` | One module per format family. |
| `src/lib/data/io.ts` | Detects the format and dispatches to readers and writers; enforces size limits. |
| `src/lib/data/transform.ts` | Flattening, column choices, trim, empty rows, duplicates, edits; sorting, searching and filtering. |
| `worker/` | `data.worker.ts` runs a `Workspace` (all open files, steps, views and edits). `client.ts` is the page side; it falls back to the main thread when workers are unavailable. Stop terminates the worker, and the page reopens its files. |
| `ui/` | `useDatasets` (open files), `Grid` (virtual table), `TreeView`, and the side panels. |
| `index.tsx` | The page: Studio and Quick modes on the shared Editor. |

## Formats

Every readable format converts to every writable one through the typed dataset.

| Format | Read | Write | Keeps types | Nested | Exact big numbers | Time zones | Binary |
| --- | --- | --- | --- | --- | --- | --- | --- |
| CSV, TSV | ✓ | ✓ | spotted on read | as JSON text | ✓ (as text) | as text | base64 |
| JSON, JSON Lines | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | base64 |
| YAML | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ (`!!binary`) |
| XML | ✓ | ✓ | spotted on read | ✓ | ✓ | ✓ | base64 |
| Excel .xlsx, .xls, .xlsb; OpenDocument .ods | ✓ | ✓ | ✓ | as JSON text | up to 15 digits, then text | dropped | base64 |
| Parquet | ✓ | ✓ | ✓ | read ✓, written as JSON | ✓ (DECIMAL, INT64, UINT64) | stored as UTC | ✓ |
| Arrow file, Arrow stream, Feather v2 | ✓ | ✓ | ✓ | ✓ | ✓ (DECIMAL128/256) | ✓ | ✓ |
| Markdown, HTML, SQL (PostgreSQL) | | ✓ | SQL ✓ | as JSON text | ✓ | SQL ✓ | SQL bytea |

The cells marked "as text", "base64", "dropped" or "as JSON" are reported to the person as losses before they download. `__tests__/roundtrip.test.ts` checks that no value changes without a reported loss, for every format that can be both read and written.

**Not supported:**
- Feather v1.
- gzip and zip archives other than the spreadsheet formats themselves.
- Encrypted workbooks.
- Parquet encryption.
- Writing nested Parquet columns.
- LZ4 and Zstandard compression when writing Arrow. They are supported when reading.

## Limits

These limits are set from `navigator.deviceMemory` in `src/lib/data/limits.ts`:
- Largest file: 128–1024 MB.
- Largest number of cells: 3 million per GB of memory.
- Largest expansion of compressed data, and of zip-based workbooks.
- Deepest nesting: 64 levels.

A file over a limit is refused with an explanation. There is no promise of unlimited sizes.

## Security

- **XML:** documents that declare entities (`<!ENTITY`) are refused, so there is no XXE and no entity expansion. Element names that could pollute prototypes are refused.
- **JSON, YAML, XML objects:** these are null-prototype objects, so keys like `__proto__` stay data.
- **CSV output:** formula guard on by default (`=`, `+`, `-`, `@`, tab, CR). Numbers are never changed.
- **HTML, Markdown, SQL output:** escaped.
- **Rendering:** the table shows text only; no cell is rendered as HTML.
- **Expressions:** there is no `eval` or `new Function`. No expressions exist yet; Phase 2 adds a restricted parser.
- **Logging:** errors shown to the person never contain cell contents, and nothing logs data.
- **Links:** fetched with `credentials: 'omit'`. The site must allow CORS.

## Benchmarks

Apple M4, Node 25, engine only (the worker adds a copy of the output). Test data: 1,000,000 rows × 6 columns, 43.7 MB of CSV.

| Step | Time | Output size |
| --- | --- | --- |
| Read CSV with type spotting | 2.2 s | |
| Clean (trim, empty rows, duplicates) | 0.5 s | |
| Sort by a number column | 0.07 s | |
| Search | 0.2 s | |
| Write CSV | 0.5 s | 43.7 MB |
| Write JSON / read it back | 1.7 s / 2.1 s | 133.7 MB |
| Write Parquet (Snappy) / read it back | 0.9 s / 0.5 s | 9.3 MB |
| Write Arrow / read it back | 1.5 s / 0.6 s | 36.6 MB |
| Write Excel .xlsx | 14.5 s | 87.8 MB |

## Tests

`npm run test:data-converter` runs the engine, the worker workspace, round trips and the security tests.

`__tests__/files/` holds files written by pyarrow 21: Parquet with Snappy, Zstandard and INT96, and Feather with LZ4 and Zstandard. `make-pyarrow-files.py` regenerates them.

Our Parquet and Arrow output was checked by reading it back with pyarrow 21. Every type, including uint8 to uint64, decimal128 and decimal256, zones and nanoseconds, came back exact.
