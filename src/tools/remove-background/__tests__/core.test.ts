import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkFile, exifOrientation, headerSize, sniffFormat } from '../../../lib/image/formats';
import { boxBlur, gaussBlur, grayOf, resizeAlpha, resizeRaster } from '../core/filters';
import { distanceTo } from '../core/distance';
import { fillHoles, removeIslands, bounds } from '../core/regions';
import { DEFAULT_REFINE, cleanColours, normalizeRefine, refineMask, shiftMask } from '../core/refine';
import { guidedFilter } from '../core/guided';
import { chromaKey, colourSimilarity, detectBackground } from '../core/chroma';
import { decontaminate, despill } from '../core/matte';
import { Stroke, applyEdits, applyPatch, colourSelection, combine, editLayer, invertSelection, polygonSelection, rectSelection } from '../core/edits';
import { History } from '../core/history';
import { cutout, edgePixels } from '../core/compose';
import { PRESETS, DEFAULT_ENGINE, applyPreset, matchPreset, normalizeEngine } from '../core/presets';
import { MODELS, aiPlan, bestMask, inputSize, modelUrl, normaliseOutput, samCrop, samPoints, toTensor } from '../ai/models';
import type { Alpha } from '../core/types';
import { avifHeader, blurryMask, iou, jpegWithOrientation, mad, pngHeader, scene } from './fixtures';

const disc = (w: number, h: number, cx: number, cy: number, r: number): Alpha => {
  const data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 < r * r) data[y * w + x] = 255;
  return { width: w, height: h, data };
};
const count = (a: Uint8Array, min = 128) => a.reduce((n, v) => n + (v >= min ? 1 : 0), 0);

/* ---------- import checks ---------- */

test('formats: AVIF and HEIC are recognised by their bytes, with size from the header', () => {
  const avif = avifHeader(3000, 2000);
  assert.equal(sniffFormat(avif), 'avif');
  assert.deepEqual(headerSize(avif, 'avif'), { width: 3000, height: 2000 });
  const heic = avifHeader(10, 10);
  heic.set([0x68, 0x65, 0x69, 0x63], 8); // heic
  heic.set([0x68, 0x65, 0x69, 0x63], 16);
  heic.set([0x68, 0x65, 0x69, 0x63], 20);
  assert.equal(sniffFormat(heic), 'heic');
});

test('formats: allowed formats, decompression bombs and SVG are handled per tool', () => {
  const allow = ['png', 'jpeg', 'webp', 'avif'] as const;
  assert.ok(checkFile(pngHeader(4000, 3000), 1000, { allow: [...allow] }).ok);
  const bomb = checkFile(pngHeader(20000, 20000), 1000, { allow: [...allow] });
  assert.ok(!bomb.ok && /megapixels/.test(bomb.error));
  const big = checkFile(avifHeader(9000, 9000), 1000, { allow: [...allow] });
  assert.ok(!big.ok, 'AVIF size comes from its ispe box');
  const svg = checkFile(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'), 40, { allow: [...allow] });
  assert.ok(!svg.ok && /SVG Tracer/.test(svg.error));
  const junk = checkFile(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]), 8, { allow: [...allow] });
  assert.ok(!junk.ok && /PNG, JPG, WebP or AVIF/.test(junk.error));
});

test('formats: EXIF orientation is read from JPEG headers (both byte orders)', () => {
  for (const o of [1, 3, 6, 8]) {
    assert.equal(exifOrientation(jpegWithOrientation(o)), o);
    assert.equal(exifOrientation(jpegWithOrientation(o, true)), o);
  }
  assert.equal(exifOrientation(pngHeader(10, 10)), 1);
  assert.equal(exifOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, 4, 0x45])), 1, 'truncated data is safe');
});

/* ---------- building blocks ---------- */

test('filters: box blur keeps the average and resizing keeps colours where alpha is 0', () => {
  const w = 40;
  const h = 30;
  const f = new Float32Array(w * h).map((_, i) => (i % 7) / 7);
  const mean = f.reduce((a, b) => a + b, 0) / f.length;
  boxBlur(f, w, h, 3);
  const after = f.reduce((a, b) => a + b, 0) / f.length;
  assert.ok(Math.abs(mean - after) < 0.01);
  const g = new Float32Array(w * h);
  g[15 * w + 20] = 1;
  gaussBlur(g, w, h, 6);
  assert.ok(g[15 * w + 20] < 0.1 && g[15 * w + 24] > 0);
  // half-transparent red next to transparent black must stay red after resizing
  const data = new Uint8ClampedArray(4 * 4 * 4);
  for (let i = 0; i < 16; i++) data.set(i % 2 ? [0, 0, 0, 0] : [255, 0, 0, 255], i * 4);
  const small = resizeRaster({ width: 4, height: 4, data }, 2, 2);
  assert.equal(small.data[0], 255);
  assert.ok(Math.abs(small.data[3] - 128) < 2);
  assert.equal(resizeAlpha({ width: 2, height: 2, data: new Uint8Array([0, 255, 0, 255]) }, 4, 4).data.length, 16);
});

test('distance transform is exact Euclidean distance', () => {
  const w = 21;
  const h = 21;
  const d = distanceTo(w, h, (i) => i === 10 * w + 10);
  assert.equal(d[10 * w + 10], 0);
  assert.equal(d[10 * w + 13], 3);
  assert.ok(Math.abs(d[14 * w + 13] - 5) < 1e-6);
  assert.equal(distanceTo(3, 3, () => false)[4], Infinity);
});

test('regions: holes are filled, specks removed, main subject kept', () => {
  const w = 60;
  const h = 60;
  const a = disc(w, h, 30, 30, 20);
  for (let y = 27; y < 33; y++) for (let x = 27; x < 33; x++) a.data[y * w + x] = 0; // hole
  a.data[2 * w + 2] = 255; // speck
  for (let y = 50; y < 58; y++) for (let x = 50; x < 58; x++) a.data[y * w + x] = 255; // second object
  const filled = fillHoles(a);
  assert.equal(filled.data[30 * w + 30], 255);
  assert.equal(filled.data[0], 0, 'outside stays transparent');
  assert.equal(fillHoles(a, 10).data[30 * w + 30], 0, 'holes bigger than maxArea stay');
  const clean = removeIslands(a, 5);
  assert.equal(clean.data[2 * w + 2], 0);
  assert.equal(clean.data[54 * w + 54], 255);
  const main = removeIslands(a, 0, true);
  assert.equal(main.data[54 * w + 54], 0);
  assert.equal(main.data[30 * w + 12], 255);
  assert.deepEqual(bounds(main), { x: 10, y: 10, w: 40, h: 40 });
});

/* ---------- refinement ---------- */

test('refine: default settings keep a clean mask unchanged', () => {
  const { image, truth } = scene();
  const out = refineMask(truth, image, DEFAULT_REFINE);
  assert.ok(mad(out.data, truth.data) < 12, `mean difference ${mad(out.data, truth.data)}`);
  assert.ok(iou(out.data, truth.data) > 0.99);
});

test('refine: threshold, invert and opacity do what they say', () => {
  const ramp = { width: 256, height: 1, data: new Uint8Array(256).map((_, i) => i) };
  const img = { width: 256, height: 1, data: new Uint8ClampedArray(256 * 4).fill(255) };
  const hard = refineMask(ramp, img, { ...DEFAULT_REFINE, threshold: 70, softness: 0 });
  assert.equal(hard.data[150], 0);
  assert.equal(hard.data[200], 255);
  const inv = refineMask(ramp, img, { ...DEFAULT_REFINE, softness: 100, invert: true });
  assert.equal(inv.data[0], 255);
  assert.equal(inv.data[255], 0);
  const half = refineMask(ramp, img, { ...DEFAULT_REFINE, softness: 100, opacity: 50 });
  assert.ok(Math.abs(half.data[255] - 128) <= 1);
});

test('refine: grow and shrink move the edge by the given radius', () => {
  const a = disc(100, 100, 50, 50, 20);
  const base = count(a.data);
  const grown = shiftMask(a, 5);
  const shrunk = shiftMask(a, -5);
  const area = (r: number) => Math.PI * r * r;
  assert.ok(Math.abs(count(grown.data) - area(25)) / area(25) < 0.05, `grown ${count(grown.data)}`);
  assert.ok(Math.abs(count(shrunk.data) - area(15)) / area(15) < 0.06, `shrunk ${count(shrunk.data)}`);
  assert.ok(count(grown.data) > base && count(shrunk.data) < base);
  // distances are in original-image pixels: half-size working copy → half the radius
  const { image } = scene(100, 100);
  const g2 = refineMask(a, image, { ...DEFAULT_REFINE, shift: 10 }, 0.5);
  assert.ok(Math.abs(count(g2.data) - count(grown.data)) / count(grown.data) < 0.03);
});

test('refine: feather softens, smoothing keeps a hard edge, holes fill', () => {
  const { image, truth } = scene();
  const soft = refineMask(truth, image, { ...DEFAULT_REFINE, feather: 6 });
  const partial = (a: Uint8Array) => a.reduce((n, v) => n + (v > 10 && v < 245 ? 1 : 0), 0);
  assert.ok(partial(soft.data) > partial(truth.data) * 2);
  const filled = refineMask(truth, image, { ...DEFAULT_REFINE, holes: 'all' });
  assert.equal(filled.data[60 * 160 + 80], 255, 'the square hole in the disc is filled');
  assert.ok(normalizeRefine({ feather: 999, holes: 'x', spillColor: 'javascript:' }).feather === 40);
  assert.equal(normalizeRefine({ holes: 'x' }).holes, 'off');
  assert.equal(normalizeRefine({ spillColor: 'url(x)' }).spillColor, 'auto');
});

test('edge-aware refinement snaps a blurry AI edge to the real outline', () => {
  const { image, truth } = scene(200, 150);
  const blurry = blurryMask(truth, 5);
  // fair baseline: the same threshold ramp without edge-aware refinement
  const before = mad(refineMask(blurry, image, { ...DEFAULT_REFINE, softness: 60 }).data, truth.data);
  const guided = refineMask(blurry, image, { ...DEFAULT_REFINE, edgeAware: 4, detail: 90, softness: 60 });
  const after = mad(guided.data, truth.data);
  assert.ok(after < before * 0.75, `error ${before.toFixed(2)} → ${after.toFixed(2)}`);
  // flat areas stay flat
  const I = grayOf(image);
  const p = new Float32Array(I.length).fill(1);
  const q = guidedFilter(I, p, 200, 150, 4, 1e-3);
  assert.ok(Math.abs(q[5000] - 1) < 1e-3);
});

/* ---------- engines without AI ---------- */

test('chroma key separates a green-screen subject accurately', () => {
  const { image, truth } = scene(200, 150);
  const bg = detectBackground(image);
  assert.ok(bg.flat && bg.screen, 'border detected as a green screen');
  const m = chromaKey(image, [20, 190, 60], 22, 14);
  assert.ok(iou(m.data, truth.data) > 0.97, `IoU ${iou(m.data, truth.data).toFixed(3)}`);
});

test('colour removal: connected areas only vs everywhere', () => {
  const { image, truth } = scene(160, 120, [240, 240, 240], [40, 40, 200], 2, false);
  // paint the hole in the subject the background colour: contiguous removal must not reach it
  const g = colourSimilarity(image, [{ x: 0, y: 0, color: '#f0f0f0' }], 10, 6, false);
  const c = colourSimilarity(image, [{ x: 0, y: 0, color: '#f0f0f0' }], 10, 6, true);
  const hole = 60 * 160 + 80;
  assert.equal(g.data[hole], 0, 'global removal clears the enclosed hole');
  assert.equal(c.data[hole], 255, 'connected removal leaves it');
  assert.ok(iou(g.data, truth.data) > 0.95);
});

test('decontamination removes background colour from edge pixels; despill limits green', () => {
  const { image, truth } = scene(200, 150);
  const edgeIdx: number[] = [];
  truth.data.forEach((v, i) => v > 40 && v < 215 && edgeIdx.push(i));
  const greenness = (d: Uint8ClampedArray) => edgeIdx.reduce((s, i) => s + (d[i * 4 + 1] - Math.max(d[i * 4], d[i * 4 + 2])), 0) / edgeIdx.length;
  const clean = decontaminate(image, truth, 1);
  assert.ok(greenness(clean.data) < greenness(image.data) - 30, `${greenness(image.data).toFixed(1)} → ${greenness(clean.data).toFixed(1)}`);
  const ds = despill(image, truth, [20, 190, 60], 1, 'all');
  for (const i of edgeIdx) assert.ok(ds.data[i * 4 + 1] <= Math.max(ds.data[i * 4], ds.data[i * 4 + 2]) + 1);
  assert.deepEqual(despill(image, truth, [128, 128, 128], 1, 'all').data, image.data, 'a grey key changes nothing');
  const viaRefine = cleanColours(image, truth, { ...DEFAULT_REFINE, despill: 100, despillArea: 'all' }, 1, '#14be3c');
  assert.ok(greenness(viaRefine.data) < greenness(image.data));
});

/* ---------- manual edits ---------- */

test('erase and restore brushes edit the final mask without touching the refined mask', () => {
  const w = 50;
  const h = 50;
  const refined = { width: w, height: h, data: new Uint8Array(w * h).fill(255) };
  const layer = editLayer(w, h);
  const erase = new Stroke(layer, 0);
  erase.lineTo(10, 25, { radius: 4, hardness: 100, opacity: 100, feather: 0 });
  erase.lineTo(40, 25, { radius: 4, hardness: 100, opacity: 100, feather: 0 });
  const p1 = erase.finish();
  assert.ok(p1);
  let final = applyEdits(refined, layer);
  assert.equal(final[25 * w + 25], 0);
  assert.equal(final[5 * w + 25], 255);
  assert.equal(refined.data[25 * w + 25], 255, 'refined mask untouched');
  const restore = new Stroke(layer, 255);
  restore.dab(25, 25, { radius: 3, hardness: 100, opacity: 100, feather: 0 });
  const p2 = restore.finish();
  final = applyEdits(refined, layer);
  assert.equal(final[25 * w + 25], 255);
  // undo / redo
  applyPatch(layer, p2!, 'undo');
  assert.equal(applyEdits(refined, layer)[25 * w + 25], 0);
  applyPatch(layer, p1!, 'undo');
  assert.equal(applyEdits(refined, layer)[25 * w + 25], 255);
  applyPatch(layer, p1!, 'redo');
  applyPatch(layer, p2!, 'redo');
  assert.equal(applyEdits(refined, layer)[25 * w + 25], 255);
  assert.equal(applyEdits(refined, layer)[25 * w + 12], 0);
});

test('brush opacity does not build up within one stroke, but does across strokes', () => {
  const w = 40;
  const refined = { width: w, height: w, data: new Uint8Array(w * w).fill(255) };
  const layer = editLayer(w, w);
  const s = new Stroke(layer, 0);
  for (let k = 0; k < 10; k++) s.dab(20, 20, { radius: 5, hardness: 100, opacity: 50, feather: 0 });
  s.finish();
  assert.ok(Math.abs(applyEdits(refined, layer)[20 * w + 20] - 128) <= 1);
  const s2 = new Stroke(layer, 0);
  s2.dab(20, 20, { radius: 5, hardness: 100, opacity: 50, feather: 0 });
  s2.finish();
  assert.ok(Math.abs(applyEdits(refined, layer)[20 * w + 20] - 64) <= 1);
  // soft brush: centre full, edge partial
  const l2 = editLayer(w, w);
  const soft = new Stroke(l2, 0);
  soft.dab(20, 20, { radius: 8, hardness: 0, opacity: 100, feather: 4 });
  const f = applyEdits(refined, l2);
  assert.ok(f[20 * w + 20] < 10 && f[20 * w + 30] > 60 && f[20 * w + 30] < 250);
});

test('selections: rectangle, polygon, wand, add / subtract / invert', () => {
  const w = 100;
  const h = 80;
  const r = rectSelection(w, h, { x: 10, y: 10, w: 30, h: 20 });
  assert.equal(count(r.data), 600);
  const tri = polygonSelection(w, h, [
    [0, 0],
    [80, 0],
    [0, 80],
  ]);
  assert.ok(Math.abs(count(tri.data) - 3200) < 120, `triangle ${count(tri.data)}`);
  const both = combine(r, rectSelection(w, h, { x: 60, y: 10, w: 10, h: 10 }), 'add');
  assert.equal(count(both.data), 700);
  const less = combine(both, rectSelection(w, h, { x: 10, y: 10, w: 10, h: 20 }), 'subtract');
  assert.equal(count(less.data), 500);
  assert.equal(count(invertSelection(less).data), w * h - 500);
  const { image } = scene(160, 120, [240, 240, 240], [40, 40, 200], 0);
  const wandC = colourSelection(image, 2, 2, 8, true);
  const wandG = colourSelection(image, 2, 2, 8, false);
  assert.equal(wandC.data[60 * 160 + 80], 0, 'connected wand stops at the subject');
  assert.equal(wandG.data[60 * 160 + 80], 255, 'global picks the same colour inside');
  // fill a selection as an erase edit
  const layer = editLayer(w, h);
  const st = new Stroke(layer, 0);
  st.fillSelection(r);
  const refined = { width: w, height: h, data: new Uint8Array(w * h).fill(255) };
  assert.equal(count(applyEdits(refined, layer)), w * h - 600);
});

test('history: undo/redo order, merging slider drags and the memory cap', () => {
  const h = new History<number>(1000, 50, 900);
  h.push({ label: 'a', data: 1, bytes: 100 });
  h.push({ label: 'b', data: 2, bytes: 100, tag: 'slider', at: 1000 });
  h.push({ label: 'b', data: 3, bytes: 100, tag: 'slider', at: 1500 }, (o, n) => o * 10 + n);
  assert.equal(h.past.length, 2);
  assert.equal(h.past[1].data, 23);
  assert.equal(h.undo()?.data, 23);
  assert.equal(h.redo()?.data, 23);
  h.undo();
  h.push({ label: 'c', data: 4, bytes: 100 });
  assert.equal(h.future.length, 0, 'a new step clears redo');
  for (let i = 0; i < 20; i++) h.push({ label: 'big', data: i, bytes: 300 });
  assert.ok(h.bytes <= 1000, `kept ${h.bytes} bytes`);
});

/* ---------- output ---------- */

test('compose: cut-out uses mask × source alpha; background extract is the complement', () => {
  const { image, truth } = scene(40, 30);
  image.data[3] = 128; // the source pixel itself is half transparent
  const fg = cutout(image, truth.data);
  const bg = cutout(image, truth.data, null, 'background');
  assert.equal(fg[3], 0);
  assert.equal(bg[3], 128);
  const mid = (15 * 40 + 20) * 4;
  assert.equal(fg[mid + 3] + bg[mid + 3], 255);
  const e = edgePixels(image, truth.data);
  assert.equal(e.length, 40 * 30 * 4);
});

/* ---------- AI pre/post-processing ---------- */

test('AI input: normalised CHW tensor, transparent pixels on white, SAM padding', () => {
  const data = new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 0, 0]);
  const t = toTensor({ width: 2, height: 1, data }, 2, 1, [0.5, 0.5, 0.5], [1, 1, 1]);
  assert.equal(t.length, 6);
  assert.equal(t[0], 0.5); // red channel of the red pixel
  assert.equal(t[1], 0.5); // transparent pixel → white
  assert.equal(t[2], -0.5); // green of red pixel
  const padded = toTensor({ width: 2, height: 1, data }, 2, 1, [0, 0, 0], [1, 1, 1], { width: 4, height: 4 });
  assert.equal(padded.length, 48);
  assert.equal(padded[3], 0, 'padding is zero');
  const out = normaliseOutput(new Float32Array([2, 4, 6]), 'minmax');
  assert.deepEqual([...out], [0, 0.5, 1]);
  assert.ok(Math.abs(normaliseOutput(new Float32Array([0]), 'sam')[0] - 0.5) < 1e-6);
});

test('AI models: sizes, pinned URLs and genuinely different quality levels', () => {
  for (const m of Object.values(MODELS)) {
    assert.match(m.revision, /^[0-9a-f]{40}$/);
    assert.match(m.sha256, /^[0-9a-f]{64}$/);
    assert.ok(/Apache-2\.0|MIT/.test(m.licence));
    assert.ok(modelUrl(m).startsWith(`https://huggingface.co/${m.repo}/resolve/${m.revision}/`));
  }
  assert.equal(modelUrl(MODELS.modnet, 'https://cdn.example.com/models/'), `https://cdn.example.com/models/Xenova/modnet/resolve/${MODELS.modnet.revision}/onnx/model.onnx`);
  for (const gpu of [false, true]) {
    const plans = (['fast', 'balanced', 'high'] as const).map((q) => aiPlan('general', q, gpu));
    assert.equal(new Set(plans.map((p) => `${p.model}|${p.edgeAware}`)).size, 3);
    // each backend gets models that run well on it; fast is CPU-only
    assert.equal(MODELS[plans[0].model].gpu, false);
    for (const p of plans.slice(1)) assert.equal(MODELS[p.model].gpu, gpu);
  }
  const portrait = (['fast', 'balanced', 'high'] as const).map((q) => aiPlan('portrait', q));
  assert.equal(new Set(portrait.map((p) => `${p.size}|${p.edgeAware}`)).size, 3);
  const mod = inputSize(MODELS.modnet, 1280, 1918);
  assert.equal(mod.width % 32, 0);
  assert.equal(mod.height % 32, 0);
  assert.equal(mod.width, 512);
  assert.deepEqual(inputSize(MODELS['isnet-q8'], 300, 900), { width: 1024, height: 1024 });
});

test('SAM: points scale to the 1024 frame and the mask is cropped to the image', () => {
  const { coords, labels, width, height } = samPoints([{ x: 0.5, y: 0.25, positive: true }, { x: 1, y: 1, positive: false }], 2000, 1000);
  assert.equal(width, 1024);
  assert.equal(height, 512);
  assert.deepEqual([...coords], [512, 128, 1024, 512]);
  assert.deepEqual([...labels].map(Number), [1, 0]);
  const logits = new Float32Array(256 * 256).map((_, i) => i % 256);
  const c = samCrop(logits, 1024, 512);
  assert.equal(c.width, 256);
  assert.equal(c.height, 128);
  assert.equal(bestMask([0.2, 0.9, 0.5]), 1);
});

/* ---------- presets ---------- */

test('presets differ in real settings and survive a round trip', () => {
  const keys = new Set(PRESETS.map((p) => JSON.stringify(applyPreset(p, DEFAULT_ENGINE, '#00ff00'))));
  assert.equal(keys.size, PRESETS.length, 'no two presets are the same');
  for (const p of PRESETS) {
    const { engine, refine } = applyPreset(p, DEFAULT_ENGINE, '#ffffff');
    assert.equal(matchPreset(engine, refine), p.id, p.id);
  }
  const g = applyPreset(PRESETS.find((p) => p.id === 'greenscreen')!, DEFAULT_ENGINE, '#11cc33');
  assert.equal(g.engine.engine, 'chroma');
  assert.equal(g.engine.keyColor, '#11cc33');
  const junk = normalizeEngine({ engine: 'eval', quality: 9, keyColor: 'red', samples: [{ color: '#zzz' }, { x: 9, y: -2, color: '#ffffff' }], subjects: 'x' });
  assert.equal(junk.engine, 'ai');
  assert.equal(junk.quality, 'balanced');
  assert.equal(junk.keyColor, DEFAULT_ENGINE.keyColor);
  assert.deepEqual(junk.samples, [{ x: 1, y: 0, color: '#ffffff' }]);
  assert.deepEqual(junk.subjects, []);
});

/* ---------- design (phase 2) ---------- */
import { DEFAULT_DESIGN, alphaBounds, flatten, isDesigned, layoutDesign, normalizeDesign, renderDesign } from '../core/design';
import type { Raster } from '../core/types';

/** A red square subject (20×20 at 30,40) on a transparent 100×100 cut-out. */
const squareCut = (): Raster => {
  const data = new Uint8ClampedArray(100 * 100 * 4);
  for (let y = 40; y < 60; y++)
    for (let x = 30; x < 50; x++) {
      const p = (y * 100 + x) * 4;
      data[p] = 220;
      data[p + 3] = 255;
    }
  return { width: 100, height: 100, data };
};
const at = (r: Raster, x: number, y: number) => Array.from(r.data.subarray((y * r.width + x) * 4, (y * r.width + x) * 4 + 4));

test('design: settings are validated, and a plain design changes nothing', () => {
  assert.deepEqual(normalizeDesign(null), DEFAULT_DESIGN);
  const d = normalizeDesign({ bg: 'image', shadowOpacity: 900, colour: 'red', canvas: 'nope', scale: -5 });
  assert.equal(d.bg, 'none', 'a background picture is not stored between visits');
  assert.equal(d.shadowOpacity, 100);
  assert.equal(d.colour, DEFAULT_DESIGN.colour);
  assert.equal(d.canvas, 'original');
  assert.equal(d.scale, 20);
  assert.equal(isDesigned(DEFAULT_DESIGN), false);
  const cut = squareCut();
  const out = renderDesign({ cut, photo: null, bgImage: null, design: DEFAULT_DESIGN, scale: 1 });
  assert.equal(out.width, 100);
  assert.deepEqual(at(out, 35, 45), at(cut, 35, 45));
  assert.equal(at(out, 5, 5)[3], 0);
});

test('design: colour background, fit and fixed canvases place the subject', () => {
  const cut = squareCut();
  assert.deepEqual(alphaBounds(cut), { x: 30, y: 40, w: 20, h: 20 });
  const white = renderDesign({ cut, photo: null, bgImage: null, design: { ...DEFAULT_DESIGN, bg: 'colour', colour: '#ffffff' }, scale: 1 });
  assert.deepEqual(at(white, 5, 5), [255, 255, 255, 255]);
  assert.deepEqual(at(white, 40, 50), [220, 0, 0, 255]);

  const fit = layoutDesign({ ...DEFAULT_DESIGN, canvas: 'fit', padding: 10 }, 100, 100, alphaBounds(cut));
  assert.equal(fit.width, 24);
  assert.equal(fit.x, 2);

  const sq = layoutDesign({ ...DEFAULT_DESIGN, canvas: 'square', padding: 0 }, 100, 100, alphaBounds(cut));
  assert.equal(sq.width, 1080);
  assert.ok(Math.abs(sq.w - 1080) < 1e-6, 'fills the square without padding');
  const floor = layoutDesign({ ...DEFAULT_DESIGN, canvas: 'landscape', padding: 10, align: 'bottom' }, 100, 100, alphaBounds(cut));
  assert.ok(Math.abs(floor.y + floor.h - (1080 - 108)) < 1e-6, 'sits on the floor above the padding');

  const preview = renderDesign({ cut, photo: null, bgImage: null, design: { ...DEFAULT_DESIGN, canvas: 'square' }, maxSide: 200 });
  assert.equal(preview.width, 200);
});

test('design: shadow, outline and subject colour', () => {
  const cut = squareCut();
  const shadow = renderDesign({ cut, photo: null, bgImage: null, design: { ...DEFAULT_DESIGN, shadow: 'drop', shadowOpacity: 100, shadowBlur: 0, shadowX: 100, shadowY: 100 }, scale: 1 });
  // offset = 18% of the 20 px subject ≈ 4 px down-right: a dark pixel just outside the square
  assert.ok(at(shadow, 52, 62)[3] > 200, 'shadow outside the subject');
  assert.deepEqual(at(shadow, 40, 50), [220, 0, 0, 255], 'subject stays on top');

  const outlined = renderDesign({ cut, photo: null, bgImage: null, design: { ...DEFAULT_DESIGN, outline: 100, outlineColour: '#00ff00' }, scale: 1 });
  assert.deepEqual(at(outlined, 50, 50).slice(0, 3), [0, 255, 0], 'ring right next to the subject');
  assert.equal(at(outlined, 60, 50)[3], 0, 'and nothing far away');

  const grey = renderDesign({ cut, photo: null, bgImage: null, design: { ...DEFAULT_DESIGN, saturation: -100 }, scale: 1 });
  const [r, g, b] = at(grey, 40, 50);
  assert.ok(r === g && g === b, 'colour −100 is black and white');

  const flat = flatten(squareCut());
  assert.deepEqual(at(flat, 5, 5), [255, 255, 255, 255]);
});
