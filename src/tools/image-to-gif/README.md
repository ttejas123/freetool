# GIF Maker & Animation Studio: Phase 1

Phase 1 turns the old "images to GIF" page into a frame studio:
- imports: images, existing GIFs, animated WebP/APNG (where the browser can decode them), video with trimming, sprite sheets, and a sample;
- a timeline with stable frame IDs, multi-select, drag sorting, duplicate, delete, reverse, scrubbing, zoom, undo/redo and keyboard shortcuts;
- playback: per-frame times, fps for all, speed, forward/reverse/ping-pong, timing curves, loop forever/once/N times, onion skin;
- this tool's own GIF encoder and decoder, running in a Web Worker;
- export: GIF, or PNG frames as a ZIP with `timing.json`.

Everything runs in the browser. Media is never uploaded.

## Layout

```
image-to-gif/
  index.tsx            page: state, history, shortcuts, panels, export, Editor wiring
  core/                pure TypeScript (runs in the worker, on the main thread and in Node tests)
    types.ts           frame and option types, defaults
    lzw.ts             GIF LZW encoder/decoder, byte writer
    quantize.ts        histogram, variance median-cut palettes, colour matching, dithering
                       (Floyd–Steinberg, Atkinson, Sierra Lite, Bayer 4×4 / 8×8)
    gif.ts             GIF89a encoder (global/local palettes, changed-region frames, duplicate
                       folding, transparency, loop count) and decoder (disposal, interlace, loops)
    timeline.ts        playback order/timing, easing, frame skipping, duplicate folding, sprite grids
  worker/
    codec.worker.ts    encode/decode off the main thread, buffers transferred
    client.ts          one worker per job, cancel = terminate, main-thread fallback
  media/
    import.ts          file sniffing by magic bytes, limits, image/GIF/animated-image/video import
    export.ts          quality presets, frame rendering at output size, ZIP of PNGs
  ui/
    Player.tsx         playback with real frame times, backdrops, zoom/pan, full screen, result view
    Timeline.tsx       thumbnails, selection, drag sorting, ruler scrub, zoom
    importers.tsx      video trim screen, sprite sheet grid screen
```

Frames are `{id, asset, duration}`. An asset is a decoded `ImageBitmap`, so reordering, duplicating
and undo never copy pixels. Undo keeps snapshots of the frame list and project settings.

## Sizes are real

The size, frame count and colours shown after "Create" come from the file that was made. Nothing
is estimated. The page shows "Settings changed" when the result no longer matches the settings.

## Licences

Phase 1 adds **no new dependencies**.

| What | Licence | Use |
|---|---|---|
| GIF encoder/decoder, quantiser, dithering | ours | in `core/` |
| jszip 3.10.1 (already installed) | MIT or GPL-3.0, used under MIT | ZIP of PNG frames, loaded only when needed |
| WebCodecs `ImageDecoder`, `<video>`, OffscreenCanvas | browser APIs | animated WebP/APNG, video frames |

Removed: the gif.js worker that the old page loaded from a CDN.

Avoided: `@ffmpeg/core` is **GPL-2.0-or-later**, so it is not used. Video import uses the browser's own
decoder instead.

## Tests

```
npm run test:image-to-gif
```

12 tests: LZW round trips; exact GIF round trips with global and local palettes and optimisation on and off; changed-region size; duplicate folding; transparency; loop counts; centisecond timing; colour error limits for every dither; bad input; playback order and easing; skipping; sprite grid detection.

Checked in Chrome: GIFs from this encoder, and GIFs from other encoders (14, 300 and 1 frames), decode
with the same pixels, frame counts and frame times through the browser's own decoder (`ImageDecoder`)
as through this decoder.

## Speed (Apple M4, Node, 60 frames of 640×480 noisy synthetic video)

| Preset | Time per frame | Size |
|---|---|---|
| High (256 colours, palette per frame, Floyd) | 67 ms | 9.5 MB |
| Balanced (128, shared, Floyd) | 40 ms | 8.8 MB |
| Small (48, shared, Bayer 4×4) | 20 ms | 4.1 MB |

Typical GIF content (flat areas, small moving parts) encodes much faster and smaller, because
of changed-region frames: the 33-frame test project above took 0.4 s and came to 245 KB.

## Limits

- Images up to 60 MB each, videos up to 1 GB, up to 1500 frames, about 400 megapixels of frames in total.
- GIF transparency is on or off per pixel; soft edges become hard. A background colour avoids this.
- Animated WebP/APNG need WebCodecs `ImageDecoder` (Chrome, Edge). Elsewhere only the first frame is imported, with a note.
- Video formats are whatever the browser can play.

## Next phases

2. Transitions, layers (text, shapes, stickers, watermark), text animations, text-to-GIF, templates.
3. Drawing, frame editing (Image Filter / Background Remover engines), sprite sheet export with JSON,
   APNG / WebM / MP4 export where reliable, CSS export, screen and webcam capture.
4. Target file size, batch, saved projects (IndexedDB), links to other tools, performance, mobile, accessibility.
