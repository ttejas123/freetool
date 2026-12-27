/*
 * Phase 2 tests: blend modes, masks, the layer stack and presets.
 * Run: npm run test:image-filter
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_ADJUST } from '../engine/adjust';
import { BLEND_MODES, blendChannel, composite, type BlendMode } from '../engine/blend';
import { NEW_MASK, buildMask, growMask, isFullMask, shapeMask, strokeMask, type MaskSpec } from '../engine/mask';
import { applyLayers, cachedRenderer, render, runFilter, type EditState, type FilterLayer } from '../engine/pipeline';
import { PRESETS, PRESET_CATEGORIES, cleanPreset, exportPresets, importPresets, presetFromState, presetState, randomLook } from '../engine/presets';
import { getFilter } from '../engine/registry';
import type { Img } from '../engine/types';

const solid = (w: number, h: number, rgb: [number, number, number]): Img => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < data.length; i += 4) [data[i], data[i + 1], data[i + 2], data[i + 3]] = [...rgb, 255];
  return { width: w, height: h, data };
};
const photo = (w = 160, h = 120): Img => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      data[i] = (x / w) * 255;
      data[i + 1] = (y / h) * 255;
      data[i + 2] = x > w / 2 ? 200 : 40;
      // texture and a few hard edges, so sharpening and edge filters have something to work on
      const n = (((x * 73856093) ^ (y * 19349663)) % 17) - 8;
      const stripe = (x >> 2) % 2 && y > h * 0.6 ? -50 : 0;
      for (let c = 0; c < 3; c++) data[i + c] += n + stripe;
      data[i + 3] = 255;
    }
  return { width: w, height: h, data };
};
const same = (a: Img, b: Img) => a.data.every((v, i) => v === b.data[i]);
const changedShare = (a: Img, b: Img) => {
  let n = 0;
  for (let i = 0; i < a.data.length; i += 4) if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2]) n++;
  return n / (a.width * a.height);
};
const px = (img: Img, x: number, y: number) => Array.from(img.data.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 4));

test('blend modes follow the W3C formulas', () => {
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} vs ${b}`);
  near(blendChannel('normal', 0.3, 0.8), 0.8);
  near(blendChannel('multiply', 0.5, 0.5), 0.25);
  near(blendChannel('screen', 0.5, 0.5), 0.75);
  near(blendChannel('overlay', 0.25, 0.5), 0.25); // 2·a·b when a ≤ 0.5
  near(blendChannel('overlay', 0.75, 0.5), 0.75);
  near(blendChannel('hard-light', 0.4, 0.25), 0.2);
  near(blendChannel('soft-light', 0.5, 0.5), 0.5); // neutral source
  near(blendChannel('soft-light', 0.2, 1), 0.2 + 1 * (((16 * 0.2 - 12) * 0.2 + 4) * 0.2 - 0.2));
  near(blendChannel('difference', 0.2, 0.9), 0.7);
  near(blendChannel('darken', 0.2, 0.9), 0.2);
  near(blendChannel('lighten', 0.2, 0.9), 0.9);
  assert.equal(BLEND_MODES.length, 9);
  // each mode differs from normal somewhere
  for (const { value } of BLEND_MODES.filter((m) => m.value !== 'normal')) {
    let diff = 0;
    for (let a = 0; a <= 1; a += 0.1) for (let b = 0; b <= 1; b += 0.1) diff += Math.abs(blendChannel(value, a, b) - b);
    assert.ok(diff > 1, value);
  }
});

test('composite: opacity, masks and blend modes, without touching its inputs', () => {
  const base = solid(4, 1, [100, 100, 100]);
  const top = solid(4, 1, [200, 50, 0]);
  const keepBase = new Uint8ClampedArray(base.data);
  assert.deepEqual(px(composite(base, top, 'normal', 1), 0, 0), [200, 50, 0, 255]);
  assert.deepEqual(px(composite(base, top, 'normal', 0.5), 0, 0), [150, 75, 50, 255]);
  assert.ok(same(composite(base, top, 'normal', 0), base));
  const m = new Float32Array([1, 0.5, 0, 0.25]);
  const out = composite(base, top, 'normal', 1, m);
  assert.deepEqual(px(out, 0, 0).slice(0, 3), [200, 50, 0]);
  assert.deepEqual(px(out, 1, 0).slice(0, 3), [150, 75, 50]);
  assert.deepEqual(px(out, 2, 0).slice(0, 3), [100, 100, 100]);
  assert.deepEqual(px(composite(base, top, 'multiply', 1), 0, 0).slice(0, 3), [Math.round((100 * 200) / 255), Math.round((100 * 50) / 255), 0]);
  assert.deepEqual(px(composite(base, top, 'difference', 1), 0, 0).slice(0, 3), [100, 50, 100]);
  assert.deepEqual(base.data, keepBase);
});

test('mask shapes: rectangle, ellipse, gradients, polygon, colour and subject', () => {
  const W = 100;
  const H = 50;
  const cover = (m: Float32Array) => m.reduce((s, v) => s + v, 0) / m.length;
  assert.equal(cover(shapeMask({ kind: 'all' }, W, H)), 1);
  const r = shapeMask({ kind: 'rect', x: 0.25, y: 0.2, w: 0.5, h: 0.6 }, W, H);
  assert.ok(Math.abs(cover(r) - 0.3) < 0.01);
  assert.equal(r[25 * W + 50], 1);
  assert.equal(r[0], 0);
  const e = shapeMask({ kind: 'ellipse', cx: 0.5, cy: 0.5, rx: 0.5, ry: 0.5 }, W, H);
  assert.ok(Math.abs(cover(e) - Math.PI / 4) < 0.02);
  const rad = shapeMask({ kind: 'radial', cx: 0.5, cy: 0.5, rx: 0.4, ry: 0.8, inner: 0.3 }, W, H);
  assert.equal(rad[25 * W + 50], 1);
  assert.ok(rad[25 * W + 80] > 0 && rad[25 * W + 80] < 1);
  assert.equal(rad[25 * W + 95], 0);
  const lin = shapeMask({ kind: 'linear', x0: 0, y0: 0.5, x1: 1, y1: 0.5 }, W, H);
  assert.ok(lin[10 * W] > 0.99 && lin[10 * W + 99] < 0.01 && Math.abs(lin[10 * W + 50] - 0.5) < 0.05);
  for (let x = 1; x < W; x++) assert.ok(lin[x] <= lin[x - 1] + 1e-6, 'linear gradient falls steadily');
  const tri = shapeMask({ kind: 'polygon', points: [[0, 0], [1, 0], [0, 1]] }, W, H);
  assert.ok(Math.abs(cover(tri) - 0.5) < 0.02);
  assert.equal(tri[1 * W + 1], 1);
  assert.equal(tri[48 * W + 98], 0);
  // colour: the red left half only
  const img = solid(W, H, [30, 120, 220]);
  for (let y = 0; y < H; y++) for (let x = 0; x < W / 2; x++) img.data.set([220, 30, 40], (y * W + x) * 4);
  const col = shapeMask({ kind: 'color', color: '#dc1e28', tolerance: 10, softness: 5 }, W, H, { img });
  assert.equal(col[10 * W + 10], 1);
  assert.equal(col[10 * W + 80], 0);
  // subject: a small mask scaled up
  const subject = { data: new Uint8Array([0, 255, 0, 255]), width: 2, height: 2 };
  const sub = shapeMask({ kind: 'subject' }, W, H, { img, subject });
  assert.ok(sub[2 * W + 98] > 0.95 && sub[2 * W + 1] < 0.05);
  assert.equal(cover(shapeMask({ kind: 'subject' }, W, H, { img })), 0, 'no subject yet means nothing selected');
});

test('brush strokes paint and erase; invert, grow, feather and opacity', () => {
  const W = 200;
  const H = 100;
  const s = strokeMask({ mode: 'paint', size: 0.1, hardness: 1, opacity: 1, points: [[0.1, 0.5], [0.9, 0.5]] }, W, H);
  assert.equal(s[50 * W + 100], 1);
  assert.equal(s[10 * W + 100], 0);
  const soft = strokeMask({ mode: 'paint', size: 0.1, hardness: 0, opacity: 1, points: [[0.5, 0.5]] }, W, H);
  assert.ok(soft[50 * W + 100] > 0.9 && soft[50 * W + 108] > 0 && soft[50 * W + 108] < 0.5);

  const spec: MaskSpec = { ...NEW_MASK, shape: { kind: 'rect', x: 0, y: 0, w: 0.5, h: 1 } };
  const base = buildMask(spec, W, H);
  assert.equal(base[50 * W + 20], 1);
  const inv = buildMask({ ...spec, invert: true }, W, H);
  assert.equal(inv[50 * W + 20], 0);
  assert.equal(inv[50 * W + 150], 1);
  const painted = buildMask({ ...spec, strokes: [{ mode: 'paint', size: 0.1, hardness: 1, opacity: 1, points: [[0.75, 0.5]] }] }, W, H);
  assert.equal(painted[50 * W + 150], 1);
  const erased = buildMask({ ...spec, strokes: [{ mode: 'erase', size: 0.1, hardness: 1, opacity: 1, points: [[0.25, 0.5]] }] }, W, H);
  assert.equal(erased[50 * W + 50], 0);
  assert.equal(erased[50 * W + 10], 1);
  const half = buildMask({ ...spec, strokes: [{ mode: 'erase', size: 0.1, hardness: 1, opacity: 0.5, points: [[0.25, 0.5]] }] }, W, H);
  assert.ok(Math.abs(half[50 * W + 50] - 0.5) < 1e-6);
  // grow and shrink move the edge by about the asked distance (5 px on a 1000 px photo → 1 px here)
  const grown = growMask(base, W, H, 3);
  assert.equal(grown[50 * W + 102], 1);
  assert.equal(grown[50 * W + 104], 0);
  const shrunk = growMask(base, W, H, -3);
  assert.equal(shrunk[50 * W + 97], 0);
  assert.equal(shrunk[50 * W + 95], 1);
  const feathered = buildMask({ ...spec, feather: 30 }, W, H);
  assert.ok(feathered[50 * W + 100] > 0.3 && feathered[50 * W + 100] < 0.7);
  assert.equal(feathered[50 * W + 10] > 0.99, true);
  const faint = buildMask({ ...spec, opacity: 0.4 }, W, H);
  assert.ok(Math.abs(faint[50 * W + 20] - 0.4) < 1e-6);
  assert.ok(isFullMask(null) && isFullMask(NEW_MASK) && !isFullMask(spec) && !isFullMask({ ...NEW_MASK, invert: true }));
});

test('layer stack: order matters, hidden layers do nothing, opacity and masks limit the effect', () => {
  const img = photo();
  const inv: FilterLayer = { id: 'invert', params: {}, amount: 100 };
  const gray: FilterLayer = { id: 'grayscale', params: {}, amount: 100 };
  const pos: FilterLayer = { id: 'posterize', params: { levels: 3, smooth: false }, amount: 100 };
  assert.ok(!same(applyLayers(img, [pos, inv], 1), applyLayers(img, [inv, pos], 1)) || !same(applyLayers(img, [gray, pos], 1), applyLayers(img, [pos, gray], 1)), 'order changes the result');
  assert.ok(same(applyLayers(img, [{ ...inv, visible: false }], 1), img));
  assert.ok(same(applyLayers(img, [{ ...inv, opacity: 0 }], 1), img));
  const halfway = applyLayers(img, [{ ...inv, opacity: 50 }], 1);
  const [r0] = px(img, 10, 10);
  assert.ok(Math.abs(px(halfway, 10, 10)[0] - (r0 + (255 - r0)) / 2) <= 1, 'half an invert is the midpoint');
  // a mask on the left half: the right half stays exactly as it was
  const left: MaskSpec = { ...NEW_MASK, shape: { kind: 'rect', x: 0, y: 0, w: 0.5, h: 1 } };
  const masked = applyLayers(img, [{ ...inv, mask: left }], 1);
  assert.deepEqual(px(masked, 120, 60), px(img, 120, 60));
  assert.notDeepEqual(px(masked, 20, 60), px(img, 20, 60));
  assert.ok(Math.abs(changedShare(img, masked) - 0.5) < 0.02);
  // an inverted mask does the opposite half
  const other = applyLayers(img, [{ ...inv, mask: { ...left, invert: true } }], 1);
  assert.deepEqual(px(other, 20, 60), px(img, 20, 60));
  // blend modes: a grey "screen" layer only brightens
  const screened = applyLayers(img, [{ ...gray, blend: 'screen' as BlendMode }], 1);
  for (let i = 0; i < img.data.length; i += 4) assert.ok(screened.data[i] >= img.data[i] - 1);
  const keep = new Uint8ClampedArray(img.data);
  render(img, { adjust: DEFAULT_ADJUST, layers: [inv, gray], seed: 1 });
  assert.deepEqual(img.data, keep, 'the original never changes');
});

test('the cached renderer matches a fresh render as layers are edited, hidden and reordered', () => {
  const img = photo();
  const r = cachedRenderer();
  const mask: MaskSpec = { ...NEW_MASK, shape: { kind: 'radial', cx: 0.5, cy: 0.5, rx: 0.4, ry: 0.4, inner: 0.2 }, feather: 10 };
  const states: EditState[] = [];
  const a: FilterLayer = { key: 'a', id: 'sepia', params: getFilter('sepia') ? {} : {}, amount: 80 };
  const b: FilterLayer = { key: 'b', id: 'vignette', params: {}, amount: 100, blend: 'multiply', opacity: 70 };
  const c: FilterLayer = { key: 'c', id: 'invert', params: {}, amount: 100, mask };
  states.push({ adjust: DEFAULT_ADJUST, layers: [a], seed: 1 });
  states.push({ adjust: DEFAULT_ADJUST, layers: [a, b], seed: 1 });
  states.push({ adjust: DEFAULT_ADJUST, layers: [a, b, c], seed: 1 });
  states.push({ adjust: DEFAULT_ADJUST, layers: [a, b, { ...c, opacity: 40 }], seed: 1 });
  states.push({ adjust: DEFAULT_ADJUST, layers: [a, { ...b, visible: false }, c], seed: 1 });
  states.push({ adjust: DEFAULT_ADJUST, layers: [c, a, b], seed: 1 });
  states.push({ adjust: { ...DEFAULT_ADJUST, light: { ...DEFAULT_ADJUST.light, exposure: 30 } }, layers: [c, a, b], seed: 1 });
  states.push({ adjust: DEFAULT_ADJUST, layers: [], seed: 1 });
  for (const s of states) {
    const got = r(img, s);
    assert.ok(same(got, render(img, s)), JSON.stringify(s.layers.map((l) => l.id)));
    got.data[0] = 7; // the caller may change (or transfer) what it gets: the cache must not care
  }
  assert.ok(same(r(img, states[2]), render(img, states[2])));
});

test('presets: at least 50, every category, real filters, and each one changes the photo', () => {
  assert.ok(PRESETS.length >= 50, `${PRESETS.length} presets`);
  assert.equal(new Set(PRESETS.map((p) => p.id)).size, PRESETS.length, 'ids are unique');
  for (const c of PRESET_CATEGORIES) assert.ok(PRESETS.filter((p) => p.category === c.value).length >= 5, c.value);
  const img = photo(120, 90);
  const outs: Img[] = [];
  for (const p of PRESETS) {
    for (const l of p.layers) {
      const f = getFilter(l.id);
      assert.ok(f, `${p.id}: unknown filter ${l.id}`);
      for (const k of Object.keys(l.params ?? {})) assert.ok(f!.params.some((d) => d.key === k), `${p.id}: ${l.id} has no "${k}"`);
    }
    const out = render(img, presetState(p));
    assert.ok(changedShare(img, out) > 0.2, `${p.id} changes the photo`);
    outs.push(out);
  }
  let dupes = 0;
  for (let i = 0; i < outs.length; i++) for (let j = i + 1; j < outs.length; j++) if (same(outs[i], outs[j])) dupes++;
  assert.equal(dupes, 0, 'no two presets look the same');
});

test('custom presets: save, export, import and validation', () => {
  const p = PRESETS.find((x) => x.layers.length >= 2)!;
  const base = presetState(p);
  const st = { ...base, adjust: { ...base.adjust, curves: { ...base.adjust.curves, rgb: [[0, 20], [128, 140], [255, 240]] as [number, number][] }, light: { ...base.adjust.light, contrast: 25 } } };
  const mine = presetFromState('  My look  ', { ...st, layers: st.layers.map((l, i) => (i === 0 ? { ...l, mask: { ...NEW_MASK, shape: { kind: 'rect' as const, x: 0, y: 0, w: 0.5, h: 1 }, feather: 8 }, blend: 'overlay' as const, opacity: 60 } : l)) });
  assert.equal(mine.name, 'My look');
  const back = importPresets(exportPresets([mine]));
  assert.equal(back.length, 1);
  const img = photo(100, 80);
  assert.ok(same(render(img, presetState(back[0])), render(img, presetState(mine))), 'a preset survives a round trip exactly');
  // bad input is cleaned, not trusted
  const dirty = cleanPreset({ name: 'x', adjust: { light: { exposure: 9999, nope: 3 } }, layers: [{ id: 'nope' }, { id: 'sepia', params: { tone: 'loud', fade: -50, extra: 1 }, opacity: 300, blend: 'weird' }] })!;
  assert.equal(dirty.layers.length, 1);
  assert.equal(dirty.layers[0].params!.fade, 0);
  assert.equal(dirty.layers[0].params!.tone, getFilter('sepia')!.params.find((d) => d.key === 'tone')!.default);
  assert.equal(dirty.layers[0].opacity, 100);
  assert.equal(dirty.layers[0].blend, 'normal');
  assert.equal(dirty.adjust!.light!.exposure, 100);
  assert.equal('nope' in dirty.adjust!.light!, false);
  assert.equal(cleanPreset({ layers: [] }), null, 'a preset needs a name');
  assert.throws(() => importPresets('not json'), /not valid JSON/);
  assert.throws(() => importPresets('{"presets":[{"layers":[]}]}'), /No presets/);
  assert.equal(importPresets(JSON.stringify({ name: 'Single', layers: [{ id: 'invert' }] })).length, 1, 'a single preset object is accepted');
});

test('random looks are repeatable, valid and visible', () => {
  const img = photo(100, 80);
  const a = randomLook(42);
  assert.deepEqual(randomLook(42), a);
  assert.notDeepEqual(randomLook(43), a);
  for (let s = 1; s <= 30; s++) {
    const look = randomLook(s);
    assert.ok(look.layers.length >= 1 && look.layers.length <= 2);
    for (const l of look.layers) assert.ok(getFilter(l.id));
    assert.ok(cleanPreset({ ...look, name: 'r' }));
    assert.ok(runFilter(img, presetState(look).layers[0], 1).width === img.width);
  }
});

test('grow and shrink match a brute-force square dilation and erosion', () => {
  const W = 37;
  const H = 23;
  const m = new Float32Array(W * H).map((_, i) => ((i * 2654435761) >>> 0) % 97 / 96);
  const brute = (r: number, f: (a: number, b: number) => number, init: number) => {
    const out = new Float32Array(W * H);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        let v = init;
        for (let j = Math.max(0, y - r); j <= Math.min(H - 1, y + r); j++) for (let i = Math.max(0, x - r); i <= Math.min(W - 1, x + r); i++) v = f(v, m[j * W + i]);
        out[y * W + x] = v;
      }
    return out;
  };
  for (const r of [1, 2, 3, 5, 8, 15, 30]) {
    const g = growMask(m, W, H, r);
    const bg = brute(r, Math.max, 0);
    assert.ok(g.every((v, i) => Math.abs(v - bg[i]) < 1e-6), `grow ${r}`);
    const s = growMask(m, W, H, -r);
    const bs = brute(r, Math.min, 1);
    assert.ok(s.every((v, i) => Math.abs(v - bs[i]) < 1e-6), `shrink ${r}`);
  }
});
