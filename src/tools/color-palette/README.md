# Colour Palette & Image Extractor

Route: `/color-palette/` (unchanged). Everything runs in the browser; pictures never leave the device.

## Phase 4 (recolouring, other tools, subject focus)

- **Recolour** tab (`engine/recolor.ts`, `ui/Recolor.tsx`). Puts the palette onto a picture that you choose, drop or paste, or onto the picture from the Image tab.
  - **Blend in** (palette transfer): the picture's main colours (k-means in OKLab, one per palette colour) are paired with the palette by Hungarian matching. Every pixel then moves by a smooth inverse-distance blend of those pairs' differences, so texture and shading stay. A *Lightness* slider sets how far light and dark follow the palette, and lightness eases towards white and black without passing them.
  - **Palette only** (quantisation): each pixel becomes its nearest palette colour by OKLab distance. Dithering can be none, Floyd–Steinberg, Atkinson or ordered (Bayer 8×8); the kernels and the Bayer matrix come from the Image Filter engine. *Keep shading* keeps each pixel's own lightness.
  - **Gradient** (gradient map): brightness becomes a gradient through the palette, sorted dark to light and mixed in OKLab. The picture's 2nd–98th percentile of lightness is stretched over the whole gradient. *Light to dark* flips it.
  - **Intensity** mixes with the original. **Where** limits the change: everywhere, the subject, the background, inside a box, or outside a box, with a soft edge.
  - You can leave individual palette colours out.
  - A before/after split can be dragged or moved with the arrow keys.
  - Previews run in a worker at up to 1200 px, with one job per lane and only the newest waiting. *Download PNG* renders the full size (up to 16 MP) and keeps transparency.
- **Subject focus** (`ui/subject.ts`) uses the Background Remover's own AI client and worker (`remove-background/worker/client.ts`) with U²-Netp (4.6 MB, Apache-2.0). It runs in the browser on the picture scaled to 1024 px.
  - The model file is downloaded once from the pinned Hugging Face revision, checked against its SHA-256 and cached by the Background Remover's code. The picture is never uploaded.
  - In the Image tab, *Colours from* (whole picture, subject or background) counts only those pixels. The note shows how many were skipped.
  - In Recolour, Subject and Background limit the change.
- **Open in another tool** (`ui/SendTo.tsx`, `src/lib/handoff/`). The palette, with names, and where useful a picture, is left in this browser's IndexedDB. The other tool picks it up once when it opens.
  - Hand-offs are validated: only `#rrggbb` colours (at most 32), PNG/JPG/WebP pictures up to 40 MB, and nothing older than 30 minutes. They are deleted once read.
  - What each tool receives:

  | Tool | What it receives |
  | --- | --- |
  | Image Filter | The picture; the palette becomes its gradient map (dark to light, turned on) |
  | Pixel Art | The picture; the palette becomes a "Your palette" option and is selected |
  | SVG Tracer | The picture is traced; the palette goes onto the first trace (darkest to darkest) and stays through later traces |
  | Background Remover | The picture; the palette fills Design → Background swatches, and the two lightest colours become the background colours |
  | Pattern Generator | The lightest colour becomes the background and the rest the pattern colours |
  | Geo Art | The lightest colour becomes the page and the rest the tiles |
  | Data Visualizer | Chart colours (bars, lines, pie slices), with "Default colours" to undo |
  | Pipeline Builder | A new Colour Palette step with the colours (and names) as input. The step finds colours in any text and writes CSS, SCSS, JSON, DTCG, Tailwind 3/4, HEX, SwiftUI, Flutter, Android XML or GIMP palette |

  The Export tab sends the palette, plus the Image tab's picture for tools that use one. The Recolour tab sends the recoloured picture to the four picture tools.

### Performance

Measured in Node on an Apple M4 with a 5-colour palette:

| Job | 1200 × 800 preview | 12 MP |
| --- | --- | --- |
| Blend in, typical picture | 48 ms | 149 ms |
| Blend in, worst case (every pixel a different colour) | 146 ms | 1.1 s |
| Palette only | 25 ms | 88 ms |
| Palette only, Floyd–Steinberg | 56 ms | 0.52 s |
| Gradient | 32 ms | 0.33 s |
| Extraction (512 px) | 4 ms | – |

Why it is fast:
- *Blend in* works out the colour move on a 33³ RGB grid and blends it per pixel (trilinear). Each pixel's own OKLab and the gamut mapping stay exact; the grid adds at most 3 levels of error against an exact per-pixel calculation, 0.5 on average (tested).
- Results are also cached per exact colour.
- *Palette only* uses a 64³ nearest-colour table.
- sRGB encoding uses a 65536-step table that is exact to the byte.

## Phase 3 (design system, previews, exports, library)

- **System** (`engine/tokens.ts`):
  - 33 suggested semantic tokens for light and dark: page, surface and subtle backgrounds; default, muted and link text; borders; primary (default, hover, active, subtle, text on it); secondary; accent; focus ring; disabled; and success, warning, error and info (default, subtle, text).
  - Tokens are built on 50–950 scales of the palette's roles. Suggested steps are chosen so every check passes.
  - Tokens are editable: rename (dots make groups), point at any scale step, "same as" another token (a reference), "readable text on" a token, or a custom colour. You can also add and delete tokens.
  - 14 WCAG checks per theme, each with a fix button that moves to the nearest step that passes. Disabled colours are exempt, as in WCAG.
  - Export as CSS custom properties (primitives, light, dark, `prefers-color-scheme` and `[data-theme]`), W3C DTCG JSON with references, Tokens Studio for Figma JSON (sets primitives, light, dark), or Tailwind 4 (`@theme`, switchable variables, `@theme inline`).
- **Previews** (top bar → Preview, light or dark theme):
  - The original website, dashboard and mobile app previews.
  - New, all driven by the tokens: buttons and forms (hover, pressed, focus, disabled, error, toggles, alerts), cards and navigation, charts (line, donut, bars in palette colours), typography with live contrast figures, a business card, and packaging (a box and a pouch).
  - Brand name, headline and card name are editable.
- **Library** (`engine/library.ts`):
  - 66 original palettes in 11 themes (nature, architecture, food, technology, finance, healthcare, luxury, travel, fashion, retro, seasonal), with search by name, tag or HEX.
  - Favourites, saved palettes, collections and recent colours, all stored only in this browser under `ft-palette-library-v1`. Each can be deleted, and "Delete all my saved data" removes everything. Stored data is validated when it is loaded.
- **Export** (`engine/exporters.ts`):
  - Formats: HEX, CSS variables, SCSS, JavaScript, TypeScript, JSON, DTCG tokens, Tokens Studio (Figma), Tailwind 3, Tailwind 4, Flutter, Android XML, SwiftUI (Display P3 for wide colours), SVG swatches, GIMP GPL, and Adobe ASE 1.0 (binary, RGB swatches). Every text format has Copy and Download.
  - Sheets: a PNG card, and an A4 PDF sheet made with jsPDF (MIT, already in the project) listing HEX, RGB, CMYK (marked as approximate) and OKLCH.
  - **Import** from pasted text or a file: CSS, SCSS, JSON, JS/TS, Tailwind, tokens, Android XML, Flutter, SwiftUI, GPL, and ASE (RGB, CMYK, LAB and Gray swatches; detected by its signature). Text is only matched with patterns and is never run.
  - **Utilities**: mix in any space, alpha-blend over a background, readable text on a colour (and the best palette colour for it), and differences (ΔE2000, ΔE76, OKLab, contrast).

## Phase 2 (tonal scales, accessibility, gradients, comparison)

- **Shades** (`engine/scales.ts`):
  - 50–950 scales for every palette colour, in OKLCH. Lightness targets are fixed; chroma follows a curve and is capped to the chosen gamut (sRGB, or P3 if you allow it).
  - Options: keep the exact colour as the nearest step (the other steps are re-spaced around it), hue shift, colourfulness, and a dark-theme version.
  - Extra scales: neutral (tinted greys), and success, warning, error and info, which can be turned up to 15° towards your brand.
  - Other kinds: tints, shades, tones, saturation, lightness, and even steps between two colours in any space.
  - Copy as CSS, Tailwind 3, Tailwind 4 `@theme` (OKLCH), or JSON. Selecting a shade shows its contrast, and you can add it to the palette.
- **Accessibility** (`engine/a11y.ts`, `engine/cvd.ts`):
  - A contrast grid for the whole palette, and a pair checker for AA, AAA, large text and non-text (3:1).
  - "Fix it" finds the smallest lightness change that reaches the target. Hue stays the same, chroma is kept where the gamut allows, and you choose whether the text or the background changes.
  - Colour-vision simulation for protanopia, deuteranopia and tritanopia (Machado et al. 2009 table, any strength, applied in linear sRGB) and achromatopsia. It can run as an SVG filter over the whole canvas, previews included. Pairs that become hard to tell apart are listed.
  - The panel says plainly that passing contrast checks does not by itself make a design accessible.
- **Gradient studio** (`engine/gradient.ts`):
  - Linear, radial, conic and mesh-style gradients (soft spots over a base colour), with draggable stops, centre and spots.
  - Per-stop opacity and blending in OKLCH, OKLab, LCH, Lab, sRGB, linear sRGB, HSL or P3, with a choice of hue direction.
  - 12 original presets, seeded random gradients, and rotate or pan animation (the CSS includes `@property`, keyframes and reduced-motion handling).
  - Export as CSS, SVG (not conic, which SVG cannot draw) or PNG.
  - The engine writes the in-between colours as extra stops, so the plain CSS works in every browser and the SVG and PNG match it. An `in <space>` line follows for browsers that support CSS Color 4.
- **Compare** (`engine/compare.ts`):
  - Views: an OKLab hue map and a lightness × chroma map, plus a distance grid (ΔE2000, ΔE76 or OKLab).
  - Checks: near-duplicates (with Remove), similarity groups (complete linkage), and the nearest palette colour to any typed colour.
  - A second palette (pasted text, a mood, or the picture's colours) is matched to yours one-to-one with the Hungarian algorithm, and visually similar pairs are listed.

## Phase 1 (generation, colour spaces, extraction, editor)

- **Generate**: 16 styles in `engine/generate.ts`:
  - colour wheel: one colour, opposites, neighbours, split opposites, triad, rectangle, square;
  - mood: pastel, neon, earth tones, vintage, warm, cool, neutral, season;
  - theme: dark mode.
  - 2–12 colours, a text **seed** (the same seed, style and length always give the same palette), locks, an optional starting colour, the 10 original moods, and "Describe it" (a mood, a style or any colour code).
- **Palette**: big columns (rows on phones). Select, lock, copy, duplicate, delete, drag to reorder, and "+" to add the colour halfway between two others. Undo/redo (slider drags count as one step).
  - Shortcuts: Space new colours, L lock, C copy, ←/→ select, Delete, Ctrl+D duplicate, Ctrl+Z / Ctrl+Shift+Z.
- **Editor**: type any CSS colour; sliders in OKLCH, HSL, RGB, HSV, HWB, CIELAB, LCH, OKLab and Display P3; opacity; gamut status with "Map into sRGB"; accuracy notes (CMYK is a simple formula, not an ICC conversion).
  - The stage has two pickers: an OKLCH lightness × chroma plane, which draws the sRGB and P3 edges and is painted in P3 on wide-gamut screens, and a classic HSV square. Both have hue and opacity bars and are keyboard accessible.
- **Image**:
  - Input: up to 8 pictures (choose, drop or paste), with type, size and decode checks; object URLs and bitmaps are freed.
  - Picking: an eyedropper with a magnifier, a screen eyedropper (EyeDropper API, where the browser has it), and area selection.
  - Options: colour count 2–16; kind (main, vibrant, muted, neutral, light, dark); merge tolerance; sampling detail 64–512; transparent pixel limit; skip the background.
  - Results: real pixel shares, plus a "compare pictures" view that shows the colours all pictures share within a ΔE2000 tolerance.
- **Previews**: website, dashboard and app, unchanged. Parts are assigned automatically (the page is the palest colour, or the deepest for dark palettes; the brand is the most colourful) and can be changed per colour. When no colour suits the page, a soft tint of the brand hue is used, and the export says so by writing that tint as a literal value.
- **Export**: HEX list, RGB, CSS variables (with role aliases), CSS OKLCH, Tailwind, and a PNG swatch card. The contrast card notes that contrast is one part of accessibility, not all of it.

## Architecture

- `engine/`: pure TypeScript, with no dependencies.
  - `spaces.ts`: CSS Color 4 conversions through XYZ. Lab and LCH use D50 (Bradford); OKLab and OKLCH use D65. A grey's hue is `NaN` ("none").
  - `gamut.ts`: the CSS Color 4 gamut-mapping algorithm, plus max chroma and cusp helpers.
  - `parse.ts`: parses every CSS colour syntax, and also `hsv()` and `cmyk()`. `findColors()` pulls colours out of pasted CSS or theme text with a regex and never runs the text.
  - `format.ts`, `difference.ts` (ΔE76, CIEDE2000, ΔEOK), `contrast.ts` (WCAG 2), `mix.ts` (premultiplied, with hue modes), `random.ts` (seeded mulberry32).
  - `generate.ts`, `extract.ts`: extraction uses a 5-bit histogram, then weighted k-means++ in OKLab with a fixed seed, then cluster merging.
  - Phase 2: `scales.ts`, `cvd.ts`, `a11y.ts`, `compare.ts`, `gradient.ts`. Phase 3: `tokens.ts`, `exporters.ts`, `library.ts`. Phase 4: `recolor.ts`, which uses the Image Filter engine's `Img` type, error-diffusion kernels, Bayer matrix and blur.
  - `extract.ts` also takes an optional keep-mask (`focusKeep`) for subject or background focus.
- `worker/`: extraction (`extract.worker.ts`, `client.ts`) and recolouring (`recolor.worker.ts`, `recolorClient.ts`, `recolor.ts`) run in module Web Workers with transferred buffers, and fall back to the main thread.
- `ui/`: `PaletteStrip`, `Picker`, `EditorPanel`, `ColorDetails`, `Extractor`, `Previews`, `Shades`, `Access`, `Gradient`, `Compare`, `System`, `Showcase`, `Library`, `ExportPanel`, `Recolor`, `SendTo`, and `subject.ts` (the Background Remover's AI client, shared by the Image and Recolour tabs, one job at a time).
- `src/lib/handoff/`: `core.ts` (shape, validation, age limit, helpers; tested in Node), `client.ts` (IndexedDB storage, receive-once), and `useHandoff.ts` (React hook for receiving tools).

```
Image / Recolour tab ──► worker (extract / recolour) ──► stage
        │                       ▲
        └── subject.ts ──► Background Remover AI worker (U²-Netp) ──► mask
Export / Recolour ──► SendTo ──► IndexedDB hand-off ──► other tool (useHandoff, read once)
```

## Licences

- This tool adds **no new dependencies** in any phase. Everything it uses was already in the project. Exact installed versions:

  | Package | Version | Licence | Used for |
  | --- | --- | --- | --- |
  | next | 15.5.15 | MIT | app, routing (`useRouter` for hand-offs) |
  | react, react-dom | 19.2.4 | MIT | UI |
  | lucide-react | 0.577.0 | ISC | icons |
  | jspdf | 4.2.1 | MIT | PDF sheet (loaded on demand) |
  | onnxruntime-web | 1.21.0 | MIT | subject finder, through the Background Remover's worker |
  | zustand | 5.0.12 | MIT | toasts and Pipeline Builder store (receiving tools) |
  | reactflow | 11.11.4 | MIT | Pipeline Builder (receiving tool) |
  | recharts | 3.8.0 | MIT | Data Visualizer (receiving tool) |
  | U²-Netp model | revision 7112208 | Apache-2.0 (U-2-Net, Qin et al.); ONNX export from rembg (MIT) | subject finder, 4.6 MB, SHA-256 checked |

- No paid APIs, commercial SDKs, or GPL/AGPL code. No palettes were copied from proprietary collections; the 66 library palettes are original.
- It no longer uses chroma-js; the package stays in the project because the QR generator uses it.
- Culori 4.0.2 (MIT) and Color.js 0.5.2 (MIT) were evaluated and used **only outside the project**, to cross-check the engine. 2000 random colours, half of them in P3, gave these maximum differences:

  | Check | Maximum difference |
  | --- | --- |
  | OKLab | 9e-16 |
  | P3 | 1.4e-15 |
  | HSL, HWB, HSV | ~1e-14 |
  | Lab, LCH | 5e-5 (Culori's older Bradford matrix) |
  | WCAG contrast vs Culori | 9e-15 |
  | Gamut mapping vs Color.js `css` method | 1.7e-14 |
  | CIEDE2000 on equal Lab values | 1.6e-13 |

  Culori computes ΔE2000 from D65 Lab; this tool uses D50 Lab, as Color.js and CSS do.

  Color.js takes contrast luminance from its full-precision XYZ matrix. This tool follows the WCAG text (0.2126 / 0.7152 / 0.0722), as Culori does, so Color.js ratios differ by up to about 2e-4. The Phase 4 tests pin this.

## Tests

`npm run test:color-palette`: 30 engine tests.

Phase 4: The Phase 4 tests cover:
- Colour maths against values from Color.js, a separate CSS Color 4 implementation (OKLCH, Lab, P3, HSL, CIEDE2000, contrast), on 16 random colours and 8 pairs.
- An exact round trip, bytes → OKLab → bytes, on a grid of sRGB colours.
- Wide-gamut colours: P3 detection, CSS gamut mapping against Color.js, and exports that keep P3 and re-import within one step.
- Extraction consistency: repeat runs, shuffled pixel order, double size, and subject/background masks, including with an area selected.
- Recolouring:
  - Palette only gives only palette colours with every dither, and keeps alpha and transparent pixels.
  - Dithering keeps the mean.
  - Keep shading keeps lightness.
  - The gradient ends and its lightness order are correct.
  - Transfer pairing, the grid against an exact calculation, and lightness easing.
  - Intensity, box, invert, feather, and subject-mask resampling.
- Hand-off validation: wrong tool, expired, from the future, bad colours, script strings, size and type of pictures, and names.

Phase 3: The Phase 3 tests check that the default tokens pass every check in both themes, plus references, loops, fixes and the CSS, DTCG, Tokens Studio and Tailwind output. They also check every export format (exact snippets, and re-import), the ASE round trip and hand-built CMYK and LAB swatches, GPL, Android, Flutter and SwiftUI import, that pasted script is never run, and that the library palettes are valid, unique and not near-copies of each other.

Phase 2: The Phase 2 tests check scale order, anchoring and gamut; the Machado table, its in-between strengths and linear-light application; contrast fixes against WCAG; the Hungarian matching against brute force; and gradient CSS, CSS-matching geometry, SVG output and seeded randomness.

Phase 1: They cover reference values, round trips through every space, gamut mapping, every parser form, exact format strings, the Sharma CIEDE2000 pairs, WCAG ratios, mixing, every generator (counts, gamut, determinism, locks), and extraction (shares, transparency, background, modes).

## Known limits

- Passing contrast checks does not by itself make a product accessible; the tool says so where it shows them.
- The subject finder downloads a 4.6 MB model the first time it is used (then it is cached). It finds the main subject of a photo; for flat graphics or screenshots, its result may be small or empty, and the tool says so.
- Recolouring works in sRGB. Wide-gamut (P3) palette colours are gamut-mapped to sRGB for pictures, and downloads are 8-bit sRGB PNGs. Pictures over 16 MP are saved at 16 MP.
- *Blend in* uses as many main colours from the picture as there are palette colours, so a 2-colour palette on a busy photo gives a broad change. Palette only or Gradient are better for exact colours.
- A hand-off lives in this browser only. It is lost if storage is blocked (some private modes): the tool says so, and Export still works. Tools that receive one keep their own state afterwards.
- Colour-vision simulation is a model; real colour vision varies. Culori applies the same Machado table to gamma-encoded sRGB, and its in-between strengths do not blend; this tool applies the table in linear light, as the paper does.
- CMYK is an approximation. P3 colours show fully only on wide-gamut screens.
