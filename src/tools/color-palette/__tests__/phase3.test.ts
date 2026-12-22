/*
 * Phase 3 tests: design tokens (defaults, references, checks, fixes, exports), palette exporters and
 * importers (ASE round trip, GPL, Android, Flutter), and the original palette library.
 * Run: npm run test:color-palette
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contrast } from '../engine/contrast';
import { deltaE2000 } from '../engine/difference';
import { EXPORTS, exportAse, exportText, importText, parseAse, parseGpl, type PaletteData } from '../engine/exporters';
import { toHex } from '../engine/format';
import { CATEGORIES, LIBRARY } from '../engine/library';
import { parseColor } from '../engine/parse';
import { buildScales, defaultTokens, fixToken, resolveTokens, runChecks, tokensCss, tokensDtcg, tokensTailwind4, type Token } from '../engine/tokens';
import { convert } from '../engine/spaces';

const hex = (s: string) => convert(parseColor(s)!, 'oklch');
const scales = buildScales(hex('#5b2be0'), hex('#8b6cf6'), hex('#84cc16'));

test('design tokens: defaults pass their checks in both themes', () => {
  const tokens = defaultTokens(scales);
  assert.ok(tokens.length >= 30);
  assert.equal(new Set(tokens.map((t) => t.key)).size, tokens.length);
  for (const theme of ['light', 'dark'] as const) {
    const checks = runChecks(tokens, scales, theme);
    assert.ok(checks.length >= 12);
    const failing = checks.filter((c) => !c.pass);
    assert.deepEqual(failing.map((c) => `${theme}: ${c.label} ${c.value.toFixed(2)}`), []);
  }
  // the brand colour itself is primary.default in the light theme
  const light = resolveTokens(tokens, scales, 'light');
  assert.equal(toHex(light.get('primary.default')!), '#5b2be0');
  // dark theme page is dark, light is light
  const dark = resolveTokens(tokens, scales, 'dark');
  assert.ok(convert(dark.get('bg.page')!, 'oklch').coords[0] < 0.35);
  assert.ok(convert(light.get('bg.page')!, 'oklch').coords[0] > 0.95);
});

test('design tokens: references, loops, fixes', () => {
  const base = defaultTokens(scales);
  const tokens: Token[] = [...base, { key: 'x', name: 'brand.alias', light: { kind: 'ref', token: 'primary.default' }, dark: { kind: 'ref', token: 'primary.default' } }, { key: 'loop-a', name: 'loop.a', light: { kind: 'ref', token: 'loop-b' }, dark: { kind: 'ref', token: 'loop-b' } }, { key: 'loop-b', name: 'loop.b', light: { kind: 'ref', token: 'loop-a' }, dark: { kind: 'ref', token: 'loop-a' } }];
  const r = resolveTokens(tokens, scales, 'light');
  assert.equal(toHex(r.get('x')!), toHex(r.get('primary.default')!));
  assert.ok(r.get('loop-a'), 'loops resolve without hanging');
  // break muted text, then fix it
  const broken = tokens.map((t) => (t.key === 'text.muted' ? { ...t, light: { kind: 'step' as const, scale: 'neutral' as const, step: 300 } } : t));
  const check = runChecks(broken, scales, 'light').find((c) => c.fg === 'text.muted')!;
  assert.equal(check.pass, false);
  const fixed = fixToken(broken, scales, 'light', check);
  assert.equal(runChecks(fixed, scales, 'light').find((c) => c.fg === 'text.muted')!.pass, true);
  // exports
  const css = tokensCss(tokens, scales);
  assert.match(css, /--text-default: var\(--neutral-900\);/);
  assert.match(css, /--brand-alias: var\(--primary-default\);/);
  assert.match(css, /prefers-color-scheme: dark/);
  assert.match(css, /\[data-theme="dark"\]/);
  const dtcg = JSON.parse(tokensDtcg(tokens, scales));
  assert.equal(dtcg.light.text.default.$value, '{primitives.neutral.900}');
  assert.equal(dtcg.light.brand.alias.$value, '{light.primary.default}');
  assert.equal(dtcg.primitives.primary['500'].$type, 'color');
  const studio = JSON.parse(tokensDtcg(tokens, scales, true));
  assert.equal(studio.light.text.default.value, '{neutral.900}');
  assert.deepEqual(studio.$metadata.tokenSetOrder, ['primitives', 'light', 'dark']);
  const tw = tokensTailwind4(tokens, scales);
  assert.match(tw, /@theme inline/);
  assert.match(tw, /--color-text-default: var\(--text-default\);/);
});

const data: PaletteData = { names: ['primary', 'leaf-green', 'see-through'], colors: [hex('#5b2be0'), hex('#84cc16'), { ...hex('#ff0000'), alpha: 0.5 }], title: 'Test' };

test('exporters: every format, exact snippets', () => {
  for (const f of EXPORTS) {
    if (f.binary) continue;
    const t = exportText(f.id as Exclude<typeof f.id, 'ase'>, data);
    assert.ok(t.length > 10, f.id);
    // every exported text can be read back to the same number of colours (where the format carries them)
    if (!['dtcg', 'studio'].includes(f.id)) assert.ok(importText(t).length >= 3, `${f.id} re-import`);
  }
  assert.equal(exportText('hex', data), '#5b2be0\n#84cc16\n#ff000080');
  assert.match(exportText('css', data), /--color-leaf-green: #84cc16;/);
  assert.match(exportText('scss', data), /\$color-primary: #5b2be0;/);
  assert.match(exportText('js', data), /leafGreen: '#84cc16',/);
  assert.match(exportText('ts', data), /as const/);
  assert.equal(JSON.parse(exportText('dtcg', data)).color.primary.$value, '#5b2be0');
  assert.equal(JSON.parse(exportText('studio', data)).global.color['leaf-green'].type, 'color');
  assert.match(exportText('tw4', data), /--color-primary: oklch\(/);
  assert.match(exportText('flutter', data), /static const Color primary = Color\(0xFF5B2BE0\);/);
  assert.match(exportText('flutter', data), /Color\(0x80FF0000\)/);
  assert.match(exportText('android', data), /<color name="leaf_green">#FF84CC16<\/color>/);
  assert.match(exportText('swift', data), /static let primary = Color\(\.sRGB, red: 0\.3569, green: 0\.1686, blue: 0\.8784, opacity: 1\)/);
  assert.match(exportText('swift', { names: ['wide'], colors: [hex('color(display-p3 0 1 0)')] }), /\.displayP3, red: 0, green: 1, blue: 0/);
  assert.match(exportText('gpl', data), /^GIMP Palette\nName: Test\n/);
  assert.match(exportText('gpl', data), / 91 {2}43 224\tprimary/);
  assert.match(exportText('svg', data), /<svg [^>]*width="480"/);
});

test('importers: ASE round trip, GPL, Android, Flutter', () => {
  const ase = exportAse(data);
  assert.equal(String.fromCharCode(...ase.slice(0, 4)), 'ASEF');
  const back = parseAse(ase.buffer.slice(ase.byteOffset, ase.byteOffset + ase.byteLength) as ArrayBuffer);
  assert.deepEqual(back.map((x) => x.name), ['primary', 'leaf-green', 'see-through']);
  back.slice(0, 2).forEach((x, i) => assert.ok(deltaE2000(x.color, data.colors[i]) < 0.05));
  assert.throws(() => parseAse(new ArrayBuffer(16)), /not an Adobe/);
  // hand-built ASE with a CMYK and a LAB swatch
  const blk = (model: string, vals: number[]) => {
    const name = [0, 2, 0, 0x41, 0, 0];
    const b = new Uint8Array(name.length + 4 + vals.length * 4 + 2);
    b.set(name);
    b.set([...model].map((c) => c.charCodeAt(0)), name.length);
    const v = new DataView(b.buffer);
    vals.forEach((x, i) => v.setFloat32(name.length + 4 + i * 4, x));
    const out = new Uint8Array(6 + b.length);
    const ov = new DataView(out.buffer);
    ov.setUint16(0, 1);
    ov.setUint32(2, b.length);
    out.set(b, 6);
    return out;
  };
  const parts = [blk('CMYK', [0, 1, 1, 0]), blk('LAB ', [0.5, 0, 0])];
  const file = new Uint8Array(12 + parts.reduce((s, p) => s + p.length, 0));
  file.set([0x41, 0x53, 0x45, 0x46, 0, 1, 0, 0, 0, 0, 0, 2]);
  let o = 12;
  parts.forEach((p) => {
    file.set(p, o);
    o += p.length;
  });
  const hand = parseAse(file.buffer);
  assert.equal(toHex(hand[0].color), '#ff0000');
  assert.ok(Math.abs(convert(hand[1].color, 'lab').coords[0] - 50) < 1e-6);
  assert.deepEqual(parseGpl('GIMP Palette\nName: x\n#\n255 0 0 Red\n  0 128 255\nbad line\n').map((x) => [toHex(x.color), x.name]), [
    ['#ff0000', 'Red'],
    ['#0080ff', null],
  ]);
  const android = importText('<resources><color name="brand">#805B2BE0</color></resources>');
  assert.equal(android[0].name, 'brand');
  assert.ok(Math.abs(android[0].color.alpha - 128 / 255) < 1e-9);
  const flutter = importText('static const Color brand = Color(0xFF5B2BE0);');
  assert.equal(toHex(flutter[0].color), '#5b2be0');
  // pasted code is only read, never run
  const evil = importText('<script>globalThis.__pwned = 1</script> --a: #123456; ${(() => { globalThis.__pwned = 1 })()}');
  assert.equal((globalThis as Record<string, unknown>).__pwned, undefined);
  assert.equal(toHex(evil[0].color), '#123456');
});

test('library: original palettes, valid and unique', () => {
  assert.equal(LIBRARY.length, 66);
  assert.equal(new Set(LIBRARY.map((p) => p.id)).size, LIBRARY.length);
  for (const c of CATEGORIES) assert.equal(LIBRARY.filter((p) => p.category === c).length, 6, c);
  LIBRARY.forEach((p) => {
    assert.equal(p.colors.length, 5, p.name);
    p.colors.forEach((h) => assert.ok(parseColor(h), `${p.name} ${h}`));
  });
  // no palette is a near-copy of another
  for (let i = 0; i < LIBRARY.length; i++)
    for (let j = i + 1; j < LIBRARY.length; j++) {
      const d = LIBRARY[i].colors.reduce((s, h, k) => s + deltaE2000(hex(h), hex(LIBRARY[j].colors[k])), 0) / 5;
      assert.ok(d > 3, `${LIBRARY[i].name} vs ${LIBRARY[j].name}`);
    }
  assert.ok(contrast(hex(LIBRARY[0].colors[0]), hex(LIBRARY[0].colors[4])) > 4.5);
});
