# Word to PDF

Route: `/word-to-pdf/`. Turns documents into PDFs with real, selectable text and embedded fonts. Everything runs in the browser: no file, font or picture is uploaded.

## Supported input

| Format | Extensions | Reader |
| --- | --- | --- |
| Word (Office Open XML) | `.docx`, `.docm` (macros ignored), `.dotx` | `engine/docx.ts` |
| OpenDocument text | `.odt` | `engine/odt.ts` |
| Rich Text | `.rtf` | `engine/rtf.ts` |
| Web page | `.html`, `.htm`, `.xhtml` | `engine/html.ts` |
| Markdown (GitHub style) | `.md`, `.markdown` | `engine/read.ts` → marked → `html.ts` |
| Plain text | `.txt` (UTF-8, UTF-16 with BOM, or Windows-1252) | `engine/read.ts` |

Files are recognised by their content, not their name. Old binary Word (`.doc`), PDF, Excel and PowerPoint files are refused with a message saying what to do. `.doc` is **not** supported and is not advertised.

## How it works

```
file ─► worker/convert.worker.ts ─► reader (docx | odt | rtf | html | md | txt) ─► engine/model.ts (Doc)
                                                                                     │
          ui/EditView.tsx ◄── engine/edit.ts (Doc ⇄ HTML) ◄──────────────────────────┤
                                                                                     ▼
                         engine/convert.ts: options, cover, contents, text settings ─► layout.ts (lines, pages, tables)
                                                                                     ▼
                         render.ts (pdf-lib + fontkit) ─► watermark, numbers, bookmarks, metadata,
                         picture compression, AES-256 (shared with Merge PDF) ─► PDF bytes (ZIP for several)
```

- **One persistent Web Worker** (`worker/client.ts`) reads, lays out and writes. If workers are not available the same code runs on the main thread. Cancelling ends the worker; it is started again on the next request and fonts are sent again.
- **Lazy loading.** The page bundle imports only `engine/options.ts` and `engine/formats.ts`. pdf-lib, fontkit, the readers and parse5 load in the worker. The editor (`EditView`, parse5) loads when Edit is opened. fflate loads for ZIP hand-offs.
- **Memory.** Files are read one at a time. The worker keeps each document by version and drops it when it is removed (`forget`). Batch output is written one document at a time and zipped without recompression. Old previews (PDF.js documents, object URLs) are destroyed when replaced.
- **Fonts.** Word fonts are matched to bundled open fonts with the same widths where they exist (Calibri → Carlito, Cambria → Caladea, Arial/Helvetica → Liberation Sans, Times New Roman → Liberation Serif, Courier New → Liberation Mono), plus Noto fonts for other scripts. Fonts are subset. Fonts embedded in a `.docx`/`.odt` are used. People can add `.ttf`/`.otf`/`.ttc` files or allow fonts from their device (Local Font Access API, Chrome and Edge). They stay in the browser.
- **Text shaping.** Arabic, Hebrew (bidi-js for direction), Indic scripts and Thai are shaped by fontkit. Shaped runs carry `/ActualText` so copying gives the right characters.
- **Preview.** Built with the same engine as the download (without compression or encryption), 450 ms after the last change, and drawn with PDF.js.
- **Hand-offs.** "Combine with other PDFs" sends the PDF(s) to Merge PDF. "Read text in this page" sends the page in view, as a PNG, to the OCR tool. Both go through IndexedDB (`src/lib/handoff`); nothing leaves the device.

## Features

- Batch: up to 50 files, 100 MB each. A PDF for each document (ZIP) or one combined PDF with a bookmark per document.
- Editing: text, bold, italic, underline, alignment, headings, lists, tables (insert, add or delete rows and columns), pictures (add, resize, remove), page breaks, header and footer text with `{page}`/`{pages}`, text size, line spacing and space after paragraphs.
- Layout: paper size (document, A3, A4, A5, B5, Letter, Legal), orientation, margins (presets or custom), page numbers (position, format, start, size, colour, skip front pages), cover page, clickable contents page, text or picture watermark (opacity, angle, behind or over the text).
- Output: picture quality presets (High keeps pictures as they are; Balanced and Small recompress large photos to JPEG), page selection (`1-3, 5, 8-`), bookmarks from headings, title/author/subject/keywords, AES-256 password with print/copy/change permissions.

## Known limitations

The PDF is laid out again by this engine. It is close to the original, **not a pixel-perfect copy of Microsoft Word.**

- `.doc` (Word 97–2003 binary) files are not read. Save as `.docx` first.
- Charts are not drawn: a grey “[Chart]” note marks where each was. SmartArt, WordArt and drawn shapes are left out. Embedded objects (for example spreadsheets) show their saved picture when there is one. Text boxes keep their text, as a framed box in the flow.
- Floating pictures and text boxes are placed in the text where they are anchored. Text does not wrap around them.
- Multi-column sections become one column.
- Equations (OMML / MathML) come through as plain text.
- EMF/WMF/TIFF pictures cannot be drawn in the browser and show as grey boxes (reported in the result).
- Comments are not shown. Tracked changes are shown as accepted: insertions are kept, deletions are dropped.
- Line and page breaks can differ from Word's, so page counts can differ. Hyphenation and kerning tables are not applied. Justified text is spaced by word.
- Chinese, Japanese and Korean need a device font or an added font file. Bundling them would add 10–20 MB. Missing characters are reported and show as boxes.
- HTML: no scripts, no external style sheets, no web pictures (only `data:` pictures), and only simple CSS selectors (tag, class, id). Floats, flex and grid layouts are not followed.
- RTF: drawing objects (`\shp`) are skipped. Embedded objects show their saved picture when there is one.
- Fields are shown with their saved results, except page numbers, page counts and page references, which are worked out again.
- Permission limits without a password to open are a request that most readers follow, not a lock.

## Dependencies

All are used on the device, with versions pinned exactly in `package.json`. All are MIT, Apache-2.0 or BSD.

| Package | Version | Licence | Used for |
| --- | --- | --- | --- |
| pdf-lib | 1.17.1 | MIT | Writing PDFs, embedding fonts and pictures |
| @pdf-lib/fontkit | 1.1.1 | MIT | Font parsing, shaping, subsetting (patched in `src/lib/pdf/fontkit.ts`) |
| regenerator-runtime | 0.13.11 | MIT | Needed by fontkit's complex-script shapers |
| bidi-js | 1.1.0 | MIT | Right-to-left text direction (Unicode bidi algorithm) |
| @xmldom/xmldom | 0.8.11 | MIT | XML for `.docx` and `.odt` |
| parse5 | 8.1.1 | MIT | HTML parsing (HTML input, the editor) |
| entities | 9.0.0 | BSD-2-Clause | parse5 dependency |
| marked | 18.4.4 | MIT | Markdown to HTML |
| fflate | 0.8.2 | MIT | Unzipping `.docx`/`.odt`, writing ZIP files |
| pdfjs-dist | 5.6.205 | Apache-2.0 | Preview, page pictures for OCR |
| docx (dev, tests only) | 9.7.1 | MIT | Building test documents |

Evaluated and not used:

- **Mammoth.js** (BSD-2-Clause): the previous engine. It drops page layout, headers, footers, footnote placement and most formatting, and goes through HTML.
- **html2pdf.js** (MIT): the previous renderer. It produces picture-of-page PDFs without selectable text.
- **docx-preview** (Apache-2.0): DOM rendering only. Making a PDF from it needs html2canvas (pictures again) or the print dialog.

### Fonts (in `public/fonts/doc/`)

These are under the **SIL Open Font License 1.1**, not MIT/Apache/BSD. OFL allows commercial use, embedding in PDFs and bundling with software. It forbids selling the fonts on their own. Licence texts are next to the fonts.

| Fonts | Licence |
| --- | --- |
| Liberation Sans / Serif / Mono 2.x | OFL 1.1 |
| Carlito, Caladea | OFL 1.1 |
| Noto Sans Arabic, Armenian, Bengali, Devanagari, Ethiopic, Georgian, Gujarati, Gurmukhi, Hebrew, Kannada, Khmer, Lao, Malayalam, Sinhala, Tamil, Telugu, Thai | OFL 1.1 |

## Tests

`npm run test:word-to-pdf` runs the engine, reader, edit, font-subset and hand-off tests, plus the Merge PDF engine tests it shares code with. They cover complex tables (merged cells, repeated header rows, page splits), embedded fonts, pictures, many languages (Greek, Cyrillic, Vietnamese, Arabic, Hebrew, Hindi, Thai, plus CJK reported as missing), headers and footers, different page sizes and orientations per section, long documents, cover, contents, watermark, numbering, page selection, encryption, and every input format.
