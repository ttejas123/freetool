# Diff Checker

Route: `/diff-checker/`. Compares two versions of almost any file, entirely in the browser.

## Layout

```
src/lib/compare/            engines: plain data in, plain data out; no React; tested in Node
  rules.ts                  ignore rules, presets, safe user regex (length/shape checks + time cap)
  anchored.ts               line diff for large inputs (unique-line anchors, then Myers in the gaps)
  text.ts  code.ts          text and code (language detection, symbols, moved blocks, patches)
  structure.ts              JSON, YAML, XML, TOML, .env by meaning (JSON Patch, Merge Patch)
  table.ts                  CSV/TSV/Excel/ODS: keyed or positional rows, values/formulas/formats
  document.ts               Word blocks and PDF text, page matching, metadata
  html.ts  image.ts  logs.ts  folder.ts  binary.ts  merge.ts  batch.ts
  detect.ts                 mode recommendation from names, magic bytes and text
  summary.ts                deterministic summary (rules, not AI)
  report.ts                 HTML, Markdown, text, JSON, CSV, PDF, ZIP reports
  history.ts                opt-in IndexedDB history
  projects.ts               saved projects, notes, .diffproj export/import
  anchors.ts                the changes notes attach to, per mode
  ops.ts                    op table the worker runs
src/tools/diff-checker/
  index.tsx                 page shell (shared Editor, panel bar on top)
  worker/                   compare.worker.ts and a client with cancel, timeout and main-thread fallback
  ui/                       one view per mode, option panels, raster helpers (pdf.js pages, images)
  samples.ts                built-in samples
  utils.ts                  older helpers still imported by JSON Studio
```

Heavy work (diffs, parsing, PDF text, hashing, pixel maths) runs in a module worker and can be stopped. Page rendering for PDFs and OCR run on the main thread with their own workers.

## Running the tests

```
npm run test:diff-checker                      # all engine tests
ONLY=anchored npm run test:diff-checker        # one file
BENCH=1 ONLY=bench npm run test:diff-checker   # benchmarks (skipped by default)
```

## Benchmarks

Measured on an Apple M4, 16 GB, Node 22, single thread (the worker in a browser is similar or a bit slower):

| Case | Time |
| --- | --- |
| Text, 100k lines, ~2% of lines changed | 67 ms |
| Text, 1M lines (~60 MB), ~2% changed | 0.78 s |
| JSON ~3.6 MB, 50k objects, by position / by `id` | 0.54 s / 0.53 s |
| CSV 100k rows, keyed by `id` / by position | 99 ms / 82 ms |
| Binary 100 MB, ~100 changed bytes, with SHA-256 | 0.38 s |
| Pixels 4 MP (difference + changed regions) | 85 ms |
| SSIM 4 MP | 57 ms |
| Logs, 200k lines each side (parse + compare) | 0.76 s |
| Three-way merge, 100k lines | 0.10 s |

## Safety

- Nothing is uploaded. The Diff Checker sends no analytics events of its own, and file contents are never sent anywhere.
- XML entity declarations are refused (no XXE or entity expansion). YAML uses the core schema with an alias cap.
- User regular expressions are checked for nested quantifiers and length, and matching is time-boxed.
- ZIP reading checks paths (no `..`, absolute paths or control characters), entry count, total and per-entry size, and compression ratio.
- HTML previews are sanitised (scripts, event handlers, `javascript:` URLs, forms and remote resources removed) and shown in `sandbox=""` iframes. HTML reports carry a CSP of `default-src 'none'` and escape all content.
- CSV exports prefix cells starting with `=`, `+`, `-`, `@`, tab or CR so spreadsheets do not run them as formulas. Excel formulas are compared as text and never evaluated.
- Projects are saved only when the person presses Save, stay in this browser, and are checked on import (entry names, sizes, JSON shape).
- History is off by default. When on, file contents are kept only if the user also allows it (up to 2 MB per side), in this browser's IndexedDB.

## Network use

Two optional features download code, never user data:
- the Monaco diff view loads Monaco from jsDelivr when the user picks it;
- OCR downloads the tesseract.js worker and the English model from jsDelivr on first use.

## Known limits

- Files are limited by device memory (input cap 512 MB per file; PDFs are read up to 500 pages; images above 24 MP are scaled down for comparison).
- Excel formulas are not recalculated; values are those saved in the file.
- Word files are read into paragraphs, tables and runs, not rendered as Word would.
- PDF reading order is inferred from text positions; very short pages may show as removed + added instead of moved.
- On large inputs (20k+ lines) the diff matches lines unique to both sides first. The result is always correct, but not always the shortest possible diff.
- Notes attach to changes in text, code, JSON/XML/YAML, tables, folders and logs; in other modes they apply to the whole comparison.
- Projects keep text and file inputs (up to 100 MB in all), but not folders picked from disk (ZIP files are kept) or batch pairs.
