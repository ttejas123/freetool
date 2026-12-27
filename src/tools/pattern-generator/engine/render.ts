/*
 * Rendering and export. One function builds the tile; everything else (live preview, gallery
 * thumbnails, SVG / CSS / data URI / React / PNG exports) wraps that same tile, so what you see
 * is exactly what you export.
 */

import { f, range } from './geometry';
import { clamp, safeHex, sanitizeSvg } from './sanitize';
import type { FillOptions, LineOptions, PatternConfig, PatternDef, RenderContext } from './types';

export const BASE_CONFIG: PatternConfig = {
  background: '#ffffff',
  colors: ['#17161c', '#ff5a36', '#5b2be0', '#c8b6f9', '#d4fbb6'],
  opacity: 100,
  bgOpacity: 100,
  size: 100,
  rotation: 0,
  stroke: 2,
  spacingX: 0,
  spacingY: 0,
  offsetX: 0,
  offsetY: 0,
  density: 100,
  invert: false,
  transparent: false,
};

/** Allowed range for every numeric setting (used by the UI and by validation). */
export const LIMITS = {
  size: { min: 25, max: 400, step: 5 },
  rotation: { min: 0, max: 360, step: 1 },
  stroke: { min: 0.5, max: 12, step: 0.5 },
  spacingX: { min: 0, max: 100, step: 1 },
  spacingY: { min: 0, max: 100, step: 1 },
  offsetX: { min: 0, max: 100, step: 1 },
  offsetY: { min: 0, max: 100, step: 1 },
  density: { min: 20, max: 200, step: 5 },
  opacity: { min: 0, max: 100, step: 1 },
  bgOpacity: { min: 0, max: 100, step: 1 },
} as const;

export type NumericKey = keyof typeof LIMITS;

export const MAX_COLOURS = 5;

/** The default configuration for a pattern: base settings + its own defaults and colours. */
export const configFor = (def: PatternDef): PatternConfig => {
  const colors = [...def.colors.foreground];
  while (colors.length < MAX_COLOURS) colors.push(BASE_CONFIG.colors[colors.length]);
  return { ...BASE_CONFIG, ...def.defaults, background: def.colors.background, colors: colors.slice(0, MAX_COLOURS) };
};

/** Make any stored / user-supplied value a valid configuration. */
export const normalizeConfig = (raw: unknown, fallback: PatternConfig = BASE_CONFIG): PatternConfig => {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out = { ...fallback };
  (Object.keys(LIMITS) as NumericKey[]).forEach((key) => {
    out[key] = clamp(r[key], LIMITS[key].min, LIMITS[key].max, fallback[key]);
  });
  out.background = safeHex(r.background, fallback.background);
  const colors = Array.isArray(r.colors) ? r.colors : [];
  out.colors = range(MAX_COLOURS).map((i) => safeHex(colors[i], fallback.colors[i] ?? '#000000'));
  out.invert = typeof r.invert === 'boolean' ? r.invert : fallback.invert;
  out.transparent = typeof r.transparent === 'boolean' ? r.transparent : fallback.transparent;
  return out;
};

const opacityAttr = (name: string, v?: number) => (v !== undefined && v < 1 ? ` ${name}="${f(Math.max(0, v))}"` : '');

interface Tile {
  /** Repeat size in units (tile + spacing). */
  pw: number;
  ph: number;
  /** Tile contents including the neighbouring copies. */
  body: string;
  background: string;
  foregroundOpacity: number;
}

/** Draw a pattern's tile with the given configuration. */
export const buildTile = (def: PatternDef, cfg: PatternConfig, idPrefix: string): Tile => {
  const fg = range(def.slots).map((i) => safeHex(cfg.colors[i], BASE_CONFIG.colors[i]));
  let background = safeHex(cfg.background, '#ffffff');
  if (cfg.invert) [background, fg[0]] = [fg[0], background];

  const has = (o: string) => def.options.includes(o as never);
  const k = has('density') ? clamp(cfg.density, 20, 200, 100) / 100 : 1;
  const sw = has('stroke') ? clamp(cfg.stroke, 0.5, 12, 2) : (def.defaults.stroke ?? 2);
  const color = (slot: number) => fg[((slot % fg.length) + fg.length) % fg.length];

  const ctx: RenderContext = {
    w: def.tile.w,
    h: def.tile.h,
    k,
    sw,
    color,
    fill: (d: string, slot = 0, o: FillOptions = {}) =>
      `<path d="${d}" fill="${color(slot)}"${o.evenodd ? ' fill-rule="evenodd"' : ''}${opacityAttr('fill-opacity', o.opacity)}/>`,
    line: (d: string, slot = 0, o: LineOptions = {}) =>
      `<path d="${d}" fill="none" stroke="${color(slot)}" stroke-width="${f(sw * (o.mult ?? 1))}" stroke-linecap="${o.cap ?? 'round'}" stroke-linejoin="${o.join ?? 'round'}"` +
      (o.dash ? ` stroke-dasharray="${o.dash.map(f).join(' ')}"` : '') +
      `${opacityAttr('stroke-opacity', o.opacity)}/>`,
  };

  const pw = def.tile.w + (has('spacing') ? clamp(cfg.spacingX, 0, 100, 0) : 0);
  const ph = def.tile.h + (has('spacing') ? clamp(cfg.spacingY, 0, 100, 0) : 0);
  const inner = def.render(ctx);
  // the tile plus its 8 neighbours, so shapes that cross an edge continue on the other side
  const copies = def.wrap
    ? [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => (i || j ? `<use href="#${idPrefix}m" x="${f(i * pw)}" y="${f(j * ph)}"/>` : ''))).join('')
    : '';
  return {
    pw,
    ph,
    body: `<g id="${idPrefix}m">${inner}</g>${copies}`,
    background,
    foregroundOpacity: clamp(cfg.opacity, 0, 100, 100) / 100,
  };
};

const backgroundRect = (t: Tile, cfg: PatternConfig) =>
  cfg.transparent ? '' : `<rect width="100%" height="100%" fill="${t.background}"${opacityAttr('fill-opacity', cfg.bgOpacity / 100)}/>`;

/**
 * The whole pattern as an SVG document. With `size` it is a picture of that size;
 * without, it is 100% × 100% (fills whatever element it is used on, for CSS and React).
 */
export const fullSvg = (def: PatternDef, cfg: PatternConfig, size: { w: number; h: number } | null, pid = 'p') => {
  const t = buildTile(def, cfg, pid);
  const s = clamp(cfg.size, 25, 400, 100) / 100;
  const tx = (clamp(cfg.offsetX, 0, 100, 0) / 100) * t.pw * s;
  const ty = (clamp(cfg.offsetY, 0, 100, 0) / 100) * t.ph * s;
  const rot = clamp(cfg.rotation, 0, 360, 0);
  const dims = size ? `width="${size.w}" height="${size.h}" viewBox="0 0 ${size.w} ${size.h}"` : 'width="100%" height="100%"';
  return sanitizeSvg(
    `<svg xmlns="http://www.w3.org/2000/svg" ${dims}>` +
      `<defs><pattern id="${pid}" patternUnits="userSpaceOnUse" width="${f(t.pw)}" height="${f(t.ph)}" patternTransform="translate(${f(tx)} ${f(ty)}) rotate(${f(rot)}) scale(${f(s)})">` +
      `<g${opacityAttr('opacity', t.foregroundOpacity)}>${t.body}</g></pattern></defs>` +
      backgroundRect(t, cfg) +
      `<rect width="100%" height="100%" fill="url(#${pid})"/></svg>`,
  );
};

/** Size in px of one repeat (tile + spacing, scaled). */
export const repeatSize = (def: PatternDef, cfg: PatternConfig) => {
  const spacing = def.options.includes('spacing');
  const s = clamp(cfg.size, 25, 400, 100) / 100;
  return {
    w: Math.max(1, Math.round((def.tile.w + (spacing ? clamp(cfg.spacingX, 0, 100, 0) : 0)) * s)),
    h: Math.max(1, Math.round((def.tile.h + (spacing ? clamp(cfg.spacingY, 0, 100, 0) : 0)) * s)),
  };
};

/** One repeat of the pattern (unrotated) at the chosen size: drop it into any tiling tool. */
export const tileSvg = (def: PatternDef, cfg: PatternConfig, pid = 't') => {
  const t = buildTile(def, cfg, pid);
  const { w, h } = repeatSize(def, cfg);
  return sanitizeSvg(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${f(t.pw)} ${f(t.ph)}" preserveAspectRatio="none">` +
      backgroundRect(t, cfg) +
      `<g${opacityAttr('opacity', t.foregroundOpacity)}>${t.body}</g></svg>`,
  );
};

/** Short, URL-safe data URI (single quotes and minimal escaping). */
export const toDataUri = (svg: string) =>
  'data:image/svg+xml,' + svg.replace(/"/g, "'").replace(/[\r\n%#()<>?[\\\]^`{|}]/g, encodeURIComponent);

export const toCss = (def: PatternDef, cfg: PatternConfig) => `background-image: url("${toDataUri(fullSvg(def, cfg, null, 'a'))}");`;

const camel = (name: string) => name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

/** A self-contained React component that renders the pattern as a full-size SVG background. */
export const toReact = (def: PatternDef, cfg: PatternConfig) => {
  const pid = 'ftpattern';
  const svg = fullSvg(def, cfg, null, pid);
  let depth = 2;
  const lines: string[] = [];
  svg.match(/<[^>]+>/g)?.forEach((tagText) => {
    const closing = tagText.startsWith('</');
    const selfClosing = tagText.endsWith('/>');
    if (closing) depth--;
    let jsx = tagText
      .replace(/ ([a-z]+-[a-z-]+)="/g, (_, n: string) => ` ${camel(n)}="`)
      .replace(`id="${pid}m"`, 'id={`${id}m`}')
      .replace(`id="${pid}"`, 'id={id}')
      .replace(new RegExp(`href="#${pid}m"`, 'g'), 'href={`#${id}m`}')
      .replace(`fill="url(#${pid})"`, 'fill={`url(#${id})`}');
    if (jsx.startsWith('<svg')) jsx = jsx.replace(/>$/, ' aria-hidden="true" {...props}>');
    lines.push('  '.repeat(depth) + jsx);
    if (!closing && !selfClosing) depth++;
  });
  const name = def.name.replace(/[^a-z0-9]+/gi, ' ').trim().split(' ').map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join('');
  return [
    "import { useId } from 'react';",
    '',
    `/** ${def.name} pattern background. Fills its parent: give the parent a size and position: relative. */`,
    `export function ${name || 'Pattern'}Background(props: React.SVGProps<SVGSVGElement>) {`,
    "  const id = useId().replace(/:/g, '');",
    '  return (',
    ...lines,
    '  );',
    '}',
    '',
  ].join('\n');
};

/** Gallery thumbnails are CSS backgrounds (cheap to paint, no DOM per shape); cached per pattern + colours. */
const thumbCache = new Map<string, string>();
export const thumbnailUri = (def: PatternDef, cfg: PatternConfig) => {
  const key = `${def.id}|${cfg.background}|${cfg.colors.join(',')}|${cfg.invert ? 1 : 0}`;
  let uri = thumbCache.get(key);
  if (!uri) {
    uri = toDataUri(fullSvg(def, { ...cfg, size: 100, rotation: 0, offsetX: 0, offsetY: 0, spacingX: 0, spacingY: 0, opacity: 100, bgOpacity: 100, transparent: false }, null, 'g'));
    if (thumbCache.size > 1500) thumbCache.clear();
    thumbCache.set(key, uri);
  }
  return uri;
};
