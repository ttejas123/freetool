# Colour Palette & Image Extractor

Route: `/color-palette/` (unchanged). Everything runs in the browser; pictures never leave the device.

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
- `worker/`: extraction runs in a module Web Worker with transferred pixel buffers, and falls back to the main thread.
- `ui/`: `PaletteStrip`, `Picker`, `EditorPanel`, `ColorDetails`, `Extractor`, and `Previews` (moved from the old file).

## Licences

- This tool adds **no new dependencies**.
- It no longer uses chroma-js; the package stays in the project because the QR generator uses it.
- Culori 4.0.2 (MIT) and Color.js 0.5.2 (MIT) were evaluated and used **only outside the project**, to cross-check the engine. 2000 random colours, half of them in P3, gave these maximum differences:

  | Check | Maximum difference |
  | --- | --- |
  | OKLab | 9e-16 |
  | P3 | 1.4e-15 |
  | HSL, HWB, HSV | ~1e-14 |
  | Lab, LCH | 5e-5 (Culori's older Bradford matrix) |
  | WCAG contrast | 9e-15 |
  | Gamut mapping vs Color.js `css` method | 1.7e-14 |
  | CIEDE2000 on equal Lab values | 1.6e-13 |

  Culori computes ΔE2000 from D65 Lab; this tool uses D50 Lab, as Color.js and CSS do.

## Tests

`npm run test:color-palette`: 24 engine tests. The Phase 3 tests check that the default tokens pass every check in both themes, plus references, loops, fixes and the CSS, DTCG, Tokens Studio and Tailwind output. They also check every export format (exact snippets, and re-import), the ASE round trip and hand-built CMYK and LAB swatches, GPL, Android, Flutter and SwiftUI import, that pasted script is never run, and that the library palettes are valid, unique and not near-copies of each other.

Phase 2: The Phase 2 tests check scale order, anchoring and gamut; the Machado table, its in-between strengths and linear-light application; contrast fixes against WCAG; the Hungarian matching against brute force; and gradient CSS, CSS-matching geometry, SVG output and seeded randomness.

Phase 1: They cover reference values, round trips through every space, gamut mapping, every parser form, exact format strings, the Sharma CIEDE2000 pairs, WCAG ratios, mixing, every generator (counts, gamut, determinism, locks), and extraction (shares, transparency, background, modes).

## Known limits and later phases

- Subject-aware extraction with the Background Remover is planned for Phase 4.
- Colour-vision simulation is a model; real colour vision varies. Culori applies the same Machado table to gamma-encoded sRGB, and its in-between strengths do not blend; this tool applies the table in linear light, as the paper does.
- CMYK is an approximation. P3 colours show fully only on wide-gamut screens.
