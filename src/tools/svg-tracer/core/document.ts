/*
 * The editable vector document: traced layers plus the user's colour edits, and the SVG built from it.
 * Every operation returns new arrays (undo keeps old ones; path data strings are shared, not copied).
 */
import type { TraceLayer, TraceResult } from './types';
import { grayOf, hexDistance, hslToRgb, luma, parseHex, rgbToHsl, safeHex, toHex } from './color';

export interface DocLayer extends TraceLayer {
  /** Colour the tracer found; "Restore" goes back to it. */
  original: string;
  opacity: number; // 0–1
  hidden: boolean;
  locked: boolean;
}

export interface VectorDoc {
  viewW: number;
  viewH: number;
  /** Output size written to the SVG (the source image's aspect ratio). */
  width: number;
  height: number;
  /** Pixel art: render without anti-aliasing seams. */
  crisp: boolean;
  layers: DocLayer[];
}

/**
 * New document from a trace. Edits from the previous document carry over to layers whose traced
 * colour is (nearly) the same, so tweaking detail settings doesn't lose recolouring.
 */
export const docFromResult = (r: TraceResult, size: { width: number; height: number }, crisp: boolean, prev?: DocLayer[]): VectorDoc => {
  const pool = (prev ?? []).filter((l) => l.color !== l.original || l.opacity !== 1 || l.hidden || l.locked);
  const layers = r.layers.map((l): DocLayer => {
    let best = -1;
    let bd = 8;
    pool.forEach((p, i) => {
      const d = hexDistance(p.original, l.color);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    const carried = best >= 0 ? pool.splice(best, 1)[0] : null;
    return {
      ...l,
      original: l.color,
      color: carried ? carried.color : l.color,
      opacity: carried?.opacity ?? 1,
      hidden: carried?.hidden ?? false,
      locked: carried?.locked ?? false,
    };
  });
  return { viewW: r.viewW, viewH: r.viewH, width: size.width, height: size.height, crisp, layers };
};

const num = (v: number) => String(Math.round(v * 1000) / 1000);

export const layerElement = (l: DocLayer) => {
  const op = l.opacity < 1 ? (l.kind === 'fill' ? ` fill-opacity="${num(l.opacity)}"` : ` stroke-opacity="${num(l.opacity)}"`) : '';
  return l.kind === 'fill'
    ? `<path fill="${safeHex(l.color)}"${op} d="${l.d}"/>`
    : `<path fill="none" stroke="${safeHex(l.color)}" stroke-width="${num(l.strokeWidth)}" stroke-linecap="round" stroke-linejoin="round"${op} d="${l.d}"/>`;
};

/** The SVG file. Hidden layers are left out. */
export const buildSvg = (doc: VectorDoc, opts: { background?: string | null } = {}) => {
  const body = doc.layers.filter((l) => !l.hidden && l.opacity > 0).map(layerElement);
  const bg = opts.background ? `<rect width="100%" height="100%" fill="${safeHex(opts.background)}"/>` : '';
  const crisp = doc.crisp ? ' shape-rendering="crispEdges"' : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(doc.width)}" height="${Math.round(doc.height)}" viewBox="0 0 ${doc.viewW} ${doc.viewH}"${crisp}>\n${bg}${body.join('\n')}\n</svg>`;
};

/** Anchor points in path data written by the tracer (M, L, C, h0, Z). */
export const pathNodes = (d: string, limit = Infinity): [number, number][] => {
  const out: [number, number][] = [];
  const re = /([MLCZhz])([^MLCZhz]*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(d)) && out.length < limit) {
    const n = m[2].trim() ? m[2].trim().split(/[\s,]+/).map(Number) : [];
    if (m[1] === 'M' || m[1] === 'L') for (let i = 0; i + 1 < n.length; i += 2) out.push([n[i], n[i + 1]]);
    else if (m[1] === 'C') for (let i = 0; i + 5 < n.length; i += 6) out.push([n[i + 4], n[i + 5]]);
  }
  return out;
};

/* ---------- palette ---------- */

export interface PaletteEntry {
  color: string;
  layerIds: string[];
  paths: number;
  nodes: number;
  coverage: number;
  opacity: number;
  hidden: boolean;
  locked: boolean;
}

/** One entry per colour in use (layers that share a colour are grouped). */
export const paletteOf = (layers: DocLayer[]): PaletteEntry[] => {
  const map = new Map<string, PaletteEntry>();
  for (const l of layers) {
    const e = map.get(l.color);
    if (e) {
      e.layerIds.push(l.id);
      e.paths += l.paths;
      e.nodes += l.nodes;
      e.coverage += l.coverage;
      e.hidden &&= l.hidden;
      e.locked ||= l.locked;
    } else map.set(l.color, { color: l.color, layerIds: [l.id], paths: l.paths, nodes: l.nodes, coverage: l.coverage, opacity: l.opacity, hidden: l.hidden, locked: l.locked });
  }
  return [...map.values()];
};

const editable = (l: DocLayer) => !l.locked;

/** Replace a colour everywhere it's used. */
export const replaceColor = (layers: DocLayer[], from: string, to: string) => {
  const hex = safeHex(to, from);
  return layers.map((l) => (l.color === from && editable(l) ? { ...l, color: hex } : l));
};

export const updateColor = (layers: DocLayer[], color: string, patch: Partial<Pick<DocLayer, 'opacity' | 'hidden' | 'locked'>>) =>
  layers.map((l) => (l.color === color && (editable(l) || 'locked' in patch) ? { ...l, ...patch } : l));

export const removeColor = (layers: DocLayer[], color: string) => layers.filter((l) => l.color !== color || l.locked);

/** Move a colour's layers up (towards the front) or down in the stacking order. */
export const moveColor = (layers: DocLayer[], color: string, dir: -1 | 1) => {
  const out = [...layers];
  const idx = out.map((l, i) => (l.color === color ? i : -1)).filter((i) => i >= 0);
  if (!idx.length) return layers;
  if (dir > 0) {
    const last = idx[idx.length - 1];
    if (last >= out.length - 1) return layers;
    for (let k = idx.length - 1; k >= 0; k--) [out[idx[k]], out[idx[k] + 1]] = [out[idx[k] + 1], out[idx[k]]];
  } else {
    if (idx[0] <= 0) return layers;
    for (const i of idx) [out[i - 1], out[i]] = [out[i], out[i - 1]];
  }
  return out;
};

export const grayscaleAll = (layers: DocLayer[]) => layers.map((l) => (editable(l) ? { ...l, color: grayOf(l.color) } : l));

export const restoreColors = (layers: DocLayer[]) => layers.map((l) => (editable(l) ? { ...l, color: l.original, opacity: 1, hidden: false } : l));

/** Map colours to a palette by brightness: darkest to darkest, lightest to lightest. */
export const applyPalette = (layers: DocLayer[], palette: string[]) => {
  const colors = paletteOf(layers).filter((e) => !e.locked).map((e) => e.color);
  if (!colors.length || !palette.length) return layers;
  const byLight = (a: string, b: string) => luma(parseHex(a) ?? [0, 0, 0]) - luma(parseHex(b) ?? [0, 0, 0]);
  const src = [...colors].sort(byLight);
  const dst = [...palette].sort(byLight);
  const map = new Map<string, string>();
  src.forEach((c, i) => {
    const t = dst.length === 1 ? 0 : Math.round((i / Math.max(1, src.length - 1)) * (dst.length - 1));
    map.set(c, dst[t]);
  });
  return layers.map((l) => (editable(l) && map.has(l.color) ? { ...l, color: map.get(l.color) as string } : l));
};

/** A random harmonious palette: one base hue with analogous and complementary steps, spread in lightness. */
export const randomPalette = (count: number, rand: () => number = Math.random) => {
  const base = rand() * 360;
  const scheme = [0, 30, -30, 180, 150, 210];
  return Array.from({ length: Math.max(2, count) }, (_, i) => {
    const h = base + scheme[i % scheme.length] + (rand() - 0.5) * 16;
    const s = 45 + rand() * 40;
    const l = 15 + (i / Math.max(1, count - 1)) * 70;
    return toHex(hslToRgb([h, s, l]));
  });
};

/**
 * Merge colours closer than `tolerance` (0–100): each takes the colour of the larger one, then
 * neighbouring layers in the stacking order that now share a colour are joined into one path.
 */
export const mergeSimilar = (layers: DocLayer[], tolerance: number) => {
  const entries = paletteOf(layers).sort((a, b) => b.coverage - a.coverage);
  const target = new Map<string, string>();
  const kept: string[] = [];
  for (const e of entries) {
    if (e.locked) {
      kept.push(e.color);
      continue;
    }
    const near = kept.find((k) => hexDistance(k, e.color) <= tolerance);
    if (near) target.set(e.color, near);
    else kept.push(e.color);
  }
  const recoloured = layers.map((l) => (target.has(l.color) && editable(l) ? { ...l, color: target.get(l.color) as string } : l));
  return joinNeighbours(recoloured);
};

/** Join layers that sit next to each other in the stacking order and look the same. */
export const joinNeighbours = (layers: DocLayer[]) => {
  const out: DocLayer[] = [];
  for (const l of layers) {
    const prev = out[out.length - 1];
    if (prev && prev.color === l.color && prev.kind === l.kind && prev.strokeWidth === l.strokeWidth && prev.opacity === l.opacity && prev.hidden === l.hidden && !prev.locked && !l.locked) {
      out[out.length - 1] = { ...prev, d: prev.d + l.d, paths: prev.paths + l.paths, nodes: prev.nodes + l.nodes, coverage: prev.coverage + l.coverage };
    } else out.push(l);
  }
  return out;
};

export const PRESET_PALETTES: { name: string; colors: string[] }[] = [
  { name: 'Studio', colors: ['#111111', '#6c47ff', '#c9b8ff', '#f4f1ff', '#ffffff'] },
  { name: 'Mono ink', colors: ['#000000', '#3a3a3a', '#8a8a8a', '#d6d6d6', '#ffffff'] },
  { name: 'Sunset', colors: ['#2b1a3d', '#7a2e5c', '#e2574c', '#f6a04d', '#fde8c8'] },
  { name: 'Ocean', colors: ['#0b2545', '#13315c', '#1f7a8c', '#8ecae6', '#e0f4ff'] },
  { name: 'Forest', colors: ['#1b2d1f', '#2f5d3a', '#6a994e', '#a7c957', '#f2e8cf'] },
  { name: 'Candy', colors: ['#3d1f4a', '#ff4d8d', '#ffb3c7', '#9be7ff', '#fff6fb'] },
  { name: 'Earth', colors: ['#3b2618', '#7f4f24', '#b08968', '#ddb892', '#f5ebe0'] },
  { name: 'Neon', colors: ['#0d0221', '#ff00a0', '#00f0ff', '#c6ff00', '#ffffff'] },
];

/* ---------- palette export ---------- */

export const paletteHexList = (layers: DocLayer[]) => paletteOf(layers).map((e) => e.color);

export const paletteJson = (layers: DocLayer[]) =>
  JSON.stringify(
    paletteOf(layers).map((e) => {
      const rgb = parseHex(e.color) ?? [0, 0, 0];
      return { hex: e.color, rgb, hsl: rgbToHsl(rgb), opacity: e.opacity, paths: e.paths, coverage: Math.round(e.coverage * 1000) / 1000 };
    }),
    null,
    2,
  );

export const paletteCss = (layers: DocLayer[]) => `:root {\n${paletteOf(layers).map((e, i) => `  --trace-color-${i + 1}: ${e.color};`).join('\n')}\n}\n`;
