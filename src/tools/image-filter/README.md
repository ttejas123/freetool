# Image Filter v2: Phase 1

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
    pipeline.ts          original → adjustments → filter layers (mixed by amount); cached renderer
    filters/*.ts         one file per group (basic, cinematic, retro, color, artistic, pencil,
                         print, pixel, glitch, blur, distort, texture)
  worker/
    render.worker.ts     renders preview / full size / thumbnails off the main thread
    client.ts            request bookkeeping, newest-wins delivery, automatic main-thread fallback
    protocol.ts          message types
  ui/
    FilterBrowser.tsx    search, group chips, live thumbnails (scrolling row on phones)
    controls.tsx         filter settings, adjust sliders, histogram, curves, levels, balance, gradient map
    Viewport.tsx         zoom, pan, pinch, fit, 100 %, full screen, compare modes
  __tests__/filters.test.ts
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
| `thumb` | 200 px | filter thumbnails, streamed one at a time |

How requests are handled:
- Requests queued behind a slow render are dropped, and only the newest is rendered. The client delivers every result that is newer than the last one shown, so a slider dragged non-stop still updates.
- The adjusted photo is cached. Changing only the filter's settings does not redo the adjustments.
- If the worker can't start or crashes, the client switches to the main thread and replays the sources.

## From the Colour Palette tool

A palette sent from Colour Palette (Open in another tool, see `src/lib/handoff`) turns on the gradient map with the palette from dark to light. A picture sent with it opens as if uploaded. The hand-off stays in this browser and is read once.

## Licences

Phase 1 adds **no new dependencies**. All processing is original code in this folder. The UI uses packages the site already has:
- React and Next.js: MIT;
- lucide-react: ISC.

No GPL, AGPL or paid components. No models.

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

## Known limitations (Phase 1)

- **One filter at a time.** The pipeline already takes a list of layers; stacking, blend modes and masks come in Phase 2.
- **CPU only.** Every filter runs on the CPU in a worker; WebGL/WebGPU backends are a later performance step. Spin blur, impressionist, surface blur and zoom blur feel slow on large previews.
- **Adjustments come before the filter.** A gradient map followed by a black-ink filter (e.g. Halftone) mostly disappears. Phase 2 layer order will make this controllable.
- **Export size limit.** Exports cap at 8192 px on the long side and 36 MP, to stay within browser memory.
- **Format support:**
  - AVIF is offered only when the browser can encode it (not Chrome's canvas today; Safari and Firefox vary);
  - JPG, WEBP and AVIF use quality 0.92;
  - GIF and WebM are not offered, because all filters are still images.
- **Text and stickers** are drawn on top after the filter and are not filtered themselves.
