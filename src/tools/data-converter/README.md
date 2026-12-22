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
| `src/lib/data/expr.ts` | The formula language for filters and new columns: our own tokenizer and parser, no `eval`. |
| `src/lib/data/ops.ts`, `cast.ts` | Steps: fill, replace, tidy text, dates, cast, split, merge, rename, select, filter, sort, formula columns, dedupe, distinct, joins, append, group, pivot, unpivot, transpose, explode, schema mapping, sampling. |
| `src/lib/data/profile.ts` | Column profiles from every row: empty, unique, duplicates, number summary, histogram, top values, issues with example rows. |
| `src/lib/data/mapping.ts` | Schema mapping (names, types, defaults, required, nested paths) and JSON Schema import and export. |
| `src/lib/data/sql.ts` | Keeps DuckDB tables in step with the open files and runs queries, locked down first. |
| `src/lib/data/recipe.ts` | Recipes: save, load (rebuilt field by field), column check, and DuckDB SQL or pandas code for steps that translate exactly. |
| `worker/pool.ts` | Quick mode's batch: two extra data workers (one on devices with 4 GB or less). |
| `ui/SendTo.tsx` | Sends the table to Data Visualizer, SQL Playground or JSON Formatter through `lib/handoff`. |
| `worker/` | `data.worker.ts` runs a `Workspace` (all open files, steps, views and edits). `client.ts` is the page side; it falls back to the main thread when workers are unavailable. Stop terminates the worker, and the page reopens its files. |
| `ui/` | `useDatasets` (open files), `Grid` (virtual table), `TreeView`, `StepsPanel`, `ProfileView`, `SqlView`, and the side panels. |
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

## Steps

Steps run in order after Read and Clean, on every row, and the table, Profile, SQL and Download all use the result. A step that cannot run (a formula with a mistake, a missing column) is skipped and its message is shown; the data passes through unchanged. Each step can be switched off, moved, copied, removed, or picked with **Show here** to look at the data at that point.

Cell edits keep working while the steps keep rows one-to-one (filter, sort, formula columns and so on). After a join, group, pivot, unpivot, transpose, explode or unique-values step, cells are read-only because a cell no longer belongs to one source row. Columns made by a step cannot be edited.

Joins and appends use the other file as it is after its own steps, and follow its changes. Empty keys never match. Cross joins and pivots are capped (cells, and 1,000 new columns).

### Formula language

Used by **Keep rows that match** and **New column from a formula**.

- Columns: `price`, or `[unit price]` for names with spaces (`]]` for a `]` inside).
- Text: `"Pune"` (double a quote to include one). Join text with `&`. `+` adds numbers only.
- Maths: `+ - * / %` with exact integers and decimals; division by zero is an error for that row.
- Compare: `= <> != < > <= >=`; text compares exactly, numbers by value.
- Logic: `and`, `or`, `not`, `in (…)`, `not in (…)`, `is null`, `is not null`, `case when … then … else … end`.
- Empty cells: most operations with an empty cell give an empty result, as in SQL. `&` treats empty as "".
- Functions (listed with hints in the panel): `coalesce if_empty null_if is_empty if`, `upper lower title trim squish length left right mid replace contains starts_with ends_with concat split_part pad_left pad_right`, `text number int date to_date`, `abs round floor ceil sqrt power mod ln log10 exp sign least greatest`, `year month day weekday hour minute second add_days add_months days_between today`.

Limits: 10,000 characters and 120 levels of nesting. Find and replace patterns are checked before use: no back-references, no nested repeats, 300 characters at most, and cells over 100,000 characters are skipped.

## Recipes

**Save recipe** (Steps panel) writes the Clean settings and every step to a JSON file:

```json
{ "freetool": "data-recipe", "v": 1, "name": "orders steps", "columns": ["id", "city", "amount"], "clean": { "trim": true, … }, "steps": [ { "op": "filter", "expr": "amount > 100" }, … ] }
```

Joins and appends name the other file by its file name; on loading, an open file with that name is used. **Load recipe** checks the version and rebuilds every field from scratch: unknown step types, wrong types and extra keys are refused or dropped, strings and lists are capped, at most 300 steps and 2 MB. It then compares `columns` with the file and names the missing ones. Steps that need a missing column are skipped and say why.

A recipe can be used in Studio (Steps panel), in Quick mode for every file, and in the Pipeline Builder's Data Converter node.

**Steps as code** shows DuckDB SQL or pandas for the steps. Only steps whose result is the same are translated: choosing, renaming, filters and formula columns made of columns, literals, `+ - *`, comparisons, `and`/`or`/`not`, `in`, `is null`, `case` (SQL) and a few functions, plus sort, unique values, group with count/sum/min/max, first N rows, and (pandas) duplicates without ignoring case. Division, dates, and most functions differ in rounding or meaning, so the code stops before the first step it cannot translate and says so. The SQL output is checked by running it in DuckDB against the engine's own result, and the pandas output by running it in pandas.

## Quick mode

Files are converted two at a time in separate workers (one at a time with 4 GB of memory or less), each read again from its original bytes, so a big file does not hold up the rest. Choose the steps to apply: each file's own, one file's for all, or a loaded recipe. Files with cell edits, or with steps that join other files, are written from the main worker so nothing is lost. Each file shows its result, its notes and any skipped steps; **Try … again** reruns only the failed files, and Stop ends every worker.

## Database export

SQL export writes PostgreSQL, MySQL or SQLite. Nothing is ever run against a database.

| | PostgreSQL | MySQL | SQLite |
| --- | --- | --- | --- |
| Identifiers | `"name"` | `` `name` `` | `"name"` |
| Text | `'it''s'` | `'it\'s'`, backslash escaped | `'it''s'` |
| Binary | `'\x00ff'` | `X'00ff'` | `X'00ff'` |
| Long decimals, huge integers | NUMERIC | DECIMAL up to 65 digits, else text | text (noted), to keep every digit |
| Time zones | TIMESTAMP WITH TIME ZONE | UTC in DATETIME(6) (noted) | ISO text |
| NaN, infinity | kept | NULL (noted) | NULL (noted) |

Options: table name, primary key (left out with a note when the column has empty or repeated values), NOT NULL for columns with no empty cells, CREATE TABLE on or off, rows per INSERT, and for PostgreSQL a `COPY … FROM STDIN` script (CSV, with empty text quoted so it stays apart from NULL). Nanoseconds are cut to microseconds with a note. NUL characters are removed. PostgreSQL and SQLite scripts were run in PGlite and sqlite3 and every value came back exact.

## Hand-offs

Through `lib/handoff` (IndexedDB on this device, 30 minutes, 64 MB of text at most):
- **Data Visualizer:** the table as CSV.
- **SQL Playground:** a PostgreSQL script, opened as a new tab. It runs only when the person presses Run.
- **JSON Formatter:** the table as JSON.
- **From OCR:** "Open as table" sends the recognised text, with gaps of two or more spaces as column breaks, to review here. Table layout is not guaranteed; check the columns.

## Pipeline Builder

The Data Converter node reads CSV, TSV, JSON, YAML or XML text from its input, runs an optional recipe, and writes CSV, TSV, JSON, JSON Lines, YAML, XML, Markdown, HTML or SQL. Skipped steps are mentioned at the end of the output.

## SQL

The SQL view runs DuckDB-WASM 1.32.0 (single-thread build) inside the Data Converter's worker. It is fetched from `/wasm/duckdb/` the first time someone runs a query. Each open file is a table named after the file, as it is after Clean and Steps.

Before any query the engine runs `SET autoinstall_known_extensions=false`, `SET autoload_known_extensions=false`, `SET enable_external_access=false` and then `SET lock_configuration=true`. Queries therefore cannot read local paths or URLs, use `COPY`, `ATTACH`, install or load extensions, or undo those settings. The browser test checks each of these. Stop ends the worker, and with it any running query.

Results show the first 200 rows. **Open result as a file** adds the full result as a new file, ready to look through, profile or download in any format.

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
- **Formulas:** our own parser and evaluator. There is no `eval` or `new Function`, function names are looked up in a null-prototype table with `Object.hasOwn`, and length and depth are capped.
- **Regular expressions:** checked for catastrophic patterns before use (see Steps).
- **SQL:** DuckDB is locked down before the first query (see SQL).
- **JSON Schema and templates:** parsed with limits and rebuilt field by field; unknown keys are dropped.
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
