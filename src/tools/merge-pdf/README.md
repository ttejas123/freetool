# Merge PDF

Route: `/merge-pdf/`. Combines PDFs and images into one PDF entirely in the browser. Nothing is uploaded.

## Features

1. **Page management.** Thumbnails drawn on demand (IntersectionObserver, two at a time, blob-URL cache). Multi-select (click, Shift-click, Ctrl/⌘-click, all/odd/even/invert). Drag to move with a drop indicator and auto-scroll, or Alt+←/→. Turn, duplicate, delete, blank pages (same size, A4, Letter). Undo/redo.
2. **Merging.** One after another or interleaved (with "Last page first" for reverse-order back scans). Per file: all, odd, even or a range (`1-3, 5, 8-`). Natural name sort A–Z / Z–A. Images (any format the browser decodes; EXIF-rotated JPEGs are made upright) become pages at A4, Letter or their own size, with a margin.
3. **Stamps.** Header, footer and page numbers (six formats incl. roman), with position, start number, skip cover/contents, page ranges, distance from edge and font (14 standard fonts or an uploaded TTF/OTF). Text or image watermarks with position, angle, opacity, tiling and "behind the content". Rotation-aware: stamps sit upright on turned pages.
4. **Structure.** Sections (one per file by default, editable), section bookmarks, files' own bookmarks and internal links kept when their target pages are kept, a clickable contents page with dot leaders, separator pages, a cover with title, subtitle, author, date, colours and logo.
5. **Live preview while editing.** The Header, Watermark, Contents and Output tabs open a large preview of one page, rebuilt about 0.3–0.6 s after each change by the same engine that makes the final file, so headers, numbers, watermarks, logos, the cover and the contents page look exactly as they will. A Pages / Preview switch flips between it and the grid; arrows step through every page, and opening it with a page selected shows that page. Preview mode (`job.preview`) lays out the whole document but only copies the pages in view (the rest are blank stand-ins, removed before saving), so a 300-page file previews as fast as a short one. It runs in a long-lived worker that keeps each file after the first send. Pages of encrypted files are drawn the first time they're shown and reused by the final build.
6. **Output.** File name, document info, object streams, image recompression (JPEG at a chosen quality and max side; only RGB/grey 8-bit DCT/Flate images, only if smaller), AES-256 password protection with print/copy/edit permissions, and a full preview with the real file size before download.

## Architecture

| Folder | What |
| --- | --- |
| `engine/` | Pure TypeScript: page planning (`order.ts`), stamps (`stamp.ts`), links and bookmarks (`links.ts`), image recompression (`compress.ts`), AES-256 encryption (`encrypt.ts`), the build (`build.ts`). Runs in a worker or in Node tests. |
| `worker/` | `build.worker.ts` runs `buildPdf` off the main thread with an OffscreenCanvas JPEG codec. `client.ts` creates one worker per build, transfers buffers only after the worker reports ready, supports cancelling, and falls back to the main thread if workers fail. |
| `ui/` | PDF.js loading, thumbnails and rasterising (`pdf.ts`), the page grid, the preview and the panels. |

PDF.js is loaded from `pdfjs-dist/build/pdf.min.mjs` because webpack cannot wrap the unminified `pdf.mjs` bundle ("Object.defineProperty called on non-object"). Its worker is self-hosted from the bundle, so nothing is fetched from a CDN. pdf-lib and PDF.js are only loaded on first use; fontkit only when a custom font is chosen.

## Licences (checked against installed `package.json` files)

| Package | Version | Licence | Use |
| --- | --- | --- | --- |
| pdf-lib | 1.17.1 | MIT | Merging, drawing, metadata, saving |
| pdfjs-dist | 5.6.205 | Apache-2.0 | Opening (incl. password-protected) files, thumbnails, preview |
| @pdf-lib/fontkit | 1.1.1 (exact) | MIT | Custom font embedding and subsetting |
| @pdf-lib/standard-fonts, @pdf-lib/upng | 1.0.0, 1.0.1 | MIT | pdf-lib dependencies |
| pako | 1.0.11 / 2.1.0 | MIT AND Zlib | Deflate (pdf-lib, fontkit) |
| tslib | 2.8.1 | 0BSD | pdf-lib dependency |

No GPL, AGPL, commercial SDK or paid API. Encryption uses WebCrypto (AES-CBC, SHA-256/384/512); there's no extra dependency.

## Tests

- `npm run test:merge-pdf`: 18 Node tests (incl. preview pages matching the full build page for page) (fixtures made with pdf-lib, read back with PDF.js): ranges, interleaving, rotation, mixed sizes, links and bookmarks, stamps on rotated pages, TOC, cover, image pages, compression, metadata, encryption (right/owner/wrong passwords, permissions), 600 pages.
- Browser (Playwright, Chromium): rotated, mixed-size and AES-encrypted inputs plus a JPEG; wrong/right password; thumbnails; turn, duplicate, delete, blank, drag, Alt+arrows, undo/redo; interleave; ranges and range errors; name sort; header, numbers, watermark, contents, cover; password-protected output read back with PDF.js (page count, text, bookmarks, metadata, rotation, page size); 303-page merge with preserved bookmarks; 390 px mobile with no sideways scroll.

## Benchmarks (MacBook, Chromium)

| Job | Time |
| --- | --- |
| 303 pages from 3 files, with page numbers | 0.85 s from click to preview |
| 10 pages incl. 2 encrypted (rasterised at 150 DPI), header, numbers, watermark, cover, contents, AES-256 | 1.8 s |
| 600 pages with numbers (Node, engine only) | 0.25–0.42 s |
| Live preview update on a 300-page file (incl. 220 ms pause after typing) | 0.40–0.47 s |

## Limitations (stated in the UI where they matter)

- **Encrypted input:** pdf-lib cannot decrypt, so pages of password-protected files are added as 150 DPI images (no selectable text or links). The Files panel says so.
- **Password output:** AES-256 (PDF 2.0 / Acrobat X+). Very old readers cannot open it. Permissions are honoured by most but not all apps; the Output panel says so. Object streams are turned off when encrypting.
- **Image compression:** only 8-bit RGB/grey JPEG and Flate images without soft masks; CMYK, indexed, 16-bit, JBIG2/JPX and masked images are left as they are. Output is RGB JPEG. Needs OffscreenCanvas in workers; otherwise the panel warns and images are kept.
- **Not carried over:** the files' form dictionaries (AcroForm), so form fields keep their look but may no longer be fillable; document-level JavaScript; attachments; the original files' metadata; tagged-PDF structure.
- **Standard fonts** only cover Windows-1252 characters; the panel warns about unsupported characters and offers uploading a font.
