# Colour Palette & Image Extractor

Route: `/color-palette/` (unchanged). Everything runs in the browser; pictures never leave the device.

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

`npm run test:color-palette`: 13 engine tests. They cover reference values, round trips through every space, gamut mapping, every parser form, exact format strings, the Sharma CIEDE2000 pairs, WCAG ratios, mixing, every generator (counts, gamut, determinism, locks), and extraction (shares, transparency, background, modes).

## Known limits and later phases

- Subject-aware extraction with the Background Remover is planned for Phase 4.
- Tonal scales, accessibility simulations, gradients and comparison come in Phase 2. Design tokens, more previews, more export formats and the library come in Phase 3.
- CMYK is an approximation. P3 colours show fully only on wide-gamut screens.
