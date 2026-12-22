# Image Filter v2

## Phase 2: filter stack, blend modes, masks, presets

- **Non-destructive stack.** Every filter is a layer with its own intensity, opacity, blend mode, visibility and mask. Layers can be dragged into a new order (mouse, pen or touch, or arrow keys on the grip), duplicated, hidden and deleted. The original photo never changes, and undo/redo covers every step: adding, reordering, settings, blend, masks and presets.
- **Blend modes.** Normal, multiply, screen, overlay, soft light, hard light, difference, darken and lighten. All are separable W3C Compositing Level 1 formulas, computed through 256×256 lookup tables.
- **Masks.** Each layer can have:
  - an area: the whole photo, a box, an oval, a radial gradient (with a solid centre), a linear gradient, a clicked polygon, a colour range (OKLab distance with a soft edge), or the subject;
  - brush strokes that paint the effect in or erase it, with size, hard edge and strength;
  - edge controls: invert, grow/shrink, soft edge (feather) and overall strength.

  The subject comes from the Background Remover's model (U²-Netp, Apache-2.0, run on the device). It uses the same shared helper as Colour Palette (`color-palette/ui/subject.ts`), sent once to the worker.

  The tint on the photo is built by the same `buildMask` as the render, at 420 px, so it shows exactly what the layer changes.
- **Presets.** There are 56 curated looks, 7 each for portrait, landscape, food, product, buildings, vintage, cinematic and social. The panel also has:
  - live thumbnails of your own photo, rendered in the worker only while the Presets tab is open, visible group first;
  - search, group chips and favourites;
  - a random look, made from a seeded generator so a seed always gives the same look;
  - your own named presets, saved in this browser's localStorage (key `ft-image-filter-presets-v1`), deletable one by one or all at once;
  - JSON import and export.

  Presets are plain `{ adjust, layers }` data, applied with the same pipeline as the editor. Imported files are validated field by field: unknown filters and parameters are dropped, numbers are clamped, colours must be `#rrggbb`, and file size, preset count, layer count and stroke count are all capped.

### How a layer renders

```
cur = adjusted photo
for each visible layer, bottom to top:
  filtered = filter(cur) mixed with cur by intensity
  cur      = cur + (blend(cur, filtered) − cur) × opacity × mask
```

A layer at 100 % opacity, in normal mode and with no mask is just `filtered` (no extra pass).

The worker's cached renderer keeps:
- the adjusted base;
- the result after each layer (up to 12), keyed by the layers below and the layer itself, so editing the top layer does not re-run the ones under it;
- the built masks.

A test checks that the cache always matches a fresh render through edits, hides, reorders and adjustment changes.

### Phase 2 benchmarks

Apple M4, 1600×1200 (preview size), median of 5:

| Step | Time |
| --- | --- |
| composite, normal, 60 % | 12 ms |
| composite, soft light with a mask | 20 ms |
| radial mask | 17 ms |
| polygon mask, feathered 20 | 27 ms |
| colour mask | 52 ms |
| 10 brush strokes | 141 ms (built once, then cached) |
| grow/shrink by 20 | 36 ms (van Herk/Gil-Werman, independent of radius; was 219 ms) |
| 3 layers (sepia, vignette multiply 70 %, grain with a feathered radial mask), from scratch | 161 ms |
| the same, editing only the top layer (cached) | 52 ms |

### Phase 2 tests

`__tests__/stack.test.ts` (10 tests) checks:
- the blend formulas against the W3C definitions;
- compositing with opacity and masks, without touching the inputs;
- every mask shape's coverage, including colour and subject (no subject yet means nothing is selected);
- brushes paint and erase at the right strength, and invert, feather and opacity work;
- grow/shrink matches a brute-force dilation and erosion for radii 1–30;
- layer order, hiding, opacity, masks and inverted masks;
- the cached renderer equals a fresh render;
- all 56 presets use real filters and real parameters, change the photo, and are all different;
- custom presets survive an export/import round trip pixel for pixel, and bad files are cleaned or rejected;
- random looks repeat for a seed and are valid.

The browser check (Chrome, 1440 and 390 px) drives the real page:
- stacking and blend (multiply only darkens);
- a box mask drawn by dragging, and inverting it;
- undo and redo;
- hide, drag reorder, arrow-key reorder, duplicate and delete;
- brush paint-in and the colour mask;
- preset thumbnails (56), applying Noir, favourites, save, localStorage, export, delete, import and random;
- the subject mask (found in about 4 s with the model cached);
- a full-size 2400×1800 download;
- no sideways scroll and no console errors.

## Phase 1

Phase 1 adds:
- 127 photo filters in 12 groups;
- pro adjustments: light, colour and detail, plus curves, levels, colour balance and gradient map;
- a zoom/pan preview with before/after comparison;
- the existing text, stickers, undo/redo and export, kept.

Everything runs in the browser. Photos are never uploaded.

## Layout

```
image-filter/
  index.tsx              page: state, history, export, Editor wiring
  engine/                pure TypeScript on RGBA buffers (runs in worker, main thread and Node tests)
    types.ts             Img, FilterDef, ParamDef, categories
    util.ts              blur, sampling, warp, noise, dithering, Voronoi, drawing helpers
    define.ts            small helpers to declare filters and params
    registry.ts          central registry: FILTERS, getFilter, paramsFor, searchFilters
    adjust.ts            light/colour/detail sliders, curves, levels, balance, gradient map, histogram
    pipeline.ts          original → adjustments → layer stack (intensity, opacity, blend, mask); cached renderer
    blend.ts             the nine blend modes and compositing
    mask.ts              mask shapes, brush strokes, grow/shrink, feather
    presets.ts           56 curated presets, validation, import/export, random looks
    filters/*.ts         one file per group (basic, cinematic, retro, color, artistic, pencil,
                         print, pixel, glitch, blur, distort, texture)
  worker/
    render.worker.ts     renders preview / full size / thumbnails off the main thread
    client.ts            request bookkeeping, newest-wins delivery, automatic main-thread fallback
    protocol.ts          message types
  ui/
    FilterBrowser.tsx    search, group chips, live thumbnails (scrolling row on phones)
    Layers.tsx           the stack: reorder, hide, duplicate, delete; opacity and blend
    Masks.tsx            mask panel, and the overlay that draws areas, strokes and the tint
    Presets.tsx          presets panel and its localStorage store
    controls.tsx         filter settings, adjust sliders, histogram, curves, levels, balance, gradient map
    Viewport.tsx         zoom, pan, pinch, fit, 100 %, full screen, compare modes
  __tests__/filters.test.ts, stack.test.ts
```

### Filter registry

Each filter is a `FilterDef`. It has:
- an id, name, category and description;
- typed `params` (range, colour, select or toggle), each with a default and an optional hint;
- `backend: 'cpu'`;
- `apply(img, params, ctx)`.

The page builds its controls from `params`, so it never needs filter-specific UI code.

**Sizes scale with the photo.** Parameters marked "px" mean pixels on a 1000 px photo. Filters multiply them by `ctx.unit` (= long edge ÷ 1000). This keeps the 1600 px preview, the 200 px thumbnails and the full-size export looking the same, and a test checks it.

**Results repeat.** Randomness comes from `ctx.seed` plus hash functions, so the same settings always give the same picture.

### Rendering

The work is split across three worker channels:

| Channel | Source size | Used for |
| --- | --- | --- |
| `preview` | ≤ 1600 px | live editing |
| `full` | ≤ 8192 px and ≤ 36 MP | zooming past the preview resolution, and download |
| `thumb` | 200 px | filter and preset thumbnails, streamed one at a time (separate lanes, each cancels its own old batch) |

How requests are handled:
- Requests queued behind a slow render are dropped, and only the newest is rendered. The client delivers every result that is newer than the last one shown, so a slider dragged non-stop still updates.
- The adjusted photo is cached. Changing only the filter's settings does not redo the adjustments.
- If the worker can't start or crashes, the client switches to the main thread and replays the sources.

## From the Colour Palette tool

A palette sent from Colour Palette (Open in another tool, see `src/lib/handoff`) turns on the gradient map with the palette from dark to light. A picture sent with it opens as if uploaded. The hand-off stays in this browser and is read once.

## Licences

Phases 1 and 2 add **no new dependencies**. All processing is original code in this folder. The subject mask reuses the Background Remover's existing model and runtime (U²-Netp, Apache-2.0; onnxruntime-web 1.21.0, MIT). The UI uses packages the site already has:
- React and Next.js: MIT;
- lucide-react: ISC.

No GPL, AGPL or paid components.

## Tests

`npm run test:image-filter` uses Node's built-in test runner with no extra packages. On a synthetic 360×270 photo it checks that:

- the registry has 127 filters with unique ids and names, at least 8 per group, valid defaults and complete descriptions;
- every filter changes the photo, keeps its size, repeats exactly, and never modifies the source;
- every slider, switch, choice and colour of every filter visibly changes the result (min, middle and max are compared, so angle sliders where 0° = 360° count);
- every filter differs from every other one (all 8001 pairs);
- size-based filters look the same at 1× and 2× size;
- search and `paramsFor` (defaults, wrong types dropped) behave;
- all 16 adjustment sliders, curves, levels, colour balance and gradient map have an effect; exposure brightens, warmth adds red and removes blue, and saturation −100 is grey;
- the curve table is monotone and the S-curve adds contrast; levels tables hit their end points;
- the pipeline's amount mixes linearly.

The UI was checked in Chrome at 1440 and 390 px:
- search, filter settings, undo, adjust, curves preset and gradient map all work;
- 100 % zoom switches to the full-resolution render (2400×1800 canvas);
- the before/after slider and side by side display correctly;
- PNG, JPG and WEBP downloads are 2400×1800;
- there is no horizontal overflow and no console errors.

## Benchmarks

Measured on an Apple M4 with Node 25, single thread, every filter at default settings on a 1600×1200 image (preview size):

- median 68 ms; 90th percentile 367 ms;
- fastest: block glitch 3 ms, black & white 5 ms;
- slowest: spin blur 1.2 s, impressionist 1.0 s, surface blur 0.9 s, zoom blur 0.7 s;
- all adjustments together (clarity, sharpen, noise reduction, curves, gradient map): about 0.4 s.

Thumbnails (200 px) take about 1–2 s for all 127 and fill in progressively. Full-size renders scale roughly with pixel count: a 12 MP photo takes about 6× the preview time.

## Known limitations

- **Subject masks need the model.** The first use downloads the 4.6 MB model, which is then cached. Without a connection the first time, a subject mask selects nothing, and the panel says why.
- **Masks are not "smart".** Edge refinement is grow/shrink and feather. There is no hair-level matting beyond what the subject model gives.
- **Polygon masks** are edited by drawing again, not by dragging single points.
- **CPU only.** Every filter runs on the CPU in a worker; WebGL/WebGPU backends are a later performance step. Spin blur, impressionist, surface blur and zoom blur feel slow on large previews.
- **Adjustments come before every layer.** A gradient map followed by a black-ink filter (e.g. Halftone) mostly disappears. Use a layer with a blend mode (multiply, overlay) to keep both.
- **Export size limit.** Exports cap at 8192 px on the long side and 36 MP, to stay within browser memory.
- **Format support:**
  - AVIF is offered only when the browser can encode it (not Chrome's canvas today; Safari and Firefox vary);
  - JPG, WEBP and AVIF use quality 0.92;
  - GIF and WebM are not offered, because all filters are still images.
- **Text and stickers** are drawn on top after the filter and are not filtered themselves.
