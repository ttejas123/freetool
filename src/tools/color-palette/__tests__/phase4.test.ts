/*
 * Phase 4 tests: colour maths cross-checked against an independent library's values, transparent
 * pictures, wide-gamut colours, contrast, extraction consistency (focus masks too), export
 * correctness with wide colours, image recolouring (map, dithering, gradient map, palette
 * transfer, intensity, masks) and tool-to-tool hand-off validation.
 * Run: npm run test:color-palette
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contrast } from '../engine/contrast';
import { deltaE2000 } from '../engine/difference';
import { EXPORTS, exportText, importText } from '../engine/exporters';
import { extractPalette, focusKeep, DEFAULT_EXTRACT } from '../engine/extract';
import { toHex } from '../engine/format';
import { inGamut, toGamut } from '../engine/gamut';
import { parseColor } from '../engine/parse';
import { color, convert } from '../engine/spaces';
import { DEFAULT_RECOLOR, SOFT, boxMask, easeL, bytesToLab, gradientTable, labToBytes, nearestTable, paletteBytes, recolor, subjectMask, transferPlan, type RecolorOptions } from '../engine/recolor';
import { byLightness, cleanHandoff, fitColors, HANDOFF_MAX_AGE } from '../../../lib/handoff/core';

/* Reference values computed with colorjs.io 0.5.2 (MIT), a separate implementation of CSS Color 4. */
const REF: [string, number[], number[], number[], number[]][] = [
  ['#a74ea1', [0.565464, 0.156431, 330.01794], [47.261696, 45.649182, -28.284915], [0.610843, 0.325459, 0.615241], [304.044944, 36.326531, 48.039216]],
  ['#feadac', [0.825288, 0.09562, 20.103594], [78.758071, 30.44578, 13.250507], [0.949684, 0.692166, 0.682023], [0.731707, 97.619048, 83.529412]],
  ['#2ce2b5', [0.816104, 0.152546, 170.686126], [80.673424, -53.361991, 9.022978], [0.431127, 0.873567, 0.719472], [165.164835, 75.833333, 52.941176]],
  ['#d3bd56', [0.796983, 0.125365, 97.359423], [77.004058, -0.974794, 53.75482], [0.813003, 0.744252, 0.399762], [49.44, 58.685446, 58.235294]],
  ['#cb3194', [0.582256, 0.210462, 346.321547], [48.616305, 65.695426, -17.856918], [0.733132, 0.24658, 0.567632], [321.428571, 61.111111, 49.411765]],
  ['#3b35c9', [0.446271, 0.218197, 274.74614], [31.956597, 40.363298, -77.152132], [0.227394, 0.208672, 0.758043], [242.432432, 58.267717, 49.803922]],
  ['#dfd81c', [0.860365, 0.180001, 107.205205], [84.851332, -10.730673, 80.040477], [0.869719, 0.847989, 0.2993], [57.846154, 77.689243, 49.215686]],
  ['#78bb5d', [0.725513, 0.144544, 137.410983], [69.800807, -35.242064, 40.182274], [0.529832, 0.72651, 0.408429], [102.765957, 40.869565, 54.901961]],
  ['#475eeb', [0.549979, 0.212714, 270.591318], [44.888802, 28.218258, -75.36725], [0.296864, 0.366056, 0.888893], [231.585366, 80.392157, 60]],
  ['#de6b6d', [0.664842, 0.144101, 20.698769], [59.634457, 45.961451, 21.381895], [0.813452, 0.44472, 0.439642], [358.956522, 63.535912, 64.509804]],
  ['#d12c28', [0.561407, 0.201233, 27.611596], [47.131974, 63.166572, 45.2944], [0.754061, 0.236173, 0.196536], [1.420118, 67.871486, 48.823529]],
  ['#516081', [0.490048, 0.056405, 265.457369], [40.486852, 0.722802, -20.563765], [0.329024, 0.374696, 0.495344], [221.25, 22.857143, 41.176471]],
  ['#f977c0', [0.741999, 0.177507, 347.471567], [67.648288, 56.49069, -13.86979], [0.912252, 0.495387, 0.741571], [326.307692, 91.549296, 72.156863]],
  ['#396fdf', [0.567133, 0.180693, 262.699176], [47.980652, 12.411348, -63.646816], [0.275911, 0.430222, 0.845636], [220.481928, 72.173913, 54.901961]],
  ['#d14e89', [0.615491, 0.174528, 355.548755], [53.128714, 56.357183, -4.447089], [0.759804, 0.340333, 0.531317], [332.977099, 58.744395, 56.27451]],
  ['#d8b31c', [0.77724, 0.15369, 93.21631], [74.613091, 4.228734, 72.007366], [0.823714, 0.707412, 0.259923], [48.191489, 77.04918, 47.843137]],
];
const PAIRS: [string, string, number, number][] = [
  ['#9617b0', '#66b341', 87.052534, 2.655269],
  ['#61666b', '#f16e05', 38.00524, 1.925732],
  ['#4022aa', '#014947', 31.939469, 1.008884],
  ['#6a37cd', '#7a89d9', 25.064456, 2.107173],
  ['#9db305', '#8d7282', 46.818876, 1.827242],
  ['#a94a7c', '#f43384', 14.617576, 1.428569],
  ['#e89c03', '#a3a666', 22.399932, 1.12002],
  ['#cdaf48', '#cafe7e', 24.612786, 1.831589],
];
const WIDE: [number[], number[], string][] = [
  [[1, 0, 0], [0.648574, 0.299485, 28.958133], '#ff0b0c'],
  [[0, 1, 0], [0.848829, 0.368528, 145.644956], '#00fb29'],
  [[0, 0, 1], [0.466361, 0.323156, 264.052023], '#0000ff'],
  [[0.2, 0.9, 0.4], [0.796076, 0.274931, 151.328311], '#00e563'],
];

const close = (a: number[], b: number[], eps: number, what: string) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= eps, `${what}[${i}]: ${v} vs ${b[i]}`));
const bytesOf = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

test('colour maths matches an independent implementation', () => {
  for (const [hex, oklch, lab, p3, hsl] of REF) {
    const c = parseColor(hex)!;
    close(convert(c, 'oklch').coords, oklch, 2e-4 * 360, `${hex} oklch`); // hue in degrees
    close(convert(c, 'oklch').coords.slice(0, 2), oklch.slice(0, 2), 2e-5, `${hex} oklch L,C`);
    close(convert(c, 'lab').coords, lab, 2e-3, `${hex} lab`);
    close(convert(c, 'display-p3').coords, p3, 2e-5, `${hex} p3`);
    close(convert(c, 'hsl').coords, hsl, 2e-3, `${hex} hsl`);
    // the fast per-pixel OKLab used for recolouring agrees with the engine
    const o = convert(c, 'oklab').coords;
    close(bytesToLab(...(bytesOf(hex) as [number, number, number])), o, 2e-4, `${hex} fast oklab`);
  }
  for (const [a, b, de, cr] of PAIRS) {
    assert.ok(Math.abs(deltaE2000(parseColor(a)!, parseColor(b)!) - de) < 1e-3, `ΔE2000 ${a} ${b}`);
    // colorjs.io takes luminance from its full-precision XYZ matrix; WCAG's text (followed here)
    // uses the rounded 0.2126 / 0.7152 / 0.0722, so ratios agree to about 1e-3
    assert.ok(Math.abs(contrast(parseColor(a)!, parseColor(b)!) - cr) < 1e-3, `contrast ${a} ${b}`);
  }
  // every 8-bit sRGB colour on a coarse grid survives bytes → OKLab → bytes exactly
  const out = [0, 0, 0];
  for (let r = 0; r < 256; r += 15)
    for (let g = 0; g < 256; g += 15)
      for (let b = 0; b < 256; b += 15) {
        const [L, A, B] = bytesToLab(r, g, b);
        assert.deepEqual(labToBytes(L, A, B, out), [r, g, b]);
      }
});

test('wide-gamut colours: detection, CSS gamut mapping and exports that keep them', () => {
  for (const [p3, oklch, srgbHex] of WIDE) {
    const c = color('display-p3', p3 as [number, number, number]);
    close(convert(c, 'oklch').coords, oklch, 1e-4 * 360, 'p3 oklch');
    assert.equal(inGamut(c, 'srgb'), false);
    assert.equal(inGamut(c, 'display-p3'), true);
    const mapped = bytesOf(toHex(toGamut(c, 'srgb')));
    bytesOf(srgbHex).forEach((v, i) => assert.ok(Math.abs(v - mapped[i]) <= 1, `${srgbHex} vs ${toHex(toGamut(c, 'srgb'))}`));
  }
  const data = { names: ['p3-green', 'plain'], colors: [color('display-p3', [0, 1, 0]), parseColor('#336699')!], title: 'Wide' };
  // formats that can carry wide colours say so; the rest get the gamut-mapped sRGB value
  assert.match(exportText('css', data)!, /color\(display-p3 0 1 0\)|oklch\(/);
  assert.match(exportText('swift', data)!, /displayP3/);
  assert.match(exportText('hex', data)!, /#00fb2[89]/i);
  // every text format re-imports to colours within 1 step of the sRGB values
  for (const f of EXPORTS.filter((e) => !e.binary)) {
    const back = importText(exportText(f.id as Parameters<typeof exportText>[0], data)!).map((x) => bytesOf(toHex(toGamut(x.color, 'srgb'))));
    const want = data.colors.map((c) => bytesOf(toHex(toGamut(c, 'srgb'))));
    for (const w of want) assert.ok(back.some((b) => b.every((v, i) => Math.abs(v - w[i]) <= 1)), `${f.id} lost ${w}`);
  }
});

/** Test picture: left half red-ish, right half blue-ish, a transparent strip at the bottom. */
const picture = (w = 120, h = 80) => {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const left = x < w / 2;
      d[i] = left ? 190 + (y % 20) : 30;
      d[i + 1] = left ? 50 : 90 + (y % 30);
      d[i + 2] = left ? 40 : 200;
      d[i + 3] = y >= h - 10 ? 0 : 255;
    }
  return { width: w, height: h, data: d };
};

test('extraction is consistent: repeats, pixel order, scale and focus masks', () => {
  const img = picture();
  const a = extractPalette(img.data, img.width, img.height, DEFAULT_EXTRACT);
  const b = extractPalette(img.data, img.width, img.height, DEFAULT_EXTRACT);
  assert.deepEqual(a, b);
  assert.equal(a.transparent, img.width * 10);
  // shuffled pixel order gives the same colours and shares
  const shuffled = new Uint8ClampedArray(img.data.length);
  const n = img.width * img.height;
  for (let p = 0; p < n; p++) shuffled.set(img.data.subarray(p * 4, p * 4 + 4), ((p * 7919) % n) * 4);
  const s = extractPalette(shuffled, img.width, img.height, DEFAULT_EXTRACT);
  assert.deepEqual(s.swatches.map((x) => x.rgb), a.swatches.map((x) => x.rgb));
  // twice the size (each pixel repeated) gives the same colours with the same shares
  const W = img.width * 2;
  const big = new Uint8ClampedArray(W * img.height * 2 * 4);
  for (let y = 0; y < img.height * 2; y++)
    for (let x = 0; x < W; x++) big.set(img.data.subarray(((y >> 1) * img.width + (x >> 1)) * 4, ((y >> 1) * img.width + (x >> 1)) * 4 + 4), (y * W + x) * 4);
  const g = extractPalette(big, W, img.height * 2, DEFAULT_EXTRACT);
  assert.deepEqual(g.swatches.map((x) => x.rgb), a.swatches.map((x) => x.rgb));
  g.swatches.forEach((x, i) => assert.ok(Math.abs(x.share - a.swatches[i].share) < 1e-9));
  // focus: a mask marking the left half as the subject keeps only red-ish colours, and the right
  // half for the background
  const mask = { width: 4, height: 2, data: new Uint8Array([255, 255, 0, 0, 255, 255, 0, 0]) };
  const subj = extractPalette(img.data, img.width, img.height, DEFAULT_EXTRACT, focusKeep(img.width, img.height, mask, 'subject', null));
  assert.ok(subj.swatches.length > 0 && subj.swatches.every((x) => x.rgb[0] > x.rgb[2]), 'subject = red half');
  assert.equal(subj.outside, (img.width / 2) * img.height);
  const bg = extractPalette(img.data, img.width, img.height, DEFAULT_EXTRACT, focusKeep(img.width, img.height, mask, 'background', null));
  assert.ok(bg.swatches.every((x) => x.rgb[2] > x.rgb[0]), 'background = blue half');
  // with an area selected (right half), mask positions follow the area: the subject is empty
  const keep = focusKeep(60, 80, mask, 'subject', { x: 0.5, y: 0, w: 0.5, h: 1 });
  assert.equal(keep.reduce((s2, v) => s2 + v, 0), 0);
});

const opts = (o: Partial<RecolorOptions>): RecolorOptions => ({ ...DEFAULT_RECOLOR, palette: ['#264653', '#2a9d8f', '#e9c46a', '#e76f51'], ...o });
const opaque = (img: { data: Uint8ClampedArray }, fn: (i: number) => void) => {
  for (let i = 0; i < img.data.length; i += 4) if (img.data[i + 3]) fn(i);
};

test('recolour: map to palette, dithering and keep lightness', () => {
  const src = picture();
  const pal = paletteBytes(opts({}).palette);
  const key = (i: number, d: Uint8ClampedArray) => `${d[i]},${d[i + 1]},${d[i + 2]}`;
  const allowed = new Set(pal.map((p) => p.join(',')));
  for (const dither of ['none', 'floyd', 'atkinson', 'ordered'] as const) {
    const out = recolor(src, opts({ mode: 'map', dither }));
    opaque(out, (i) => assert.ok(allowed.has(key(i, out.data)), `${dither}: ${key(i, out.data)} is not a palette colour`));
    // alpha is untouched and fully transparent pixels keep their colour data
    for (let i = 3; i < out.data.length; i += 4) assert.equal(out.data[i], src.data[i]);
    for (let i = 0; i < out.data.length; i += 4) if (!src.data[i + 3]) assert.equal(key(i, out.data), key(i, src.data));
  }
  // nearest colour is chosen in OKLab: pure palette colours map to themselves
  const table = nearestTable(pal);
  pal.forEach(([r, g, b], k) => assert.equal(table[((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2)], k));
  // dithering keeps the average colour closer to the original than plain mapping
  const grey = { width: 64, height: 64, data: new Uint8ClampedArray(64 * 64 * 4).fill(128).map((v, i) => (i % 4 === 3 ? 255 : v)) };
  const bw = { ...DEFAULT_RECOLOR, mode: 'map' as const, palette: ['#000000', '#ffffff'] };
  const mean = (img: { data: Uint8ClampedArray }) => img.data.reduce((s, v, i) => (i % 4 === 0 ? s + v : s), 0) / (img.data.length / 4);
  assert.ok(Math.abs(mean(recolor(grey, { ...bw, dither: 'floyd' })) - 128) < 8);
  // ordered dithering picks by perceived lightness (mid grey looks lighter than half way), so it
  // mixes both colours but leans to white
  const ord = mean(recolor(grey, { ...bw, dither: 'ordered' }));
  assert.ok(ord > 100 && ord < 200, `ordered mean ${ord}`);
  assert.ok(Math.abs(mean(recolor(grey, { ...bw, dither: 'none' })) - 128) > 100);
  // keep lightness: each pixel keeps its own OKLab lightness (within rounding)
  const kept = recolor(src, opts({ mode: 'map', keepLight: true }));
  opaque(kept, (i) => {
    if (i % 400) return;
    const a = bytesToLab(src.data[i], src.data[i + 1], src.data[i + 2])[0];
    const b = bytesToLab(kept.data[i], kept.data[i + 1], kept.data[i + 2])[0];
    assert.ok(Math.abs(a - b) < 0.01, `L ${a} vs ${b}`);
  });
});

test('recolour: gradient map, palette transfer, intensity and masks', () => {
  // gradient: dark to light through the palette (darkest first), and reversed
  const pal = paletteBytes(['#e9c46a', '#264653', '#e76f51']);
  const t = gradientTable(pal, false);
  assert.deepEqual([t[0], t[1], t[2]], [0x26, 0x46, 0x53]);
  assert.deepEqual([t[1023 * 3], t[1023 * 3 + 1], t[1023 * 3 + 2]], [0xe9, 0xc4, 0x6a]);
  const r = gradientTable(pal, true);
  assert.deepEqual([r[0], r[1], r[2]], [0xe9, 0xc4, 0x6a]);
  // a horizontal grey ramp becomes the gradient, and output lightness rises with input lightness
  const ramp = { width: 256, height: 1, data: new Uint8ClampedArray(256 * 4).map((_, i) => (i % 4 === 3 ? 255 : i >> 2)) };
  const gm = recolor(ramp, { ...DEFAULT_RECOLOR, mode: 'gradient', palette: ['#000000', '#ffffff'] });
  let last = -1;
  for (let x = 0; x < 256; x += 8) {
    const L = bytesToLab(gm.data[x * 4], gm.data[x * 4 + 1], gm.data[x * 4 + 2])[0];
    assert.ok(L >= last - 1e-6, 'gradient map keeps the order of lightness');
    last = L;
  }
  // transfer: the red half pairs with the warm palette colour and the blue half with the teal one
  const src = picture();
  const plan = transferPlan(src, paletteBytes(['#e76f51', '#2a9d8f']));
  assert.equal(plan.from.length, 2);
  assert.ok(Math.abs(plan.share[0] + plan.share[1] - 1) < 1e-9);
  const out = recolor(src, { ...DEFAULT_RECOLOR, mode: 'transfer', palette: ['#e76f51', '#2a9d8f'], lightness: 1 }, null, plan);
  const at = (x: number, y: number) => Array.from(out.data.slice((y * src.width + x) * 4, (y * src.width + x) * 4 + 3));
  const near = (a: number[], hex: string, tol: number) => Math.hypot(...a.map((v, i) => v - bytesOf(hex)[i])) < tol;
  assert.ok(near(at(10, 10), '#e76f51', 40), `left → warm, got ${at(10, 10)}`);
  assert.ok(near(at(100, 10), '#2a9d8f', 40), `right → teal, got ${at(100, 10)}`);
  // the grid (33³ points, trilinear) matches the exact per-pixel move closely, for any colour
  const n = 600;
  const rnd = (() => {
    let z = 7;
    return () => ((z = (z * 1103515245 + 12345) % 2147483648) / 2147483648) * 256 | 0;
  })();
  const many = { width: n, height: 1, data: new Uint8ClampedArray(n * 4) };
  for (let i = 0; i < n; i++) many.data.set([rnd(), rnd(), rnd(), 255], i * 4);
  const exact = (r: number, g: number, b: number) => {
    const lab = bytesToLab(r, g, b);
    const w = plan.from.map((f) => 1 / ((lab[0] - f[0]) ** 2 + (lab[1] - f[1]) ** 2 + (lab[2] - f[2]) ** 2 + SOFT) ** 2);
    const sum = w.reduce((a2, v) => a2 + v, 0);
    const sh = [0, 1, 2].map((c) => w.reduce((a2, v, k) => a2 + (v / sum) * (plan.to[k][c] - plan.from[k][c]), 0));
    return labToBytes(easeL(lab[0], lab[0] + sh[0]), lab[1] + sh[1], lab[2] + sh[2], [0, 0, 0]);
  };
  const grid = recolor(many, { ...DEFAULT_RECOLOR, mode: 'transfer', palette: ['#e76f51', '#2a9d8f'], lightness: 1 }, null, plan);
  let worst = 0;
  let total = 0;
  for (let i = 0; i < n; i++) {
    const e = exact(many.data[i * 4], many.data[i * 4 + 1], many.data[i * 4 + 2]);
    for (let c = 0; c < 3; c++) {
      const dv = Math.abs(e[c] - grid.data[i * 4 + c]);
      worst = Math.max(worst, dv);
      total += dv;
    }
  }
  assert.ok(total / (n * 3) < 0.5, `mean grid error ${total / (n * 3)}`);
  assert.ok(worst <= 3, `worst grid error ${worst}`);
  // lightness eases towards white and black without passing them; white and black stay put
  assert.ok(easeL(0.9, 1.3) < 1 && easeL(0.9, 1.3) > 0.97);
  assert.equal(easeL(1, 1.2), 1);
  assert.equal(easeL(0, -0.3), 0);
  assert.ok(easeL(0.1, -0.2) > 0 && easeL(0.1, -0.2) < 0.08);
  assert.equal(easeL(0.5, 0.6), 0.6);
  // texture survives: neighbouring rows that differed still differ
  assert.notDeepEqual(at(10, 0), at(10, 10));
  // intensity 0 changes nothing; 50% lands half way
  assert.deepEqual(recolor(src, opts({ amount: 0 })).data, src.data);
  const full = recolor(src, opts({ mode: 'map' }));
  const half = recolor(src, opts({ mode: 'map', amount: 0.5 }));
  for (let i = 0; i < 400; i += 4) assert.ok(Math.abs(half.data[i] - (src.data[i] + full.data[i]) / 2) <= 1);
  // masks: a box limits the change, invert flips it, feathering softens the edge
  const m = boxMask(src.width, src.height, { x: 0, y: 0, w: 0.5, h: 1 }, false, 0);
  const boxed = recolor(src, opts({ mode: 'map' }), m);
  const px = (img: { data: Uint8ClampedArray }, x: number, y: number) => Array.from(img.data.slice((y * src.width + x) * 4, (y * src.width + x) * 4 + 3));
  assert.deepEqual(px(boxed, 100, 5), px(src, 100, 5), 'outside the box is untouched');
  assert.deepEqual(px(boxed, 10, 5), px(full, 10, 5), 'inside the box is recoloured');
  const inv = boxMask(src.width, src.height, { x: 0, y: 0, w: 0.5, h: 1 }, true, 0);
  assert.equal(inv[5 * src.width + 10], 0);
  assert.equal(inv[5 * src.width + 100], 1);
  const soft = boxMask(src.width, src.height, { x: 0, y: 0, w: 0.5, h: 1 }, false, 6);
  const edge = soft[40 * src.width + 60];
  assert.ok(edge > 0.1 && edge < 0.9, `feathered edge ${edge}`);
  // subject masks are resampled to the picture and can be inverted
  const sm = subjectMask(new Uint8Array([255, 0, 255, 0]), 2, 2, 8, 4, false, 0);
  assert.equal(sm[0], 1);
  assert.equal(sm[7], 0);
  assert.equal(subjectMask(new Uint8Array([255, 0, 255, 0]), 2, 2, 8, 4, true, 0)[0], 0);
});

test('hand-off between tools is validated and never trusts its contents', () => {
  const now = 1_800_000_000_000;
  const ok = { v: 1, from: 'color-palette', to: 'pixel-art', colors: ['#5B2BE0', '#d4fbb6', 'red', '<script>', '#12345'], at: now - 1000 };
  const h = cleanHandoff(ok, 'pixel-art', now)!;
  assert.deepEqual(h.colors, ['#5b2be0', '#d4fbb6']);
  assert.equal(cleanHandoff(ok, 'geo-art', now), null, 'meant for another tool');
  assert.equal(cleanHandoff({ ...ok, at: now - HANDOFF_MAX_AGE - 1 }, 'pixel-art', now), null, 'too old');
  assert.equal(cleanHandoff({ ...ok, at: now + 3_600_000 }, 'pixel-art', now), null, 'from the future');
  assert.equal(cleanHandoff({ ...ok, v: 2 }, 'pixel-art', now), null);
  assert.equal(cleanHandoff({ ...ok, colors: ['nope'] }, 'pixel-art', now), null, 'nothing usable');
  assert.equal(cleanHandoff('{"v":1}', 'pixel-art', now), null);
  assert.equal(cleanHandoff(null, 'pixel-art', now), null);
  assert.equal(cleanHandoff({ ...ok, colors: Array(50).fill('#000000') }, 'pixel-art', now)!.colors.length, 32);
  // names are kept only when they line up with the colours
  assert.equal(cleanHandoff({ ...ok, colors: ['#000000'], names: ['ink', 'extra'] }, 'pixel-art', now)!.names, undefined);
  assert.deepEqual(cleanHandoff({ ...ok, colors: ['#000000'], names: ['ink'] }, 'pixel-art', now)!.names, ['ink']);
  // pictures: only real image blobs within the size limit
  const png = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
  assert.ok(cleanHandoff({ ...ok, colors: [], image: png, imageName: 'x.png' }, 'pixel-art', now)!.image);
  assert.equal(cleanHandoff({ ...ok, colors: [], image: new Blob(['<svg/>'], { type: 'image/svg+xml' }) }, 'pixel-art', now), null);
  assert.equal(cleanHandoff({ ...ok, colors: [], image: 'data:image/png;base64,AAAA' }, 'pixel-art', now), null);
  // helpers used by the receiving tools
  assert.deepEqual(fitColors(['#111111', '#222222'], 5), ['#111111', '#222222', '#111111', '#222222', '#111111']);
  assert.deepEqual(fitColors([], 3), []);
  assert.deepEqual(byLightness(['#000000', '#ffffff', '#777777']), ['#ffffff', '#777777', '#000000']);
});
