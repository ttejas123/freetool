/*
 * Colour engine tests: reference values, round trips, gamut mapping, parsing, formatting,
 * ΔE2000 (Sharma et al. test data), WCAG contrast, mixing, generators and extraction.
 * Run: npm run test:color-palette
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contrast, wcag } from '../engine/contrast';
import { deltaE2000 } from '../engine/difference';
import { DEFAULT_EXTRACT, extractPalette } from '../engine/extract';
import { formatColor, toHex } from '../engine/format';
import { gamutOf, inGamut, maxChroma, toGamut } from '../engine/gamut';
import { GENERATORS, generatePalette } from '../engine/generate';
import { mix } from '../engine/mix';
import { NAMED } from '../engine/names';
import { findColors, parseColor } from '../engine/parse';
import { rng } from '../engine/random';
import { SPACES, color, convert, type Color } from '../engine/spaces';

const near = (a: number, b: number, tol: number, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} vs ${b} (±${tol})`);
const hex = (s: string) => parseColor(s)!;

test('reference values (CSS Color 4)', () => {
  const red = color('srgb', [1, 0, 0]);
  const ok = convert(red, 'oklch').coords;
  near(ok[0], 0.627955, 1e-5, 'L');
  near(ok[1], 0.257683, 1e-5, 'C');
  near(ok[2], 29.2339, 1e-3, 'H');
  const lab = convert(red, 'lab').coords;
  near(lab[0], 54.2905, 2e-3);
  near(lab[1], 80.8049, 2e-3);
  near(lab[2], 69.891, 2e-3);
  const white = convert(color('srgb', [1, 1, 1]), 'oklab').coords;
  near(white[0], 1, 1e-6);
  near(white[1], 0, 1e-6);
  near(white[2], 0, 1e-6);
  const lime = convert(color('srgb', [0, 1, 0]), 'oklch').coords;
  near(lime[0], 0.86644, 1e-4);
  near(lime[1], 0.29483, 1e-4);
  near(lime[2], 142.495, 1e-2);
  // grey has no hue
  assert.ok(Number.isNaN(convert(color('srgb', [0.5, 0.5, 0.5]), 'oklch').coords[2]));
  // the reddest Display P3 red, seen in sRGB terms, is outside sRGB
  const p3 = convert(color('display-p3', [1, 0, 0]), 'srgb').coords;
  near(p3[0], 1.093, 2e-3);
  near(p3[1], -0.2267, 2e-3);
  near(p3[2], -0.1501, 2e-3);
});

test('round trips through every space', () => {
  const r = rng(7);
  for (let i = 0; i < 400; i++) {
    const c = color('srgb', [r(), r(), r()], 1);
    for (const s of SPACES) {
      const back = convert(convert(c, s), 'srgb').coords;
      for (let j = 0; j < 3; j++) near(back[j], c.coords[j], 1e-9, `via ${s}`);
    }
  }
});

test('gamut checks and CSS gamut mapping', () => {
  const p3red = color('display-p3', [1, 0, 0]);
  assert.equal(inGamut(p3red, 'srgb'), false);
  assert.equal(inGamut(p3red, 'display-p3'), true);
  assert.equal(gamutOf(p3red), 'display-p3');
  assert.equal(gamutOf(color('oklch', [0.7, 0.4, 150])), 'wider');
  for (const c of [p3red, color('oklch', [0.7, 0.4, 150]), color('oklch', [0.4, 0.35, 280]), color('lab', [60, 120, -90])]) {
    const m = toGamut(c, 'srgb');
    assert.ok(inGamut(m, 'srgb', 1e-6), 'mapped colour is in sRGB');
    const a = convert(c, 'oklch').coords;
    const b = convert(m, 'oklch').coords;
    near(b[0], a[0], 0.03, 'lightness kept');
    const dh = Math.abs(((b[2] - a[2] + 540) % 360) - 180);
    assert.ok(dh < 6, `hue kept (${dh}°)`);
  }
  assert.deepEqual(toGamut(color('oklch', [1.2, 0.1, 10])).coords, [1, 1, 1]);
  const mc = maxChroma(0.6, 30);
  assert.ok(inGamut(color('oklch', [0.6, mc, 30])) && !inGamut(color('oklch', [0.6, mc + 0.01, 30])));
});

test('parsing CSS colours', () => {
  const target = '#663399';
  const same = ['rebeccapurple', '#639', '663399', '#663399ff', 'rgb(102 51 153)', 'rgb(102, 51, 153)', 'rgb(40% 20% 60%)', 'hsl(270 50% 40%)', 'hsl(270deg, 50%, 40%)', 'hsl(0.75turn 50% 40%)', 'hwb(270 20% 40%)', 'color(srgb 0.4 0.2 0.6)', 'hsv(270, 66.67%, 60%)', 'cmyk(33.33%, 66.67%, 0%, 40%)'];
  for (const s of same) assert.equal(toHex(parseColor(s)!), target, s);
  for (const s of ['oklch(44.03% 0.1603 303.37)', 'lab(32.39% 38.43 -47.69)', 'lch(32.39% 61.25 308.86)']) {
    const c = parseColor(s);
    assert.ok(c, s);
    assert.ok(deltaE2000(c!, hex(target)) < 0.5, `${s} ≈ ${target}`);
  }
  assert.equal(parseColor('rgba(102, 51, 153, 0.5)')!.alpha, 0.5);
  assert.equal(parseColor('rgb(102 51 153 / 25%)')!.alpha, 0.25);
  assert.equal(parseColor('#6639')!.alpha, 0x99 / 255);
  assert.equal(parseColor('transparent')!.alpha, 0);
  assert.ok(Number.isNaN(parseColor('oklch(0.5 0 none)')!.coords[2]));
  assert.equal(parseColor('color(display-p3 1 0 0)')!.space, 'display-p3');
  for (const bad of ['', 'foo', 'rgb(1, 2)', 'hsl(10 20% 30% / 1 / 2)', 'expression(alert(1))', '#12', 'rgb(a b c)', 'color(rec2100-pq 1 0 0)']) assert.equal(parseColor(bad), null, bad);
  assert.equal(Object.keys(NAMED).length, 148, 'every CSS named colour ("transparent" is handled separately)');
});

test('formatting', () => {
  const c = hex('#663399');
  assert.equal(formatColor(c, 'hex'), '#663399');
  assert.equal(formatColor(c, 'rgb'), 'rgb(102, 51, 153)');
  assert.equal(formatColor(c, 'rgba'), 'rgba(102, 51, 153, 1)');
  assert.equal(formatColor(c, 'hsl'), 'hsl(270, 50%, 40%)');
  assert.equal(formatColor(c, 'hwb'), 'hwb(270 20% 40%)');
  assert.equal(formatColor(c, 'hsv'), 'hsv(270, 66.7%, 60%)');
  assert.equal(formatColor(c, 'cmyk'), 'cmyk(33.3%, 66.7%, 0%, 40%)');
  assert.equal(formatColor({ ...c, alpha: 0.5 }, 'hex'), '#66339980');
  assert.equal(formatColor({ ...c, alpha: 0.5 }, 'oklch').endsWith(' / 0.5)'), true);
  // every format parses back to (nearly) the same colour
  for (const f of ['hex', 'rgb', 'rgba', 'hsl', 'hsla', 'hsv', 'hwb', 'cmyk', 'lab', 'lch', 'oklab', 'oklch', 'p3'] as const) {
    const back = parseColor(formatColor(c, f));
    assert.ok(back, f);
    assert.ok(deltaE2000(back!, c) < 0.3, `${f}: ${formatColor(c, f)}`);
  }
  // wide-gamut colours keep their real values in oklch / p3, and map into sRGB for hex
  const p3 = color('display-p3', [0, 1, 0]);
  assert.equal(formatColor(p3, 'p3'), 'color(display-p3 0 1 0)');
  assert.ok(inGamut(parseColor(formatColor(p3, 'hex'))!, 'srgb'));
});

test('CIEDE2000 matches the published test data', () => {
  const pairs: [[number, number, number], [number, number, number], number][] = [
    [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
    [[50, 3.1571, -77.2803], [50, 0, -82.7485], 2.8615],
    [[50, 2.8361, -74.02], [50, 0, -82.7485], 3.4412],
    [[50, -1.3802, -84.2814], [50, 0, -82.7485], 1.0],
    [[50, 0, 0], [50, -1, 2], 2.3669],
    [[50, 2.49, -0.001], [50, -2.49, 0.0009], 7.1792],
    [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
    [[2.0776, 0.0795, -1.135], [0.9033, -0.0636, -0.5514], 0.9082],
  ];
  for (const [a, b, want] of pairs) near(deltaE2000(color('lab', a), color('lab', b)), want, 1e-4, `${a} / ${b}`);
});

test('WCAG contrast', () => {
  near(contrast(hex('#fff'), hex('#000')), 21, 1e-9);
  near(contrast(hex('#777'), hex('#fff')), 4.48, 0.01);
  assert.ok(wcag(hex('#767676'), hex('#fff')).aa);
  assert.ok(!wcag(hex('#777'), hex('#fff')).aa && wcag(hex('#777'), hex('#fff')).aaLarge);
  // a half-transparent black on white reads as mid grey
  near(contrast(parseColor('rgba(0,0,0,0.5)')!, hex('#fff')), contrast(hex('#808080'), hex('#fff')), 0.05);
});

test('mixing: spaces, hue direction, premultiplied alpha', () => {
  assert.deepEqual(
    mix(hex('red'), hex('blue'), 0.5, 'srgb').coords.map((v) => Math.round(v * 1000) / 1000),
    [0.5, 0, 0.5],
  );
  const a = color('oklch', [0.6, 0.1, 350]);
  const b = color('oklch', [0.6, 0.1, 10]);
  near(mix(a, b, 0.5, 'oklch', 'shorter').coords[2] % 360, 0, 1e-9);
  near(mix(a, b, 0.5, 'oklch', 'longer').coords[2], 180, 1e-9);
  const m = mix(parseColor('rgba(255, 0, 0, 0)')!, hex('blue'), 0.5, 'srgb');
  near(m.alpha, 0.5, 1e-12);
  near(m.coords[0], 0, 1e-12, 'transparent red adds no red');
  near(m.coords[2], 1, 1e-12);
  // a grey borrows the other colour's hue instead of swinging round the wheel
  const g = mix(hex('#808080'), color('oklch', [0.6, 0.15, 250]), 0.5, 'oklch');
  near(g.coords[2], 250, 1e-9);
});

test('generators: every kind, count, gamut, seeds and locks', () => {
  for (const g of GENERATORS) {
    for (const count of [2, 5, 12]) {
      const p = generatePalette(g.id, { count, seed: 'test-1' });
      assert.equal(p.length, count, `${g.id} ${count}`);
      p.forEach((c) => assert.ok(inGamut(c, 'srgb', 1e-6), `${g.id} in sRGB`));
    }
    const a = generatePalette(g.id, { count: 6, seed: 'maple-42' }).map((c) => toHex(c));
    const b = generatePalette(g.id, { count: 6, seed: 'maple-42' }).map((c) => toHex(c));
    const c = generatePalette(g.id, { count: 6, seed: 'maple-43' }).map((c) => toHex(c));
    assert.deepEqual(a, b, `${g.id} repeatable`);
    if (g.id !== 'dark-mode') assert.notDeepEqual(a, c, `${g.id} changes with the seed`);
  }
  const lockedColour = hex('#ff6600');
  const p = generatePalette('triadic', { count: 5, seed: 's', locked: [null, null, lockedColour, null, null] });
  assert.equal(toHex(p[2]), '#ff6600');
  // the triad is built around the locked colour, without repeating it
  assert.ok(p.filter((c) => deltaE2000(c, lockedColour) < 2).length === 1);
  const oklch = (id: Parameters<typeof generatePalette>[0]) => generatePalette(id, { count: 6, seed: 'x' }).map((c) => convert(c, 'oklch').coords);
  assert.ok(oklch('pastel').every(([L, C]) => L > 0.8 && C < 0.1));
  assert.ok(oklch('neutral').every(([, C]) => C < 0.03));
  assert.ok(oklch('neon').every(([, C]) => C > 0.12));
  assert.ok(oklch('dark-mode')[0][0] < 0.2 && oklch('dark-mode')[3][0] > 0.9);
  const mono = oklch('monochromatic');
  const hues = mono.filter(([, C]) => C > 0.02).map(([, , H]) => H);
  assert.ok(Math.max(...hues) - Math.min(...hues) < 8, 'one hue');
});

/* ---------- extraction ---------- */

const img = (w: number, h: number, paint: (x: number, y: number) => [number, number, number, number]) => {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d.set(paint(x, y), (y * w + x) * 4);
  return d;
};

test('extraction: real shares of each colour', () => {
  // 60 % red, 30 % blue, 10 % green
  const d = img(100, 100, (x) => (x < 60 ? [220, 30, 40, 255] : x < 90 ? [30, 60, 200, 255] : [40, 170, 60, 255]));
  const r = extractPalette(d, 100, 100, { ...DEFAULT_EXTRACT, count: 3 });
  assert.equal(r.swatches.length, 3);
  assert.deepEqual(
    r.swatches.map((s) => Math.round(s.share * 100)),
    [60, 30, 10],
  );
  assert.deepEqual(r.swatches[0].rgb, [220, 30, 40]);
  assert.equal(r.counted, 10000);
  // more clusters than colours: duplicates merge, so still three
  assert.equal(extractPalette(d, 100, 100, { ...DEFAULT_EXTRACT, count: 8 }).swatches.length, 3);
  // same input, same output
  assert.deepEqual(extractPalette(d, 100, 100, DEFAULT_EXTRACT), extractPalette(d, 100, 100, DEFAULT_EXTRACT));
});

test('extraction: transparent pixels and backgrounds are left out', () => {
  const d = img(80, 80, (x, y) => (Math.hypot(x - 40, y - 40) < 20 ? [240, 120, 20, 255] : [0, 0, 255, 0]));
  const r = extractPalette(d, 80, 80, { ...DEFAULT_EXTRACT, count: 4 });
  assert.equal(r.swatches.length, 1, 'only the orange disc counts');
  assert.ok(r.transparent > 4000);
  near(r.swatches[0].share, 1, 1e-9);
  const all = extractPalette(d, 80, 80, { ...DEFAULT_EXTRACT, count: 4, alphaMin: 0 });
  assert.ok(all.swatches.length === 2, 'alpha 0 threshold counts transparent pixels too');

  // white backdrop with a red square and a small blue mark
  const p = img(100, 100, (x, y) => (x > 30 && x < 70 && y > 30 && y < 70 ? (x < 40 ? [30, 60, 200, 255] : [210, 40, 50, 255]) : [250, 250, 248, 255]));
  const withBg = extractPalette(p, 100, 100, { ...DEFAULT_EXTRACT, count: 3 });
  assert.deepEqual(withBg.swatches[0].rgb, [250, 250, 248]);
  const noBg = extractPalette(p, 100, 100, { ...DEFAULT_EXTRACT, count: 3, excludeBackground: true });
  assert.ok(noBg.swatches.every((s) => s.rgb[0] < 240), 'white left out');
  assert.equal(noBg.swatches.length, 2);
  assert.ok(noBg.background > 8000);
});

test('extraction: vibrant, muted, neutral, light and dark', () => {
  const stripes: [number, number, number, number][] = [
    [235, 40, 90, 255], // vibrant pink
    [160, 110, 85, 255], // muted clay
    [128, 128, 128, 255], // neutral
    [245, 240, 230, 255], // light
    [25, 30, 45, 255], // dark
  ];
  const d = img(100, 50, (x) => stripes[Math.floor(x / 20)]);
  const pick = (mode: typeof DEFAULT_EXTRACT.mode) => extractPalette(d, 100, 50, { ...DEFAULT_EXTRACT, count: 1, mode }).swatches[0]?.rgb;
  assert.deepEqual(pick('vibrant'), [235, 40, 90]);
  assert.deepEqual(pick('muted'), [160, 110, 85]);
  assert.deepEqual(pick('dark'), [25, 30, 45]);
  assert.deepEqual(pick('light'), [245, 240, 230]);
  const n = pick('neutral')!;
  assert.ok(convert(color('srgb', [n[0] / 255, n[1] / 255, n[2] / 255]), 'oklch').coords[1] < 0.035, 'neutral is nearly grey');
});

test('finding colours in pasted code never runs it', () => {
  const css = `:root { --brand: #5b2be0; --bg: rgb(255 255 255); }\n$accent: hsl(150, 60%, 40%);\nexport default { theme: { colors: { primary: '#ff0000', 'gray-50': "oklch(0.98 0.01 250)" } } }; alert('x')`;
  const found = findColors(css);
  assert.deepEqual(
    found.map((f) => [f.name, toHex(f.color as Color)]),
    [
      ['--brand', '#5b2be0'],
      ['--bg', '#ffffff'],
      ['$accent', '#29a366'],
      ['primary', '#ff0000'],
      ['gray-50', toHex(parseColor('oklch(0.98 0.01 250)')!)],
    ],
  );
});
