/*
 * Phase 2 tests: tonal scales, colour vision simulation, contrast fixes, comparison and gradients.
 * Run: npm run test:color-palette
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { confusable, contrastMatrix, fixContrast, grade } from '../engine/a11y';
import { clusters, duplicates, hungarian, matchPalettes } from '../engine/compare';
import { contrast } from '../engine/contrast';
import { cvdMatrix, simulate, svgMatrix } from '../engine/cvd';
import { deltaE2000 } from '../engine/difference';
import { toHex } from '../engine/format';
import { inGamut } from '../engine/gamut';
import { DEFAULT_GRADIENT, GRADIENT_PRESETS, colorAt, gradientCss, gradientRule, gradientSvg, linearLine, radialRadii, randomGradient, sampleStops, type Gradient } from '../engine/gradient';
import { parseColor } from '../engine/parse';
import { STEP_NAMES, betweenScale, darkVariant, neutralScale, semanticScale, simpleScale, tonalScale } from '../engine/scales';
import { convert, type Color } from '../engine/spaces';

const near = (a: number, b: number, tol: number, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} vs ${b} (±${tol})`);
const hex = (s: string) => convert(parseColor(s)!, 'oklch');
const L = (c: Color) => convert(c, 'oklch').coords[0];

test('50–950 scales: monotonic, anchored, in gamut', () => {
  for (const h of ['#5b2be0', '#ef4444', '#facc15', '#0ea5e9', '#16a34a', '#777777', '#111111', '#fafafa']) {
    const s = tonalScale(hex(h));
    assert.equal(s.colors.length, 11);
    assert.deepEqual(s.names, STEP_NAMES);
    for (let i = 1; i < 11; i++) assert.ok(L(s.colors[i]) < L(s.colors[i - 1]), `${h} step ${i} darker`);
    s.colors.forEach((c) => assert.ok(inGamut(c, 'srgb'), `${h} in gamut`));
    assert.ok(s.anchor >= 0);
    assert.equal(toHex(s.colors[s.anchor]), toHex(hex(h)), `${h} keeps the base`);
  }
  // greys stay grey
  tonalScale(hex('#777777')).colors.forEach((c) => assert.ok(convert(c, 'oklch').coords[1] < 0.002));
  // P3 scales may go beyond sRGB, sRGB ones never do
  const p3 = tonalScale(hex('color(display-p3 0 1 0)'), { gamut: 'display-p3' });
  assert.ok(p3.colors.some((c) => !inGamut(c, 'srgb')));
  p3.colors.forEach((c) => assert.ok(inGamut(c, 'display-p3')));
  // without anchor the lightness follows the fixed targets
  const free = tonalScale(hex('#5b2be0'), { anchor: false });
  near(L(free.colors[0]), 0.975, 0.01);
  near(L(free.colors[10]), 0.27, 0.01);
});

test('neutral, semantic, dark and simple scales', () => {
  neutralScale(hex('#5b2be0'), 0.3).colors.forEach((c) => assert.ok(convert(c, 'oklch').coords[1] <= 0.0091));
  const err = semanticScale('error', null);
  const h = convert(err.colors[5], 'oklch').coords[2];
  near(h, 27, 2, 'error hue');
  const tuned = semanticScale('success', hex('#0ea5e9'), 1);
  assert.ok(convert(tuned.colors[5], 'oklch').coords[2] > 150, 'success turned towards blue');
  const d = darkVariant(tonalScale(hex('#5b2be0')));
  assert.ok(L(d.colors[0]) < L(d.colors[10]), 'dark 50 is darkest');
  const tints = simpleScale(hex('#5b2be0'), 'tints', 6);
  for (let i = 1; i < 6; i++) assert.ok(L(tints.colors[i]) > L(tints.colors[i - 1]));
  const shades = simpleScale(hex('#5b2be0'), 'shades', 6);
  for (let i = 1; i < 6; i++) assert.ok(L(shades.colors[i]) < L(shades.colors[i - 1]));
  const tones = simpleScale(hex('#5b2be0'), 'tones', 5);
  for (let i = 1; i < 5; i++) assert.ok(convert(tones.colors[i], 'oklch').coords[1] < convert(tones.colors[i - 1], 'oklch').coords[1]);
  const sat = simpleScale(hex('#5b2be0'), 'saturation', 5);
  assert.ok(convert(sat.colors[0], 'oklch').coords[1] < 1e-3);
  // even OKLab steps: equal distances
  const b = betweenScale(hex('#ffffff'), hex('#000000'), 5, 'oklab');
  const okd = (x: Color, y: Color) => {
    const p = convert(x, 'oklab').coords;
    const q = convert(y, 'oklab').coords;
    return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  };
  for (let i = 1; i < 4; i++) near(okd(b.colors[i], b.colors[i + 1]), okd(b.colors[0], b.colors[1]), 1e-6);
});

test('colour vision simulation (Machado 2009, linear RGB)', () => {
  // identity at severity 0, the full table at 1, blended in between
  assert.deepEqual(cvdMatrix('deutan', 0), [1, 0, 0, 0, 1, 0, 0, 0, 1]);
  assert.deepEqual(cvdMatrix('protan', 1)[0], 0.152286);
  near(cvdMatrix('protan', 0.55)[0], (0.458064 + 0.38545) / 2, 1e-9, 'blend');
  // every row sums to ~1, so white and greys stay put
  for (const v of ['protan', 'deutan', 'tritan', 'achroma'] as const) {
    const m = cvdMatrix(v, 1);
    for (let r = 0; r < 3; r++) near(m[r * 3] + m[r * 3 + 1] + m[r * 3 + 2], 1, 2e-3, `${v} row ${r}`);
    near(deltaE2000(simulate(hex('#ffffff'), v), hex('#ffffff')), 0, 0.6, `${v} white`);
  }
  // the matrix is applied to linear-light values
  const red = convert(simulate(hex('#ff0000'), 'deutan'), 'srgb-linear').coords;
  near(red[0], 0.367322, 1e-6);
  near(red[1], 0.280085, 1e-6);
  near(red[2], 0, 1e-9);
  // red and green become hard to tell apart for protan and deutan, not for tritan
  const rg = [hex('#d62728'), hex('#2ca02c')];
  assert.ok(deltaE2000(simulate(rg[0], 'deutan'), simulate(rg[1], 'deutan')) < deltaE2000(rg[0], rg[1]) / 3);
  const achro = simulate(hex('#ff0000'), 'achroma');
  assert.ok(convert(achro, 'oklch').coords[1] < 1e-3, 'achromatopsia is grey');
  assert.equal(svgMatrix('normal').split(' ').length, 20);
  const pairs = confusable([hex('#d62728'), hex('#2ca02c'), hex('#1f77b4')], 'deutan', 12);
  assert.ok(pairs.some((p) => p.a === 0 && p.b === 1));
});

test('contrast matrix and fixes', () => {
  const m = contrastMatrix([hex('#ffffff'), hex('#000000')]);
  near(m[0][1], 21, 1e-9);
  near(m[0][0], 1, 1e-9);
  assert.equal(grade(4.5), 'AA');
  assert.equal(grade(2.9), 'Fail');
  // #999 on white fails AA; the fix reaches it and stays close
  const fix = fixContrast(hex('#999999'), hex('#ffffff'), 4.5)!;
  assert.ok(fix.ratio >= 4.5 && fix.ratio < 4.6, `ratio ${fix.ratio}`);
  assert.equal(fix.direction, 'darker');
  assert.ok(contrast(fix.color, hex('#ffffff')) >= 4.5);
  // keeps the hue of a coloured text
  const brand = fixContrast(hex('#8b6cf6'), hex('#ffffff'), 7)!;
  near(convert(brand.color, 'oklch').coords[2], convert(hex('#8b6cf6'), 'oklch').coords[2], 3);
  // background side
  const bg = fixContrast(hex('#777777'), hex('#ffffff'), 4.5, 'background')!;
  assert.ok(contrast(hex('#ffffff'), bg.color) >= 4.5);
  // already passing: unchanged; impossible: null
  assert.equal(fixContrast(hex('#000000'), hex('#ffffff'), 4.5)!.delta, 0);
  assert.equal(fixContrast(hex('#777777'), hex('#777777'), 22), null);
});

test('comparison: duplicates, groups, Hungarian matching', () => {
  const p = [hex('#ff0000'), hex('#fe0101'), hex('#0000ff'), hex('#0a0aff'), hex('#00ff00')];
  const d = duplicates(p, 2);
  assert.deepEqual(d.map((x) => [x.a, x.b]).sort(), [[0, 1], [2, 3]]); // saturated blues: ΔE2000 compresses differences
  assert.deepEqual(clusters(p, 5), [[0, 1], [2, 3], [4]]);
  // Hungarian against brute force on a 5×5 matrix
  const r = (s: number) => () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const rand = r(7);
  for (let t = 0; t < 20; t++) {
    const C = Array.from({ length: 5 }, () => Array.from({ length: 5 }, () => Math.round(rand() * 100)));
    const col = hungarian(C);
    const got = col.reduce((s, j, i) => s + C[i][j], 0);
    let best = Infinity;
    const perm = (a: number[], k: number) => {
      if (k === a.length) best = Math.min(best, a.reduce((s, j, i) => s + C[i][j], 0));
      for (let i = k; i < a.length; i++) {
        [a[k], a[i]] = [a[i], a[k]];
        perm(a, k + 1);
        [a[k], a[i]] = [a[i], a[k]];
      }
    };
    perm([0, 1, 2, 3, 4], 0);
    assert.equal(got, best);
    assert.equal(new Set(col).size, 5);
  }
  const A = [hex('#ff0000'), hex('#00ff00'), hex('#0000ff')];
  const B = [hex('#0000fe'), hex('#fe0000')];
  const m = matchPalettes(A, B);
  assert.deepEqual(m.pairs.map((x) => [x.a, x.b]).sort(), [[0, 1], [2, 0]]);
  assert.deepEqual(m.unmatchedA, [1]);
  assert.ok(m.mean < 1);
  assert.equal(m.similar.length, 2);
});

test('gradients: CSS, sampling, geometry, SVG, presets, random', () => {
  const g: Gradient = { ...DEFAULT_GRADIENT, stops: [DEFAULT_GRADIENT.stops[0], DEFAULT_GRADIENT.stops[1]] };
  const css = gradientCss(g);
  assert.match(css.fallback, /^linear-gradient\(135deg, #5b2be0 0%, .* #f0abfc 100%\)$/);
  assert.match(css.modern, /^linear-gradient\(135deg in oklch shorter hue, #5b2be0 0%, #f0abfc 100%\)$/);
  assert.equal(sampleStops(g, 12).length, 13);
  // the sampled midpoint is the OKLCH mix
  near(deltaE2000(sampleStops(g, 2)[1].color, colorAt(g, 50)), 0, 1e-9);
  const rule = gradientRule(g, '.hero', 'rotate', 6);
  assert.match(rule, /@property --ft-angle/);
  assert.match(rule, /var\(--ft-angle\)/);
  assert.match(rule, /prefers-reduced-motion/);
  assert.match(gradientRule(g, '.hero', 'pan'), /background-size: 200% 200%/);
  // CSS geometry
  const l = linearLine(90, 200, 100);
  near(l.x1, 0, 1e-9);
  near(l.x2, 200, 1e-9);
  near(l.y1, 50, 1e-9);
  const diag = linearLine(45, 100, 100);
  near(Math.hypot(diag.x2 - diag.x1, diag.y2 - diag.y1), Math.SQRT2 * 100, 1e-9);
  near(radialRadii('circle', 50, 50, 100, 100).rx, Math.hypot(50, 50), 1e-9);
  const e = radialRadii('ellipse', 50, 25, 100, 50);
  near((50 * 50) / (e.rx * e.rx) + (25 * 25) / (e.ry * e.ry), 1, 1e-9);
  const svg = gradientSvg(g, 400, 200)!;
  assert.match(svg, /<linearGradient/);
  assert.equal((svg.match(/<stop /g) ?? []).length, 13);
  assert.equal(gradientSvg({ ...g, kind: 'conic' }, 10, 10), null);
  assert.match(gradientSvg({ ...g, kind: 'mesh' }, 10, 10)!, /radialGradient id="m0"/);
  assert.match(gradientCss({ ...g, kind: 'mesh' }).fallback, /radial-gradient\(circle at/);
  // the spectrum preset goes all the way round the wheel
  const spec = GRADIENT_PRESETS.find((p) => p.name === 'Spectrum')!.g();
  const hues = [0, 25, 50, 75].map((t) => convert(colorAt(spec, t), 'oklch').coords[2]);
  assert.ok(new Set(hues.map((h) => Math.round(h / 30))).size >= 3, hues.join());
  GRADIENT_PRESETS.forEach((p) => assert.ok(gradientCss(p.g()).fallback.length > 20, p.name));
  assert.deepEqual(gradientCss(randomGradient('a-1')), gradientCss(randomGradient('a-1')));
  assert.notDeepEqual(gradientCss(randomGradient('a-1')), gradientCss(randomGradient('a-2')));
});
