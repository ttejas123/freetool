# Background Remover

A browser-based cut-out studio at `/remove-background/`. It runs in the site's editor shell (`components/tools/Editor`), like the SVG Tracer, and is lazy-loaded from `toolRegistry.ts`. Images never leave the device: only model files are downloaded, verified and cached.

Phases 1 and 2 are done: AI removal, alpha masks, manual refinement and comparison previews (1); background replacement, subject colour, shadows, outlines, canvas sizes and placement, and PNG / JPG / WebP export (2). Phases 3–4 (batch, product studio, projects, integrations) are not built yet, and the UI doesn't advertise them.

## Layout

```
core/        pure TypeScript, no DOM: runs in workers, on the page and in Node tests
  types.ts        Raster, Alpha, Rect, Point, helpers
  filters.ts      box / Gaussian blur, resizing (bilinear, block average, alpha-weighted)
  distance.ts     exact Euclidean distance transform (Felzenszwalb–Huttenlocher)
  regions.ts      connected regions, hole filling, speck removal, keep-largest, bounds
  guided.ts       guided filter (He et al.) and its parameters
  matte.ts        edge colour decontamination, spill suppression, background colour estimate
  refine.ts       the Refine settings and the refinement pipeline
  chroma.ts       chroma key (YCbCr), colour similarity with flood fill, background detection
  edits.ts        edit layer, brush strokes, selections (rect, polygon/lasso, wand, colour)
  history.ts      undo/redo with a memory budget and step merging
  compose.ts      cut-out / mask / overlay / edge rendering, coverage
  design.ts       phase 2: background, shadow, outline, subject colour, canvas layout, flatten for JPG
  presets.ts      engines, the 9 presets, settings validation
  upsample.ts     full-resolution mask (fast guided upsampling) and colour fixes for export
ai/          models.ts (model table, pre/post-processing, SAM transforms), fetchModel.ts (download,
             SHA-256 check, Cache Storage), session.ts (ONNX Runtime sessions, WebGPU → WASM), ort.d.ts
worker/      ai.worker.ts (models), mask.worker.ts (engines, refinement, export), client.ts, protocol.ts
io/          decode.ts (file / URL import), samples.ts (sample images drawn on a canvas)
ui/          Workspace (canvas: zoom, pan, compare, brushes, selections), DesignStage (Design view: drag to
             move, pinch to resize), RemovePanel, DesignPanel, panels
__tests__/   Node tests (npm run test:remove-background)
```

### Data flow

```
engine (AI / click / box / chroma / colours) ─► base mask        (work size, ≤ 2048 px)
   └► refine (mask worker, debounced)          ─► refined mask   (non-destructive)
        └► edit layer (brushes, selections)    ─► final mask     (main thread, dirty rect only)
             └► colour clean-up (mask worker)  ─► preview colours
                  └► export: original file decoded again in the worker, mask upsampled with
                     the fast guided filter, colour fixes carried over, PNG encoded
```

- The working copy is at most 2048 px on its long side (1536 px when `navigator.deviceMemory ≤ 4`). Export decodes the original file again, up to 40 MP (16 MP on low-memory devices); a note explains when it has to scale down.
- Refine distances are in original-image pixels, so a setting gives the same result at any working size.
- Hand edits are stored as `value` and `weight` per pixel: `final = refined·(1−w) + value·w`. Re-running the AI or changing settings keeps them.
- History holds edit patches (only the changed rectangle), settings snapshots, base-mask changes and selections, within 256 MB and 120 steps. Slider drags merge into one step.

## From the Colour Palette tool

A picture sent from Colour Palette (Open in another tool, see `src/lib/handoff`) opens as if uploaded. The palette fills Design → Background swatches, lightest first, and the two lightest colours become the background colours. The Colour Palette tool also uses this tool's AI client (`worker/client.ts`, U²-Netp) to find a picture's subject. The hand-off stays in this browser and is read once.

## Models and licences

All models are Apache-2.0. Revisions are pinned, and size and SHA-256 are checked before use.

| Use | Model | File | Size | Input | Licence |
|---|---|---|---|---|---|
| General, Fast | U²-Netp | BritishWerewolf/U-2-Netp `onnx/model.onnx` | 4.6 MB | 320² | Apache-2.0 |
| General, Balanced | ISNet (DIS), 8-bit | Ko033/isnet-general-use-onnx `onnx/model_quantized.onnx` | 45.9 MB | 1024² | Apache-2.0 |
| General, High | ISNet (DIS), fp16 | same repo, `onnx/model_fp16.onnx` | 88.1 MB | 1024² | Apache-2.0 |
| People | MODNet | Xenova/modnet `onnx/model.onnx` | 25.9 MB | short side 320/512 | Apache-2.0 |
| Click subject | SlimSAM-77 (8-bit encoder + decoder) | Xenova/slimsam-77-uniform | 8.9 + 4.9 MB | 1024² | Apache-2.0 |

Runtime: `onnxruntime-web` 1.21 (MIT). Its `.wasm`/`.mjs` files are copied to `public/wasm/ort/` by `scripts/copy-wasm-assets.mjs` (git-ignored) and served from this site.

Models are downloaded from Hugging Face by default. To self-host, set `NEXT_PUBLIC_BG_MODEL_BASE` to a folder with the same paths (`<repo>/<revision>/<file>` as in `ai/models.ts`). The site sends no Content-Security-Policy today. If one is added, it needs `connect-src` for the model host (`huggingface.co` and `*.hf.co` / `cdn-lfs*.huggingface.co` by default), `worker-src 'self'`, and `'wasm-unsafe-eval'` in `script-src` for WebAssembly.

Rejected:

| Option | Reason |
|---|---|
| `@imgly/background-removal` (+ data) | AGPL-3.0. Removed from `package.json`. |
| onnx-community/ISNet-ONNX | AGPL-3.0 packaging. |
| BRIA RMBG 1.4 / 2.0 | Non-commercial licence. |
| BiRefNet-lite (MIT) | Fixed 1024² input, 36–143 s per image on CPU, mixed quality on the test set. |
| BEN2 | 219 MB. |
| MODNet 8-bit | Broken output. |

## Benchmarks

Native onnxruntime-node on an i5-10300H (4 cores / 8 threads), single image, inference only:

| Model | Time |
|---|---|
| U²-Netp 320 | ~0.6 s |
| ISNet 8-bit 1024 | 5.4–9.8 s (512: ~1.6 s, but legs and thin parts are lost) |
| ISNet fp16 1024 | ~4–5 s |
| MODNet 512 | 0.7–1.1 s |
| SlimSAM encoder / decoder | 5–9 s once per image / 0.1–0.4 s per click |

In the browser, WASM runs single-threaded unless the page is cross-origin isolated (this site isn't), so CPU runs are slower than these figures; WebGPU is much faster where available. See "Browser check" below for measured numbers.

Quality notes from the test set (dog, woman, mug, girl with dog, shoe, bicycle): ISNet at 1024 was clearly best for general photos; lower input sizes lose thin parts; flip test-time augmentation made results worse; SlimSAM 8-bit matched fp32. A guided filter with a small radius (2–4) and high detail, followed by the threshold ramp, roughly halves the error of a blurry mask; large radii make it worse, which is why the slider tops out at 20 px and presets use 3–4.

### Browser check

Headless Chrome on the same laptop (Intel UHD 630 for WebGPU), 1280×1707 photo, inference time:

| Quality | WebGPU device | CPU only |
|---|---|---|
| Fast (U²-Netp, always CPU) | 2.3 s | 5.1 s |
| Balanced | 3.8–4.7 s (ISNet 16-bit on WebGPU) | 33.7 s (ISNet 8-bit) |
| High | 6.1 s (+ edge-aware) | ≈34 s (8-bit + edge-aware) |
| Click subject (SlimSAM, CPU) | 15.5 s first click, then 0.1–0.4 s per click | same |

Measured before choosing these plans: the 8-bit ISNet took 38.6 s on WebGPU (its quantized operators run on the CPU), and the 16-bit one took 81.5 s on the CPU (16-bit maths is emulated). U²-Netp fails on WebGPU (`ceil()` in MaxPool is unsupported). That's why each model has a `gpu` flag, and why the worker retries on the CPU when a model fails during a WebGPU run.

Also checked end to end: model download with progress, cache reuse and auto-run, chroma key and colour samples, refine plus undo, erase brush plus undo, and a full-size transparent PNG export (1280×1707, RGBA).

## Security and privacy

- File type is read from the bytes (`lib/image/formats.ts`), not the name. Files over 40 MB or 50 MP are refused before decoding. EXIF orientation is applied.
- No image data goes to the network or to analytics. The only network requests are the model files (and a URL import, which the user enters).
- No `eval`, no imported code. Workers are bundled modules.
- Model files are checked against pinned SHA-256 hashes; damaged cache entries are deleted and downloaded again. "Clear" in the Remove panel deletes all stored models.
- Stored preferences (localStorage) are validated on load. Nothing image-related is stored.

## Tests

`npm run test:remove-background` runs 26 Node tests on the core and AI pre/post-processing: formats, filters, distance transform, regions, refinement, guided filter (measured against ground truth), chroma and colour engines, decontamination and despill, edits and per-stroke opacity, selections, history, compositing, upsampling, model input tensors and plans, SAM transforms and presets.

## Limitations (Phase 1)

- The first AI run downloads 5–90 MB depending on quality; it is not offline the first time.
- Multi-threaded WASM needs cross-origin isolation (COOP/COEP headers), which the site doesn't send; CPU inference is single-threaded.
- WebGPU fp16 support varies by device; on failure the worker falls back to the 8-bit model and says so.
- Click subject supports points (positive and negative), not boxes; Draw a box crops and runs the general model.
- HEIC and TIFF open only where the browser can decode them.
- Very fine hair on busy backgrounds still needs the refine brush.

## Checklist (Phase 1)

- [x] Import: file, drop, paste, URL, samples; signature check; limits; EXIF orientation
- [x] Engines: automatic AI (general / people × fast / balanced / high), click subject, box, chroma key, pick colours
- [x] Presets (9) and detection hints
- [x] Model download progress, cancel, cache, clear, integrity check, WebGPU → WASM fallback
- [x] Refinement: threshold, softness, edge-aware, detail, smooth, holes, specks, keep largest, shrink/grow, feather, decontaminate, despill, opacity, invert, per-section reset
- [x] Mask editor: erase / restore / refine-edge brushes (size, hardness, opacity, feather), wand, colour, rect, lasso, polygon selections with add/subtract
- [x] Undo/redo for everything, with shortcuts
- [x] Views: result, original, slider, side by side, mask, overlay, edges; test backdrops
- [x] Export: transparent PNG at full size, mask, background only

## Phase 2: Design

```
cut-out (work size for the preview, full size for export)
  └► renderDesign (core/design.ts, mask worker)
       background: none / colour / gradient / blurred photo / your image (+ blur, darken)
       shadow: drop / soft / floor (contact ellipse) / glow, from the placed subject's alpha
       outline: true-distance ring (sticker edge)
       subject: resized into place, brightness / contrast / colour / warmth, mirror
  └► encode: PNG, JPG (flattened onto the background colour or white) or WebP, with quality
```

- Canvas: Original, Fit subject (+ padding), Square 1080², Portrait 1080×1350, Story 1080×1920, Landscape 1920×1080, Shop listing 2000², Thumbnail 1280×720, Custom. "On the floor" puts the subject on the bottom edge.
- Shadow and outline sizes are relative to the placed subject, so the preview (≤ 1400 px) matches the export.
- Design changes are undo steps; a slider drag or a canvas drag is one step. Settings are remembered between visits, except the background picture (memory only).
- Design exports are capped at 24 MP (they hold several full-size layers). JPG of a see-through result saves as PNG instead, with a note. Safari can't write WebP: it says so instead of saving a misnamed file.
- Copy image puts a PNG on the clipboard.

### Robustness (reviewed with phase 2)

- A runtime build that fails to start (missing `/wasm/ort/` files, blocked script, old browser) is never reused: the CPU path drops to the plain WASM build, the error says whether the files are missing from the site, and the AI worker is restarted so "Try again" starts clean without a reload.
- If the browser can't reopen the original file in the worker (some HEIC / TIFF cases), export saves at the editing size with a note instead of failing.
- `npm run dev` now copies the runtime files first, as `npm run build` always did.
