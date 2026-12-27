# Diff Checker: comparison studio, implementation checklist

Route stays `/diff-checker/`. Everything runs in the browser. Engines live in `src/lib/compare/` (no React, tested in Node with `npm run test:diff-checker`); the page is in `src/tools/diff-checker/`.

## Reused, not re-added

| Need | Existing piece |
| --- | --- |
| Line, word, character, sentence diff; patches | `diff` 8.0.4 (BSD-3-Clause), already a dependency |
| JSON structure diff, JSON Patch, Merge Patch | `src/lib/devdata/compare/diff.ts` (JSON Studio) |
| JSON parsing with error positions | `src/lib/devdata/json/parse.ts` |
| YAML, XML safe parsing | `yaml` 2.9.1, `src/lib/devdata/xml` (entities refused) |
| Code formatting, JS/TS parsing for functions | `prettier` 3.10.3 standalone and its babel/typescript parsers |
| Code editor with diff view | Monaco through `@monaco-editor/react` (already used by SQL Playground and JSON Studio) |
| CSV, Excel, ODS | `papaparse`, SheetJS CE 0.20.3 (formulas read with `cellFormula`) |
| ZIP | `fflate` with our own limits |
| PDF text and rendering | `pdfjs-dist` 5.6 |
| Word files | the Word to PDF engine's own DOCX reader |
| PDF reports | the Word to PDF engine (Markdown to PDF with embedded fonts) |
| OCR | `tesseract.js` 7, as the OCR tool uses it |
| HTML parsing | `parse5` 8.1 |
| Hashes | Web Crypto SHA-256 |
| Virtual lists | `@tanstack/react-virtual` |
| Local storage | IndexedDB |

## Checklist

- [x] Engines: text and rules, code, JSON, XML/YAML, tables, PDF text, DOCX, images, HTML, logs, folders, binary, three-way merge, batch, summary, reports, detection, history
- [x] Large-input line diff (unique-line anchors), so 1M-line texts compare in under a second
- [x] Worker for heavy text, image and PDF work, with cancel
- [x] Workspace UI: modes, inputs (type, paste, drop, files, folders, ZIP), mode recommendation, keep input when switching
- [x] Text views: side by side, unified, inline; folding, context, moves, find, next/previous, fullscreen, swap, text size, tab width, wrap, encoding and line endings
- [x] Minimap (Monaco view only; the fast line list has none)
- [x] Mode views: code (Monaco diff), JSON/XML/YAML changes, table grid, PDF, Word, image (all ten modes), HTML, logs, folders, hex, merge, batch
- [x] Summary panel, reports and exports, hand-offs to other tools
- [x] History (opt-in) and presets
- [x] Notes on changes (in reports and projects) and saved projects with .diffproj export and import
- [x] SEO text, FAQ, registry
- [x] Tests, benchmarks, browser checks, README, licences
