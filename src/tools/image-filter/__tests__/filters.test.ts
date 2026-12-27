/*
 * Engine tests: every filter really does something, every range control really changes the
 * result, filters are different from each other, and adjustments behave.
 * Run: npm run test:image-filter
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_ADJUST, applyAdjustments, curveLut, histogram, isNeutral, levelsLut, type Adjustments } from '../engine/adjust';
import { render, runFilter } from '../engine/pipeline';
import { CATEGORIES, FILTERS, getFilter, paramsFor, searchFilters } from '../engine/registry';
import { CATEGORY_ORDER, defaultsOf, type Img, type Params } from '../engine/types';

/** A small synthetic "photo": sky gradient, a sun, a red and a blue shape, a dark ground and fine stripes. */
const photo = (w = 360, h = 270): Img => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      let r = 90 + (x / w) * 80;
      let g = 140 + (y / h) * 60;
      let b = 230 - (y / h) * 90;
      if (Math.hypot(x - w * 0.75, y - h * 0.25) < h * 0.12) [r, g, b] = [255, 240, 200];
      if (x > w * 0.15 && x < w * 0.4 && y > h * 0.4 && y < h * 0.8) [r, g, b] = [200, 40, 50];
      if (Math.hypot(x - w * 0.6, y - h * 0.65) < h * 0.15) [r, g, b] = [30, 70, 180];
      if (y > h * 0.82) [r, g, b] = [40 + ((x * 7) % 30), 50, 30];
      if (x > w * 0.85 && y > h * 0.4 && y < h * 0.8 && x % 3 === 0) [r, g, b] = [20, 20, 20];
      // foliage-like texture on the left and gentle sensor noise everywhere, like a real photo
      if (x < w * 0.12 && y < h * 0.8) {
        const t = Math.sin(x * 1.7 + Math.sin(y * 0.9) * 3) * Math.cos(y * 1.3 + x * 0.4);
        [r, g, b] = [60 + t * 40, 120 + t * 50, 50 + t * 20];
      }
      const n = (((x * 73856093) ^ (y * 19349663)) % 13) - 6;
      r += n;
      g += n;
      b += n;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  return { width: w, height: h, data };
};

const SRC = photo();
/** Mean absolute difference per channel value (0–255). */
const diff = (a: Img, b: Img) => {
  let s = 0;
  for (let i = 0; i < a.data.length; i += 4) s += Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]);
  return s / ((a.data.length / 4) * 3);
};
const run = (id: string, params?: Params, img = SRC) => runFilter(img, { id, params: paramsFor(id, params), amount: 100 }, 7);

test('registry: over 100 filters in 12 categories, with unique ids and complete definitions', () => {
  assert.ok(FILTERS.length >= 100, `only ${FILTERS.length} filters`);
  assert.equal(new Set(FILTERS.map((f) => f.id)).size, FILTERS.length, 'duplicate filter id');
  assert.equal(new Set(FILTERS.map((f) => f.name.toLowerCase())).size, FILTERS.length, 'duplicate filter name');
  assert.equal(CATEGORIES.length, 12);
  for (const c of CATEGORIES) assert.ok(c.count >= 8, `${c.id} has only ${c.count}`);
  for (const f of FILTERS) {
    assert.ok(CATEGORY_ORDER.includes(f.category), f.id);
    assert.ok(f.name && f.description.length > 15, `${f.id} needs a name and description`);
    assert.ok(f.params.length > 0, `${f.id} has no controls`);
    assert.equal(getFilter(f.id), f);
    assert.equal(new Set(f.params.map((p) => p.key)).size, f.params.length, `${f.id} repeats a param key`);
    for (const p of f.params) {
      if (p.type === 'range') assert.ok(p.min < p.max && p.default >= p.min && p.default <= p.max, `${f.id}.${p.key} default out of range`);
      if (p.type === 'select') assert.ok(p.options.some((o) => o.value === p.default), `${f.id}.${p.key} default not an option`);
      if (p.type === 'color') assert.match(p.default, /^#[0-9a-f]{6}$/i);
    }
  }
});

test('every filter changes the picture, keeps its size, and repeats exactly', () => {
  for (const f of FILTERS) {
    const out = run(f.id);
    assert.equal(out.width, SRC.width, f.id);
    assert.equal(out.height, SRC.height, f.id);
    assert.equal(out.data.length, SRC.data.length, f.id);
    assert.ok(diff(out, SRC) > 1.5, `${f.id} barely changes the image (${diff(out, SRC).toFixed(2)})`);
    assert.equal(diff(out, run(f.id)), 0, `${f.id} is not repeatable`);
  }
  // the original must never be modified
  assert.equal(diff(SRC, photo()), 0);
});

test('every slider, switch and choice of every filter changes the result', () => {
  const dead: string[] = [];
  for (const f of FILTERS) {
    const base = defaultsOf(f.params);
    for (const p of f.params) {
      const variants: Params[] = [];
      if (p.type === 'range') variants.push({ ...base, [p.key]: p.min }, { ...base, [p.key]: p.max }, { ...base, [p.key]: p.min + Math.round((p.max - p.min) / 2 / (p.step ?? 1)) * (p.step ?? 1) });
      if (p.type === 'toggle') variants.push({ ...base, [p.key]: false }, { ...base, [p.key]: true });
      if (p.type === 'select') for (const o of p.options) variants.push({ ...base, [p.key]: o.value });
      if (p.type === 'color') variants.push({ ...base, [p.key]: '#000000' }, { ...base, [p.key]: '#ffee00' });
      const outs = variants.map((v) => {
        try {
          return run(f.id, v);
        } catch (e) {
          throw new Error(`${f.id} crashed with ${JSON.stringify(v)}: ${(e as Error).message}`);
        }
      });
      // each variant must differ from at least one other (select: all options distinct)
      const flat = p.type === 'select' ? outs.some((o, i) => outs.some((q, j) => j > i && diff(o, q) < 0.05)) : outs.every((o, i) => outs.every((q, j) => j <= i || diff(o, q) < 0.05));
      if (flat) dead.push(`${f.id}.${p.key}`);
    }
  }
  assert.deepEqual(dead, [], `controls with no visible effect: ${dead.join(', ')}`);
});

test('filters are all different from each other', () => {
  const outs = FILTERS.map((f) => run(f.id));
  const same: string[] = [];
  for (let i = 0; i < outs.length; i++) for (let j = i + 1; j < outs.length; j++) if (diff(outs[i], outs[j]) < 1) same.push(`${FILTERS[i].id} ≈ ${FILTERS[j].id}`);
  assert.deepEqual(same, []);
});

test('filters look the same at preview size and full size (sizes scale with the picture)', () => {
  // render at 1× and 2×, shrink the 2× result, compare: differences must stay small for size-based filters
  const small = photo(200, 150);
  const big = photo(400, 300);
  const shrink = (img: Img): Img => {
    const w = img.width / 2;
    const h = img.height / 2;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        for (let c = 0; c < 4; c++) {
          const a = (2 * y * img.width + 2 * x) * 4 + c;
          data[(y * w + x) * 4 + c] = (img.data[a] + img.data[a + 4] + img.data[a + img.width * 4] + img.data[a + img.width * 4 + 4]) / 4;
        }
    return { width: w, height: h, data };
  };
  for (const id of ['gaussian-blur', 'pixelate', 'vignette', 'swirl', 'tilt-shift', 'bloom']) {
    const d = diff(run(id, undefined, small), shrink(run(id, undefined, big)));
    assert.ok(d < 14, `${id} looks different at another size (${d.toFixed(1)})`);
  }
});

test('search finds filters by name, purpose and category', () => {
  assert.ok(searchFilters('sketch').some((f) => f.id === 'pencil-sketch'));
  assert.ok(searchFilters('VHS').some((f) => f.id === 'vhs'));
  assert.ok(searchFilters('glitch').length >= 10);
  assert.equal(searchFilters('').length, FILTERS.length);
});

test('paramsFor fills defaults and drops wrong types', () => {
  const p = paramsFor('pixelate', { size: 'big', nonsense: 3 } as unknown as Params);
  assert.equal(typeof p.size, 'number');
  assert.ok(!('nonsense' in p));
  assert.deepEqual(paramsFor('missing'), {});
});

const adj = (patch: (a: Adjustments) => void): Adjustments => {
  const a = structuredClone(DEFAULT_ADJUST);
  patch(a);
  return a;
};
const adjusted = (a: Adjustments) => applyAdjustments({ ...SRC, data: new Uint8ClampedArray(SRC.data) }, a, 0.12);
const mean = (img: Img, c: number) => {
  let s = 0;
  for (let i = c; i < img.data.length; i += 4) s += img.data[i];
  return s / (img.data.length / 4);
};

test('adjustments: neutral is a no-op and every slider does what it says', () => {
  assert.ok(isNeutral(DEFAULT_ADJUST));
  assert.equal(diff(adjusted(DEFAULT_ADJUST), SRC), 0);
  const L = (img: Img) => (mean(img, 0) + mean(img, 1) + mean(img, 2)) / 3;
  assert.ok(L(adjusted(adj((a) => (a.light.exposure = 50)))) > L(SRC) + 10, 'exposure brightens');
  assert.ok(L(adjusted(adj((a) => (a.light.brightness = -50)))) < L(SRC) - 10, 'brightness darkens');
  assert.ok(mean(adjusted(adj((a) => (a.colour.temperature = 80))), 0) > mean(SRC, 0) + 5, 'warmth adds red');
  assert.ok(mean(adjusted(adj((a) => (a.colour.temperature = 80))), 2) < mean(SRC, 2) - 5, 'warmth removes blue');
  assert.ok(mean(adjusted(adj((a) => (a.colour.tint = 80))), 1) < mean(SRC, 1) - 5, 'tint to magenta removes green');
  const satOf = (img: Img) => {
    let s = 0;
    for (let i = 0; i < img.data.length; i += 4) s += Math.max(img.data[i], img.data[i + 1], img.data[i + 2]) - Math.min(img.data[i], img.data[i + 1], img.data[i + 2]);
    return s;
  };
  assert.ok(satOf(adjusted(adj((a) => (a.colour.saturation = -100)))) < satOf(SRC) * 0.05, 'saturation −100 is grey');
  assert.ok(satOf(adjusted(adj((a) => (a.colour.vibrance = 80)))) > satOf(SRC), 'vibrance adds colour');
  const spread = (img: Img) => {
    const h = histogram(img);
    let lo = 0;
    let hi = 255;
    while (h.l[lo] === 0) lo++;
    while (h.l[hi] === 0) hi--;
    return hi - lo;
  };
  assert.ok(spread(adjusted(adj((a) => (a.light.contrast = -60)))) < spread(SRC), 'lower contrast narrows tones');
  // every single control changes something
  const sliders: [string, (a: Adjustments) => void][] = [
    ['exposure', (a) => (a.light.exposure = 40)],
    ['brightness', (a) => (a.light.brightness = 40)],
    ['contrast', (a) => (a.light.contrast = 40)],
    ['highlights', (a) => (a.light.highlights = -60)],
    ['shadows', (a) => (a.light.shadows = 60)],
    ['whites', (a) => (a.light.whites = 50)],
    ['blacks', (a) => (a.light.blacks = 50)],
    ['gamma', (a) => (a.light.gamma = 50)],
    ['temperature', (a) => (a.colour.temperature = 40)],
    ['tint', (a) => (a.colour.tint = 40)],
    ['vibrance', (a) => (a.colour.vibrance = 60)],
    ['saturation', (a) => (a.colour.saturation = 40)],
    ['hue', (a) => (a.colour.hue = 90)],
    ['clarity', (a) => (a.detail.clarity = 80)],
    ['sharpness', (a) => (a.detail.sharpness = 80)],
    ['noise reduction', (a) => (a.detail.noise = 80)],
    ['curves', (a) => (a.curves.rgb = [[0, 0], [128, 170], [255, 255]])],
    ['red curve', (a) => (a.curves.r = [[0, 30], [255, 255]])],
    ['levels', (a) => (a.levels = { ...a.levels, inBlack: 40, gamma: 1.4 })],
    ['colour balance', (a) => (a.balance.shadows = [0, 0, 60])],
    ['gradient map', (a) => (a.gradient.on = true)],
  ];
  for (const [name, fn] of sliders) {
    const a = adj(fn);
    assert.ok(!isNeutral(a), `${name} counted as neutral`);
    assert.ok(diff(adjusted(a), SRC) > 0.5, `${name} has no effect`);
  }
});

test('curves and levels tables', () => {
  const id = curveLut([[0, 0], [255, 255]]);
  for (let i = 0; i < 256; i++) assert.equal(id[i], i);
  const s = curveLut([[0, 0], [64, 40], [192, 215], [255, 255]]);
  for (let i = 1; i < 256; i++) assert.ok(s[i] >= s[i - 1], 'curve must not fold back');
  assert.ok(s[64] < 64 && s[192] > 192, 'S-curve adds contrast');
  const lv = levelsLut({ inBlack: 50, inWhite: 200, gamma: 1, outBlack: 10, outWhite: 240 });
  assert.equal(lv[0], 10);
  assert.equal(lv[50], 10);
  assert.equal(lv[200], 240);
  assert.equal(lv[255], 240);
});

test('pipeline: amount mixes the filter with the original, and render never touches the source', () => {
  const full = render(SRC, { adjust: DEFAULT_ADJUST, layers: [{ id: 'invert', params: {}, amount: 100 }], seed: 1 });
  const half = render(SRC, { adjust: DEFAULT_ADJUST, layers: [{ id: 'invert', params: {}, amount: 50 }], seed: 1 });
  const none = render(SRC, { adjust: DEFAULT_ADJUST, layers: [{ id: 'invert', params: {}, amount: 0 }], seed: 1 });
  assert.equal(diff(none, SRC), 0);
  assert.ok(Math.abs(diff(half, SRC) - diff(full, SRC) / 2) < 1.5);
  assert.equal(diff(SRC, photo()), 0);
});
