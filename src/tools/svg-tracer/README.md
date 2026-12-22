# SVG Tracer

A browser-based vectorization studio at `/svg-tracer/`. It runs in the site's editor shell (`components/tools/Editor`) and is lazy-loaded from `toolRegistry.ts`. Everything happens on the user's device; nothing is uploaded.

## Layout

```
core/        pure TypeScript, no DOM: runs in the worker, on the page and in Node tests
  types.ts        Raster, Preprocess, TraceSettings, TraceLayer, TraceResult
  formats.ts      format detection from file bytes, header sizes, file and pixel limits
  xml.ts          strict XML reader/writer (no DOCTYPE, no custom entities)
  sanitize.ts     allow-list SVG sanitiser, SVG size
  color.ts        hex / RGB / HSL, perceptual distance
  preprocess.ts   crop, rotate, flip, resize, tone, median, blur, sharpen, posterize, edges, alpha, background removal
  quantize.ts     k-means colour reduction, Otsu / fixed / adaptive threshold, colour merging, majority filter
  geometry.ts     contour following, RDP simplification, corner detection, Bézier fitting (Schneider), path data
  morphology.ts   gap closing, Zhang–Suen thinning, skeleton → polylines
  trace.ts        the four engines: regions, outline, centerline, pixel
  modes.ts        the 15 modes, ranges, validation, which settings apply to which engine
  analyze.ts      measurements and rules behind "Automatic settings"
  document.ts     editable layers, SVG output, palette operations and exports
worker/      trace.worker.ts (Web Worker), client.ts (page side: cancel = restart), run.ts (shared job), protocol.ts
io/          decode.ts (file / URL import, browser only), samples.ts (sample images drawn on a canvas)
ui/          Viewport (zoom, pan, compare), panels, controls
__tests__/   Node tests (npm run test:svg-tracer)
```

### Data flow

1. **Import** (`io/decode.ts`). The format is read from the first bytes (`core/formats.ts`). Oversized files and images over 50 megapixels are refused before decoding. The image is decoded with `createImageBitmap`, and the working copy is capped at 4096 px. SVG files are sanitised, then drawn as an image.
2. **Worker** (`worker/`). The page sends the source raster once, then `{preprocess, settings}` for each run. The worker caches the prepared image, so changing only trace settings skips preprocessing. It reports progress and returns the prepared image (for comparison), the source palette and the trace result. A new run or Cancel terminates the worker and starts a fresh one, because a busy worker can't be interrupted any other way. Where workers are unavailable, the same code runs on the page.
3. **Tracing** (`core/trace.ts`). Work is capped at 4 megapixels whatever the Detail setting is.
4. **Document** (`core/document.ts`). Layers are wrapped with colour, opacity, hidden and locked state. When the image is traced again, edits carry over to layers with the same traced colour. The SVG is built from this document.
5. **Display**. The vector is shown through `<img>` with a blob URL, so SVG markup never runs on the page. The outline and node views draw the tracer's own numeric path data in an inline `<svg>`.

## Engines and modes

| Engine | Algorithm | Used by |
|---|---|---|
| regions | colour reduction → masks per colour (stacked or cut-out) → contour following → corner detection + Bézier fit, or RDP polygons | Logo, Icon, Full colour, Black & white, Grayscale, Silhouette, Signature, Pencil sketch, Photo, Posterized, Artistic |
| outline | binarize → gap closing → contours → curves, as strokes | Outline |
| centerline | binarize → gap closing → Zhang–Suen thinning → skeleton graph walk → curves, as strokes with automatic width | Centerline, Technical drawing |
| pixel | exact colours (nearest-neighbour scaling) → exact pixel-edge polygons, `shape-rendering="crispEdges"` | Pixel art |

Each mode in `core/modes.ts` is a full settings set plus the preprocessing it needs (for example, Signature uses an adaptive threshold with a 41 px window and leaves out the background; Artistic blurs first and fits loosely). A test checks that no two modes are identical. `unsupported()` returns, for each setting, the reason it doesn't apply to the current engine; the panels disable that control and show the reason.

## From the Colour Palette tool

A picture sent from Colour Palette (Open in another tool, see `src/lib/handoff`) is traced, and the palette goes onto the first trace with `applyPalette`, darkest to darkest. Later traces keep those colours, as with any colour edit. The hand-off stays in this browser and is read once.

## Dependencies and licences

**No new dependencies.** The engines evaluated:

| Option | Licence | Decision |
|---|---|---|
| Potrace (and ports such as potrace-js) | GPL-2.0 | Not used. GPL code in the site bundle would oblige releasing the site's source under the GPL. The same ideas (contours, corner detection, Bézier fitting) are implemented independently from the published algorithms. |
| VTracer (Rust/WASM) | MIT | Not used for now. It needs a WASM build step and loader; the in-house colour engine covers the same stacked-layer approach. It can be added behind the same `traceRaster` interface if needed. |
| ImageTracerJS | Unlicense | Not used. Its approach (layered colour tracing) is matched here, plus centerline, adaptive threshold, curve fitting and pixel modes. |
| SVGO | MIT | Phase 2 (optimization panel), lazy-loaded. |
| Paper.js | MIT | Phase 3 candidate for Boolean operations; will be evaluated against bundle size. |
| JSZip | MIT | Already installed; Phase 2 for ZIP export and batch download. |
| Tesseract.js | Apache-2.0 | Already installed; Phase 4 for optional OCR. |

Shared pieces reused from the site: `Editor` (now with a `fill` option for full-stage canvases), `RangeField` (moved from the Pattern Generator into `components/tools`), `useStoredState` (moved into `hooks/`), `useFilePaste`, and the Studio controls.

## Security

- The format comes from the file's bytes, not its name or MIME type. There are limits on file size (40 MB), decoded pixels (50 MP), working size (4096 px) and traced pixels (4 MP).
- SVG input goes through a strict XML parser. DOCTYPE and custom entities are rejected, and so are more than 200,000 elements or nesting deeper than 256.
- Rebuilding from the allow-list drops scripts, `foreignObject`, event handlers, `javascript:` URLs, external `href`s, external `url()` and `@import`. Links become groups.
- SVG is only ever rendered through `<img>`. The code uses no `eval` and no `innerHTML` with user data.
- Settings, presets and preferences read from localStorage are validated field by field (`normalizeSettings`, `normalizePreprocess`).
- Web addresses are fetched with `credentials: 'omit'` and `no-referrer`. CORS failures are explained to the user, not worked around.

## Storage

Kept in localStorage (lightweight):

- `freetool:svg-tracer:settings`: the last tracing settings
- `freetool:svg-tracer:presets`: up to 50 named presets
- `freetool:svg-tracer:prefs`: view mode, background, overlay opacity and comparison reference

Images are not stored. Project storage in IndexedDB is Phase 3.

## Tests

`npm run test:svg-tracer` uses Node's built-in test runner. The script transpiles `core/`, `worker/run.ts` and `__tests__/` with the project's TypeScript into a temp folder. Test images are drawn in code (`__tests__/fixtures.ts`): logo, transparent icon, signature, line art, pixel art, a noisy "photo", and a ring for holes.

Covered:

- format detection and decompression-bomb refusal
- XML errors with line and column, and malicious SVG input
- each preprocessing step, and the source never being mutated
- interior holes and transparency
- colour accuracy, curve-fit accuracy and sharp corners
- exact pixel art, centerline width and line count
- the complexity cap, and stacked vs cut-out layering
- all 15 modes, and the unsupported-setting reasons
- automatic analysis
- palette operations, locks and edits carrying over
- validation of stored data, and the pixel budget for large images

Browser behaviour was checked by a headless-Chrome walkthrough:

- empty state, samples and the bad-file error
- every view, wheel zoom, 1:1 and fit
- recolour with undo and redo, grayscale, download
- adjustments, malicious SVG import, cancel, and phone layout

## Status

### Phase 1 (done)

- **Import:** drop, choose, paste, URL, and 6 samples. Format validation, size limits, and transparency detection. Replace and remove.
- **Preprocessing:** crop, rotate, flip, exposure, brightness, contrast, saturation, grayscale, invert, noise reduction, blur, sharpen, posterize, edge detection, opacity, and background removal (automatic or by colour). Each section has a reset, plus Reset all.
- **Tracing:** 15 modes on 4 engines, Basic and Advanced settings with a reason for each unsupported control, automatic settings with reasons, Reset, and saved presets.
- **Workspace:**
  - Views: vector, original, slider, side by side (synced), overlay with opacity, outline, and nodes.
  - Navigation: wheel and pinch zoom, pan, fit, 1:1, keyboard, and full screen.
  - Backgrounds: checks, white, black, or a custom colour.
  - Progress and cancel.
- **Colours:**
  - Source palette, and traced palette with path counts.
  - Editing: HEX, RGB, HSL, opacity, hide, lock, reorder, and remove.
  - Tools: merge similar, grayscale, random, 8 palettes, restore, and undo/redo.
  - Export as HEX, CSS variables or JSON.
- **Output:** Download SVG and copy code (only the visible layers).

### Phase 2 (next)

- layer panel
- SVGO optimization with before/after statistics
- source editor
- PNG, JPEG, WebP, ICO and PDF exports, plus developer formats (JSX, TSX, Vue, data URI, CSS)
- batch conversion with a bounded queue and ZIP download

### Phase 3

- object and node editing
- drawing tools and Boolean operations
- project save and load (IndexedDB), and full-project undo

### Phase 4

- OCR
- tool integrations (Pattern Generator, favicon, Image Filter)
- low-resolution preview passes
- final audit

## Known limitations

- Photos produce many small shapes. The Photo mode shows a warning, and the status bar warns when the output passes 150,000 nodes.
- Cut-out layering can show hairline gaps between colours when anti-aliased; stacked layering (the default) avoids this.
- TIFF opens only where the browser decodes it (Safari). Animated GIFs use their first frame.
- URL import depends on the other site allowing CORS.
- Undo covers colour edits made since the last trace, because a new trace replaces the geometry. Colour edits themselves carry over to matching colours.
- Tracing is cancelled by restarting the worker, so the source image is sent to the worker again; for a 4096 px image this costs a few tens of milliseconds.
