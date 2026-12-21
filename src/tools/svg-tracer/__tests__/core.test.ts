import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkFile, headerSize, sniffFormat, MAX_PIXELS } from '../core/formats';
import { sanitizeSvg, svgSize } from '../core/sanitize';
import { parseXml, writeXml, XmlError } from '../core/xml';
import { traceRaster } from '../core/trace';
import { DEFAULT_SETTINGS, MODES, matchMode, normalizeSettings, preprocessFor, settingsFor, unsupported } from '../core/modes';
import { DEFAULT_PREPROCESS, cropRaster, flipRaster, normalizePreprocess, posterizeRaster, preprocess, removeBackground, resizeRaster, rotateRaster } from '../core/preprocess';
import { applyPalette, buildSvg, docFromResult, grayscaleAll, mergeSimilar, moveColor, paletteCss, paletteJson, paletteOf, pathNodes, randomPalette, removeColor, replaceColor, restoreColors, updateColor } from '../core/document';
import { hexDistance, hslToRgb, parseHex, rgbToHsl, safeHex, toHex } from '../core/color';
import { analyzeImage } from '../core/analyze';
import { createRunner, MAX_TRACE_PIXELS } from '../worker/run';
import type { FromWorker } from '../worker/protocol';
import type { TraceSettings } from '../core/types';
import { BLACK, BLUE, RED, WHITE, canvas, disc, get, lineArt, logo, photo, pixelArt, rect, ring, signature, transparentIcon } from './fixtures';

const S = (o: Partial<TraceSettings> = {}): TraceSettings => ({ ...DEFAULT_SETTINGS, ...o });
const subpaths = (d: string) => (d.match(/M/g) ?? []).length;

/* ---------- file validation ---------- */

const pngHeader = (w: number, h: number) => {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, w);
  new DataView(b.buffer).setUint32(20, h);
  return b;
};
const bytes = (s: string) => new TextEncoder().encode(s);

test('formats: detects real formats from bytes, not names', () => {
  assert.equal(sniffFormat(pngHeader(10, 10)), 'png');
  assert.equal(sniffFormat(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0])), 'jpeg');
  assert.equal(sniffFormat(bytes('GIF89a......')), 'gif');
  assert.equal(sniffFormat(bytes('RIFF\0\0\0\0WEBPVP8 ')), 'webp');
  assert.equal(sniffFormat(bytes('BM' + '\0'.repeat(30))), 'bmp');
  assert.equal(sniffFormat(new Uint8Array([0x49, 0x49, 0x2a, 0])), 'tiff');
  assert.equal(sniffFormat(bytes('\uFEFF<?xml version="1.0"?>\n<!-- hi -->\n<svg xmlns="http://www.w3.org/2000/svg"/>')), 'svg');
  assert.equal(sniffFormat(bytes('<html><svg></svg></html>')), null);
  assert.equal(sniffFormat(bytes('%PDF-1.7')), null);
});

test('formats: reads header sizes and refuses decompression bombs', () => {
  assert.deepEqual(headerSize(pngHeader(640, 480), 'png'), { width: 640, height: 480 });
  const gif = bytes('GIF89a');
  const g = new Uint8Array(12);
  g.set(gif);
  g.set([0x20, 0x01, 0x10, 0x00], 6);
  assert.deepEqual(headerSize(g, 'gif'), { width: 288, height: 16 });
  const ok = checkFile(pngHeader(1000, 1000), 5000);
  assert.ok(ok.ok);
  const bomb = checkFile(pngHeader(50000, 50000), 5000);
  assert.ok(!bomb.ok && /megapixels/.test(bomb.error));
  assert.ok(50000 * 50000 > MAX_PIXELS);
  assert.ok(!checkFile(new Uint8Array(0), 0).ok);
  const huge = checkFile(pngHeader(10, 10), 200 * 1024 * 1024);
  assert.ok(!huge.ok && /limit/.test(huge.error));
  assert.ok(!checkFile(pngHeader(0, 10), 100).ok);
});

/* ---------- XML and sanitising ---------- */

test('xml: parses, reports line and column, round-trips', () => {
  const src = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><g id="a"><path d="M0 0L5 5"/></g><text>A &amp; B</text></svg>';
  const root = parseXml(src);
  assert.equal(root.name, 'svg');
  assert.equal(writeXml(root), src);
  assert.match(writeXml(root, '  '), /\n {2}<g id="a">\n {4}<path/);
  assert.throws(() => parseXml('<svg>\n  <g>\n</svg>'), (e: unknown) => e instanceof XmlError && e.line === 3);
  assert.throws(() => parseXml('<svg a="1" a="2"/>'), /Duplicate/);
  assert.throws(() => parseXml('<svg><p>&nbsp;</p></svg>'), /Unknown entity/);
});

test('sanitize: strips scripts, handlers, external references and entities', () => {
  const evil = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" onload="alert(1)">
    <script>alert(1)</script>
    <foreignObject><iframe src="https://evil.example"/></foreignObject>
    <style>@import url(https://evil.example/x.css); .a{fill:url(https://evil.example/p#x)} .b{fill:url(#ok)}</style>
    <a href="javascript:alert(1)"><path d="M0 0"/></a>
    <use href="https://evil.example/s.svg#x"/><use xlink:href="#local"/>
    <image href="https://evil.example/t.png"/>
    <image href="data:image/png;base64,iVBORw0KGgo="/>
    <image href="data:image/svg+xml;base64,PHN2Zz4="/>
    <rect fill="url(https://evil.example/#g)" style="background:url(http://x)" onclick="x()" width="5" height="5"/>
  </svg>`;
  const { svg, removedElements, removedAttributes } = sanitizeSvg(evil);
  for (const bad of ['script', 'alert', 'foreignObject', 'iframe', '@import', 'evil.example', 'javascript', 'onclick', 'onload', 'svg+xml']) assert.ok(!svg.includes(bad), `still contains ${bad}`);
  assert.match(svg, /url\(#ok\)/);
  assert.match(svg, /xlink:href="#local"/);
  assert.match(svg, /data:image\/png;base64/);
  assert.match(svg, /<g><path d="M0 0"\/><\/g>/, 'link content kept as a group');
  assert.ok(removedElements >= 4 && removedAttributes >= 4, `${removedElements} elements, ${removedAttributes} attributes`);
  assert.throws(() => sanitizeSvg('<!DOCTYPE svg [<!ENTITY a "aaaa">]><svg>&a;</svg>'), /DOCTYPE/);
  assert.throws(() => sanitizeSvg('<html/>'), /not an SVG/);
  assert.deepEqual(svgSize('<svg viewBox="0 0 120 60" width="240"/>'), { width: 240, height: 120 });
  assert.equal(svgSize('<svg width="100%"/>'), null);
});

test('sanitize: leaves tracer output untouched', () => {
  const r = traceRaster(logo(), S({ colors: 4 }));
  const svg = buildSvg(docFromResult(r, { width: 200, height: 160 }, false));
  const clean = sanitizeSvg(svg).svg;
  assert.equal(clean.replace(/\s+/g, ''), svg.replace(/\s+/g, ''));
});

/* ---------- preprocessing ---------- */

test('preprocess: crop, rotate, flip and resize move the right pixels', () => {
  const r = canvas(4, 2);
  rect(r, 0, 0, 1, 1, RED);
  const rot = rotateRaster(r, 90);
  assert.equal(rot.width, 2);
  assert.equal(rot.height, 4);
  assert.deepEqual(get(rot, 1, 0), RED); // top-left goes to top-right
  assert.deepEqual(get(rotateRaster(r, 270), 0, 3), RED);
  assert.deepEqual(get(rotateRaster(r, 180), 3, 1), RED);
  assert.deepEqual(get(flipRaster(r, true, false), 3, 0), RED);
  assert.deepEqual(get(flipRaster(r, false, true), 0, 1), RED);
  const c = cropRaster(r, { x: 0.5, y: 0, w: 0.5, h: 1 });
  assert.equal(c.width, 2);
  assert.deepEqual(get(c, 0, 0), WHITE);
  const big = canvas(1000, 500);
  const small = resizeRaster(big, 200);
  assert.deepEqual([small.width, small.height], [200, 100]);
  assert.equal(resizeRaster(big, 4000), big);
});

test('preprocess: background removal keeps enclosed areas, posterize, invert, pipeline never mutates the source', () => {
  const r = canvas(40, 40);
  ring(r, 20, 20, 15, 7, BLACK);
  const cut = removeBackground(r, 'auto', '#ffffff', 10);
  assert.equal(get(cut, 0, 0)[3], 0);
  assert.equal(get(cut, 20, 20)[3], 255, 'the white inside the ring is not reachable from the edge');
  const keyed = removeBackground(r, 'color', '#ffffff', 10);
  assert.equal(get(keyed, 20, 20)[3], 0, 'colour key removes every match');
  const p = posterizeRaster(photo(20, 20), 2);
  for (let i = 0; i < p.data.length; i += 4) assert.ok(p.data[i] === 0 || p.data[i] === 255);
  const before = new Uint8ClampedArray(r.data);
  const out = preprocess(r, { ...DEFAULT_PREPROCESS, invert: true, blur: 2, sharpen: 30, denoise: 1, brightness: 10, contrast: 20, saturation: -20, exposure: 0.5 }, 40);
  assert.deepEqual(r.data, before);
  assert.ok(get(out, 0, 0)[0] < 60, 'white became dark');
});

/* ---------- tracing ---------- */

test('trace: interior holes are kept (and can be dropped)', () => {
  const r = canvas(60, 60);
  ring(r, 30, 30, 22, 10, BLACK);
  const withHoles = traceRaster(r, S({ colorMode: 'bw', dropBackground: true }));
  assert.equal(withHoles.layers.length, 1);
  assert.equal(subpaths(withHoles.layers[0].d), 2, 'outer edge and the hole');
  assert.equal(withHoles.layers[0].color, '#000000');
  const solid = traceRaster(r, S({ colorMode: 'bw', dropBackground: true, holes: false }));
  assert.equal(subpaths(solid.layers[0].d), 1);
});

test('trace: transparency stays empty unless turned off', () => {
  const kept = traceRaster(transparentIcon(), S({ colors: 3 }));
  assert.equal(kept.layers.length, 1, 'only the red disc');
  assert.ok(hexDistance(kept.layers[0].color, '#dc1e28') < 3);
  assert.equal(subpaths(kept.layers[0].d), 2, 'disc with its transparent hole');
  const filled = traceRaster(transparentIcon(), S({ colors: 3, transparency: false }));
  assert.ok(filled.layers.some((l) => hexDistance(l.color, '#ffffff') < 3), 'transparent area traced as white');
});

test('trace: colours are accurate', () => {
  const r = traceRaster(logo(), S({ colors: 4, colorMerge: 0, noise: 0 }));
  const found = r.layers.map((l) => l.color);
  for (const want of ['#ffffff', '#dc1e28', '#1e50dc', '#fad228']) assert.ok(found.some((c) => hexDistance(c, want) < 3), `missing ${want} in ${found.join(' ')}`);
});

test('trace: curve fitting gives few nodes that stay on the shape', () => {
  const r = canvas(120, 120);
  disc(r, 60, 60, 40, BLACK);
  const res = traceRaster(r, S({ colorMode: 'bw', dropBackground: true, smoothing: 3, fitTolerance: 1 }));
  const d = res.layers[0].d;
  assert.match(d, /C/);
  assert.ok(res.layers[0].nodes <= 16, `circle used ${res.layers[0].nodes} nodes`);
  for (const [x, y] of pathNodes(d)) assert.ok(Math.abs(Math.hypot(x - 60, y - 60) - 40) < 1.6, `node ${x},${y} off the circle`);
  const poly = traceRaster(r, S({ colorMode: 'bw', dropBackground: true, smoothing: 0, nodeReduction: 1 }));
  assert.doesNotMatch(poly.layers[0].d, /C/);
});

test('trace: square corners stay sharp', () => {
  const r = canvas(80, 80);
  rect(r, 20, 20, 40, 40, BLACK);
  const res = traceRaster(r, S({ colorMode: 'bw', dropBackground: true, smoothing: 3 }));
  const nodes = pathNodes(res.layers[0].d);
  for (const corner of [[20, 20], [60, 20], [60, 60], [20, 60]]) assert.ok(nodes.some(([x, y]) => Math.hypot(x - corner[0], y - corner[1]) < 1.01), `corner ${corner} missing`);
});

test('trace: pixel art is exact', () => {
  const res = traceRaster(pixelArt(), S({ engine: 'pixel', colors: 64 }));
  assert.equal(res.layers.length, 2);
  for (const l of res.layers) {
    assert.doesNotMatch(l.d, /[.C]/, 'integer straight edges only');
    assert.equal(l.kind, 'fill');
  }
  assert.ok(res.layers.some((l) => l.color === '#000000'));
});

test('trace: centerline finds single strokes with an automatic width', () => {
  const r = canvas(160, 60);
  rect(r, 20, 26, 120, 6, BLACK);
  const res = traceRaster(r, S({ engine: 'centerline', colorMode: 'bw', smoothing: 2 }));
  assert.equal(res.layers.length, 1);
  const l = res.layers[0];
  assert.equal(l.kind, 'stroke');
  assert.equal(l.paths, 1);
  assert.ok(l.strokeWidth >= 4 && l.strokeWidth <= 8, `width ${l.strokeWidth}`);
  const xs = pathNodes(l.d).map(([x]) => x);
  assert.ok(Math.min(...xs) < 30 && Math.max(...xs) > 130, 'runs the length of the bar');
  const art = traceRaster(lineArt(), S({ engine: 'centerline', colorMode: 'bw' }));
  // a box with one diagonal: two junctions joined by three lines
  assert.ok(art.layers[0].paths >= 3 && art.layers[0].paths <= 8, `${art.layers[0].paths} lines`);
});

test('trace: outline engine strokes the edges', () => {
  const r = canvas(60, 60);
  rect(r, 10, 10, 40, 40, BLACK);
  const res = traceRaster(r, S({ engine: 'outline', colorMode: 'bw', strokeWidth: 2 }));
  assert.equal(res.layers[0].kind, 'stroke');
  assert.equal(res.layers[0].strokeWidth, 2);
});

test('trace: max path complexity caps nodes', () => {
  const free = traceRaster(photo(), S({ colors: 6, smoothing: 0, nodeReduction: 0, maxNodes: 0, minArea: 1 }));
  const capped = traceRaster(photo(), S({ colors: 6, smoothing: 0, nodeReduction: 0, maxNodes: 40, minArea: 1 }));
  assert.ok(capped.capped);
  const total = (r: typeof free) => r.layers.reduce((a, l) => a + l.nodes, 0);
  assert.ok(total(capped) < total(free));
});

test('trace: stacked layers vs cut-out', () => {
  const stacked = traceRaster(logo(), S({ colors: 4, layering: 'stacked' }));
  const cutout = traceRaster(logo(), S({ colors: 4, layering: 'cutout' }));
  // stacked: the bottom layer is the whole image; cut-out: the white layer has holes where shapes are
  assert.equal(subpaths(stacked.layers[0].d), 1);
  assert.ok(subpaths(cutout.layers[0].d) > 1);
});

test('modes: every mode has distinct settings and traces its kind of image', () => {
  const seen = new Set<string>();
  for (const m of MODES) {
    const s = settingsFor(m);
    const key = JSON.stringify(s) + JSON.stringify(m.preprocess ?? {});
    assert.ok(!seen.has(key), `${m.id} duplicates another mode`);
    seen.add(key);
    assert.equal(matchMode(s), m.id);
    const img = m.id === 'pixel' ? pixelArt() : m.id === 'signature' || m.id === 'sketch' ? signature() : m.id === 'centerline' || m.id === 'technical' ? lineArt() : logo();
    const pre = preprocessFor(m, DEFAULT_PREPROCESS, DEFAULT_PREPROCESS);
    const res = traceRaster(preprocess(img, pre, Math.min(s.detail, 400), s.engine === 'pixel'), s);
    assert.ok(res.layers.length > 0, `${m.id} traced nothing`);
    for (const l of res.layers) assert.doesNotMatch(l.d, /NaN|Infinity/);
  }
  assert.equal(MODES.length, 15);
});

test('validation: stored settings and preprocessing are cleaned', () => {
  const s = normalizeSettings({ engine: 'evil', colors: 9999, detail: -5, smoothing: 'x', invert: 'yes', adaptiveWindow: 20, __proto__: { polluted: true } });
  assert.equal(s.engine, 'regions');
  assert.equal(s.colors, 64);
  assert.equal(s.detail, 64);
  assert.equal(s.smoothing, DEFAULT_SETTINGS.smoothing);
  assert.equal(s.invert, false);
  assert.equal(s.adaptiveWindow % 2, 1);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  const p = normalizePreprocess({ rotate: 45, blur: 99, bgColor: 'red;}', crop: { x: 0.9, y: 0, w: 0.5, h: 1 }, removeBg: 'nope' });
  assert.equal(p.rotate, 0);
  assert.equal(p.blur, 8);
  assert.equal(p.bgColor, '#ffffff');
  assert.deepEqual(p.crop, { x: 0.9, y: 0, w: 0.09999999999999998, h: 1 });
  assert.equal(p.removeBg, 'off');
  assert.deepEqual(normalizePreprocess(null), DEFAULT_PREPROCESS);
});

test('modes: unsupported settings are explained', () => {
  const pixel = unsupported(S({ engine: 'pixel' }));
  assert.ok(pixel.smoothing && pixel.cornerThreshold);
  const bw = unsupported(S({ colorMode: 'bw', thresholdMethod: 'otsu' }));
  assert.ok(bw.colors && bw.threshold && bw.adaptiveWindow);
  assert.equal(unsupported(S({ colorMode: 'bw', thresholdMethod: 'fixed' })).threshold, undefined);
  const color = unsupported(S());
  assert.ok(color.threshold && color.strokeWidth);
  assert.equal(color.colors, undefined);
});

test('analysis: recommends sensible modes', () => {
  assert.ok(['logo', 'icon'].includes(analyzeImage(logo()).mode));
  assert.equal(analyzeImage(pixelArt()).mode, 'pixel');
  // the same sprite blown up 16× (256 px) is still recognised by its blocks
  const sprite = pixelArt();
  const up = canvas(256, 256);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) up.data.set(get(sprite, x >> 4, y >> 4), (y * 256 + x) * 4);
  const ua = analyzeImage(up);
  assert.equal(ua.mode, 'pixel');
  assert.match(ua.reasons[0], /16×16 px blocks/);
  // a large flat logo is not pixel art, even though most 16×16 blocks are one colour
  const bigLogo = canvas(1024, 640, [0, 0, 0, 0]);
  rect(bigLogo, 80, 80, 860, 480, RED);
  disc(bigLogo, 512, 320, 150.5, BLACK);
  assert.notEqual(analyzeImage(bigLogo).mode, 'pixel');
  assert.ok(['signature', 'sketch'].includes(analyzeImage(signature()).mode));
  assert.equal(analyzeImage(photo(240, 180)).mode, 'photo');
  const a = analyzeImage(transparentIcon());
  assert.ok(a.reasons.some((r) => /transparent/.test(r)));
});

/* ---------- document and palette ---------- */

const sampleDoc = () => docFromResult(traceRaster(logo(), S({ colors: 4, colorMerge: 0 })), { width: 200, height: 160 }, false);

test('palette: replace, lock, hide, remove, reorder, restore', () => {
  const doc = sampleDoc();
  const [first, second] = paletteOf(doc.layers).map((e) => e.color);
  let layers = replaceColor(doc.layers, first, '#123456');
  assert.ok(layers.some((l) => l.color === '#123456'));
  layers = updateColor(layers, '#123456', { locked: true });
  assert.ok(replaceColor(layers, '#123456', '#ffffff').some((l) => l.color === '#123456'), 'locked colour unchanged');
  assert.equal(removeColor(layers, '#123456').length, layers.length, 'locked colour not removed');
  layers = updateColor(layers, second, { hidden: true });
  assert.ok(!buildSvg({ ...doc, layers }).includes(`fill="${second}"`));
  const moved = moveColor(layers, '#123456', 1);
  assert.notDeepEqual(moved.map((l) => l.id), layers.map((l) => l.id));
  const restored = restoreColors(updateColor(layers, '#123456', { locked: false }));
  assert.deepEqual(restored.map((l) => l.color), restored.map((l) => l.original));
});

test('palette: grayscale, presets by brightness, random, merge similar', () => {
  const doc = sampleDoc();
  for (const l of grayscaleAll(doc.layers)) {
    const c = parseHex(l.color)!;
    assert.ok(c[0] === c[1] && c[1] === c[2]);
  }
  const mapped = applyPalette(doc.layers, ['#000000', '#ffffff']);
  const white = mapped.find((l) => l.original === '#ffffff' || hexDistance(l.original, '#ffffff') < 3);
  assert.equal(white?.color, '#ffffff', 'lightest maps to lightest');
  const rnd = randomPalette(5, () => 0.5);
  assert.equal(rnd.length, 5);
  rnd.forEach((c) => assert.match(c, /^#[0-9a-f]{6}$/));
  const merged = mergeSimilar(replaceColor(doc.layers, paletteOf(doc.layers)[1].color, '#fefefe'), 5);
  assert.ok(paletteOf(merged).length < paletteOf(doc.layers).length);
  assert.ok(JSON.parse(paletteJson(doc.layers)).every((e: { hex: string }) => /^#/.test(e.hex)));
  assert.match(paletteCss(doc.layers), /--trace-color-1: #/);
});

test('document: edits carry over to a new trace with the same colours', () => {
  const doc = sampleDoc();
  const red = doc.layers.find((l) => hexDistance(l.color, '#dc1e28') < 3)!;
  const edited = replaceColor(doc.layers, red.color, '#00ff00');
  const again = docFromResult(traceRaster(logo(), S({ colors: 4, colorMerge: 0, smoothing: 1 })), { width: 200, height: 160 }, false, edited);
  assert.ok(again.layers.some((l) => l.color === '#00ff00'));
});

test('colour helpers', () => {
  assert.equal(safeHex('#ABC'), '#aabbcc');
  assert.equal(safeHex('red', '#000000'), '#000000');
  assert.equal(toHex([300, -5, 16]), '#ff0010');
  for (const hex of ['#6c47ff', '#00ff00', '#123456', '#808080']) {
    const back = toHex(hslToRgb(rgbToHsl(parseHex(hex)!)));
    assert.ok(hexDistance(back, hex) < 2, `${hex} → ${back}`);
  }
});

/* ---------- large images ---------- */

test('runner: big images are traced within the pixel budget', () => {
  const msgs: FromWorker[] = [];
  const run = createRunner((m) => msgs.push(m));
  const big = canvas(3000, 2500);
  rect(big, 500, 500, 1000, 1000, BLUE);
  run.setSource(big);
  run.trace(1, DEFAULT_PREPROCESS, S({ detail: 6000, colors: 2 }));
  const prepared = msgs.find((m) => m.type === 'prepared');
  assert.ok(prepared && prepared.type === 'prepared');
  assert.ok(prepared.raster.width * prepared.raster.height <= MAX_TRACE_PIXELS);
  const result = msgs.find((m) => m.type === 'result');
  assert.ok(result && result.type === 'result' && result.result.layers.length === 2);
  assert.ok(msgs.some((m) => m.type === 'analysis'));
});

test('runner: reports errors instead of throwing', () => {
  const msgs: FromWorker[] = [];
  createRunner((m) => msgs.push(m)).trace(7, DEFAULT_PREPROCESS, S());
  assert.deepEqual(msgs[0], { type: 'error', id: 7, message: 'No image loaded' });
});
