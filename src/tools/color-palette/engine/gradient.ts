/*
 * Gradients: linear, radial, conic and mesh-style (several soft radial spots over a base colour).
 *
 * The colours between two stops are mixed by this engine in the chosen space (OKLCH, OKLab, …) and
 * written as extra stops, so the plain CSS works in every browser and the SVG and PNG match it.
 * A modern `in <space>` version is written as well for browsers that support CSS Color 4 gradients.
 */
import { cssColor, toHex } from './format';
import { toGamut } from './gamut';
import { mix, type HueMode, type MixSpace } from './mix';
import { between, rng } from './random';
import { color, convert, isPolar, type Color, type Space } from './spaces';

export type GradientKind = 'linear' | 'radial' | 'conic' | 'mesh';
export interface Stop {
  id: string;
  color: Color;
  /** 0–100 (%). */
  pos: number;
}
export interface MeshPoint {
  id: string;
  color: Color;
  /** Position 0–100 (%). */
  x: number;
  y: number;
  /** How far the colour spreads, % of the distance to the farthest corner. */
  size: number;
}
export interface Gradient {
  kind: GradientKind;
  /** Degrees: direction (linear) or start (conic); 0 points up, turning clockwise, as in CSS. */
  angle: number;
  stops: Stop[];
  space: MixSpace;
  hue: HueMode;
  /** Centre (radial and conic), %. */
  cx: number;
  cy: number;
  shape: 'circle' | 'ellipse';
  mesh: MeshPoint[];
  /** Mesh base colour. */
  base: Color;
}
export type Animation = 'none' | 'rotate' | 'pan';

let gid = 0;
export const gradId = () => `g${++gid}`;
const oklchOf = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return convert(color('srgb', [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]), 'oklch');
};

export const sortedStops = (g: Gradient) => [...g.stops].sort((a, b) => a.pos - b.pos);

/** Stops with in-between colours added (mixed in the gradient's space), for output that works everywhere. */
export const sampleStops = (g: Gradient, perSegment = 12) => {
  const s = sortedStops(g);
  if (s.length === 1) return [{ color: s[0].color, pos: 0 }, { color: s[0].color, pos: 100 }];
  const out: { color: Color; pos: number }[] = [];
  for (let i = 0; i < s.length - 1; i++) {
    const a = s[i];
    const b = s[i + 1];
    const n = b.pos - a.pos < 0.01 ? 1 : perSegment;
    for (let k = 0; k < n; k++) out.push({ color: mix(a.color, b.color, k / n, g.space, g.hue), pos: a.pos + ((b.pos - a.pos) * k) / n });
  }
  out.push({ color: s[s.length - 1].color, pos: s[s.length - 1].pos });
  return out;
};
/** The gradient's colour at t (0–100), as a stop list would show it. */
export const colorAt = (g: Gradient, t: number) => {
  const s = sortedStops(g);
  if (t <= s[0].pos) return s[0].color;
  for (let i = 0; i < s.length - 1; i++) if (t <= s[i + 1].pos) return mix(s[i].color, s[i + 1].color, (t - s[i].pos) / (s[i + 1].pos - s[i].pos || 1), g.space, g.hue);
  return s[s.length - 1].color;
};

const r2 = (v: number) => Math.round(v * 100) / 100;
const hexA = (c: Color) => toHex(toGamut(c, 'srgb'), c.alpha < 1);
const clear = (c: Color) => ({ ...c, alpha: 0 });
const method = (g: Gradient) => `in ${g.space}${isPolar(g.space as Space) ? ` ${g.hue} hue` : ''}`;

/** The `background-image` value: `fallback` works everywhere, `modern` uses CSS Color 4 interpolation. */
export const gradientCss = (g: Gradient, angleVar?: string) => {
  const ang = angleVar ?? `${r2(g.angle)}deg`;
  if (g.kind === 'mesh') {
    const layers = (wide: boolean) =>
      g.mesh
        .map((p) => {
          const c = wide ? cssColor(p.color) : hexA(p.color);
          const t = wide ? cssColor(clear(p.color)) : hexA(clear(p.color));
          return `radial-gradient(circle at ${r2(p.x)}% ${r2(p.y)}%, ${c} 0%, ${t} ${r2(p.size)}%)`;
        })
        .concat(wide ? `linear-gradient(${cssColor(g.base)}, ${cssColor(g.base)})` : `linear-gradient(${hexA(g.base)}, ${hexA(g.base)})`)
        .join(',\n    ');
    return { fallback: layers(false), modern: layers(true) };
  }
  const head = g.kind === 'linear' ? ang : g.kind === 'radial' ? `${g.shape} at ${r2(g.cx)}% ${r2(g.cy)}%` : `from ${ang} at ${r2(g.cx)}% ${r2(g.cy)}%`;
  const fn = `${g.kind}-gradient`;
  const fallback = `${fn}(${head}, ${sampleStops(g)
    .map((s) => `${hexA(s.color)} ${r2(s.pos)}%`)
    .join(', ')})`;
  const modern = `${fn}(${head} ${method(g)}, ${sortedStops(g)
    .map((s) => `${cssColor(s.color)} ${r2(s.pos)}%`)
    .join(', ')})`;
  return { fallback, modern };
};

/** A full CSS rule for `selector`, with the optional animation. */
export const gradientRule = (g: Gradient, selector: string, anim: Animation = 'none', seconds = 8) => {
  const rotate = anim === 'rotate' && (g.kind === 'linear' || g.kind === 'conic');
  const { fallback, modern } = gradientCss(g, rotate ? 'var(--ft-angle)' : undefined);
  const name = selector.replace(/[^\w-]/g, '') || 'gradient';
  let css = '';
  if (rotate) css += `@property --ft-angle {\n  syntax: '<angle>';\n  inherits: false;\n  initial-value: ${r2(g.angle)}deg;\n}\n\n`;
  css += `${selector} {\n  background-image: ${fallback};\n  background-image: ${modern};\n`;
  if (rotate) css += `  animation: ${name}-spin ${seconds}s linear infinite;\n`;
  if (anim === 'pan') css += `  background-size: 200% 200%;\n  animation: ${name}-pan ${seconds}s ease-in-out infinite alternate;\n`;
  css += '}\n';
  if (rotate) css += `\n@keyframes ${name}-spin {\n  to { --ft-angle: ${r2(g.angle + 360)}deg; }\n}\n`;
  if (anim === 'pan') css += `\n@keyframes ${name}-pan {\n  from { background-position: 0% 50%; }\n  to { background-position: 100% 50%; }\n}\n`;
  if (anim !== 'none') css += `\n@media (prefers-reduced-motion: reduce) {\n  ${selector} { animation: none; }\n}\n`;
  return css;
};

/* ---------- geometry shared by SVG and PNG (matches CSS) ---------- */

/** CSS gradient line for an angle in a W×H box. */
export const linearLine = (angle: number, W: number, H: number) => {
  const a = (angle * Math.PI) / 180;
  const dx = Math.sin(a);
  const dy = -Math.cos(a);
  const half = (Math.abs(W * dx) + Math.abs(H * dy)) / 2;
  return { x1: W / 2 - dx * half, y1: H / 2 - dy * half, x2: W / 2 + dx * half, y2: H / 2 + dy * half };
};
/** CSS `farthest-corner` radii for a radial gradient centred at (cx, cy). */
export const radialRadii = (shape: 'circle' | 'ellipse', cx: number, cy: number, W: number, H: number) => {
  const fx = Math.max(cx, W - cx);
  const fy = Math.max(cy, H - cy);
  if (shape === 'circle') {
    const r = Math.hypot(fx, fy);
    return { rx: r, ry: r };
  }
  // the ellipse through the farthest corner with the closest-side aspect ratio
  const sx = Math.max(1e-6, Math.min(cx, W - cx));
  const sy = Math.max(1e-6, Math.min(cy, H - cy));
  const k = Math.hypot(fx / sx, fy / sy);
  return { rx: sx * k, ry: sy * k };
};
const farthest = (x: number, y: number, W: number, H: number) => Math.hypot(Math.max(x, W - x), Math.max(y, H - y));

const svgStops = (list: { color: Color; pos: number }[]) =>
  list
    .map((s) => {
      const c = toGamut(s.color, 'srgb');
      return `<stop offset="${r2(s.pos)}%" stop-color="${toHex(c, false)}"${c.alpha < 1 ? ` stop-opacity="${r2(c.alpha)}"` : ''}/>`;
    })
    .join('');

/** SVG of the gradient at W×H, or null for conic (SVG has no conic gradients). */
export const gradientSvg = (g: Gradient, W: number, H: number): string | null => {
  const open = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`;
  if (g.kind === 'conic') return null;
  if (g.kind === 'linear') {
    const l = linearLine(g.angle, W, H);
    return `${open}<defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="${r2(l.x1)}" y1="${r2(l.y1)}" x2="${r2(l.x2)}" y2="${r2(l.y2)}">${svgStops(sampleStops(g))}</linearGradient></defs><rect width="${W}" height="${H}" fill="url(#g)"/></svg>`;
  }
  if (g.kind === 'radial') {
    const cx = (g.cx / 100) * W;
    const cy = (g.cy / 100) * H;
    const { rx, ry } = radialRadii(g.shape, cx, cy, W, H);
    return `${open}<defs><radialGradient id="g" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1" gradientTransform="translate(${r2(cx)} ${r2(cy)}) scale(${r2(rx)} ${r2(ry)})">${svgStops(sampleStops(g))}</radialGradient></defs><rect width="${W}" height="${H}" fill="url(#g)"/></svg>`;
  }
  const base = toGamut(g.base, 'srgb');
  let defs = '';
  let body = `<rect width="${W}" height="${H}" fill="${toHex(base, false)}"${base.alpha < 1 ? ` fill-opacity="${r2(base.alpha)}"` : ''}/>`;
  // CSS paints the first layer on top, so draw in reverse
  [...g.mesh].reverse().forEach((p, i) => {
    const x = (p.x / 100) * W;
    const y = (p.y / 100) * H;
    const r = farthest(x, y, W, H);
    defs += `<radialGradient id="m${i}" gradientUnits="userSpaceOnUse" cx="${r2(x)}" cy="${r2(y)}" r="${r2(r)}">${svgStops([
      { color: p.color, pos: 0 },
      { color: clear(p.color), pos: p.size },
    ])}</radialGradient>`;
    body += `<rect width="${W}" height="${H}" fill="url(#m${i})"/>`;
  });
  return `${open}<defs>${defs}</defs>${body}</svg>`;
};

/** Paints the gradient on a 2D canvas context of size W×H (same geometry and stops as the CSS). */
export const paintGradient = (ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, g: Gradient, W: number, H: number) => {
  const add = (gr: CanvasGradient, list: { color: Color; pos: number }[]) => list.forEach((s) => gr.addColorStop(Math.min(1, Math.max(0, s.pos / 100)), hexA(s.color)));
  ctx.clearRect(0, 0, W, H);
  if (g.kind === 'linear') {
    const l = linearLine(g.angle, W, H);
    const gr = ctx.createLinearGradient(l.x1, l.y1, l.x2, l.y2);
    add(gr, sampleStops(g));
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, W, H);
  } else if (g.kind === 'radial') {
    const cx = (g.cx / 100) * W;
    const cy = (g.cy / 100) * H;
    const { rx, ry } = radialRadii(g.shape, cx, cy, W, H);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(rx, ry);
    const gr = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    add(gr, sampleStops(g));
    ctx.fillStyle = gr;
    ctx.fillRect(-cx / rx, -cy / ry, W / rx, H / ry);
    ctx.restore();
  } else if (g.kind === 'conic') {
    const gr = ctx.createConicGradient(((g.angle - 90) * Math.PI) / 180, (g.cx / 100) * W, (g.cy / 100) * H);
    add(gr, sampleStops(g));
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, W, H);
  } else {
    ctx.fillStyle = hexA(g.base);
    ctx.fillRect(0, 0, W, H);
    [...g.mesh].reverse().forEach((p) => {
      const x = (p.x / 100) * W;
      const y = (p.y / 100) * H;
      const gr = ctx.createRadialGradient(x, y, 0, x, y, farthest(x, y, W, H));
      add(gr, [
        { color: p.color, pos: 0 },
        { color: clear(p.color), pos: p.size },
      ]);
      ctx.fillStyle = gr;
      ctx.fillRect(0, 0, W, H);
    });
  }
};

/* ---------- presets and random ---------- */

const stops = (...hex: string[]): Stop[] => hex.map((h, i) => ({ id: gradId(), color: oklchOf(h), pos: hex.length === 1 ? 0 : (i / (hex.length - 1)) * 100 }));
const pts = (base: string, ...p: [string, number, number, number][]) => ({ base: oklchOf(base), mesh: p.map(([h, x, y, size]) => ({ id: gradId(), color: oklchOf(h), x, y, size })) });

export const DEFAULT_GRADIENT: Gradient = { kind: 'linear', angle: 135, stops: stops('#5b2be0', '#f0abfc'), space: 'oklch', hue: 'shorter', cx: 50, cy: 50, shape: 'circle', ...pts('#f3f1f8', ['#c4b5fd', 20, 25, 60], ['#d4fbb6', 80, 30, 55], ['#fbcfe8', 55, 85, 60]) };

/** Original presets (made for this tool). */
export const GRADIENT_PRESETS: { name: string; g: () => Gradient }[] = [
  { name: 'Lilac dawn', g: () => ({ ...DEFAULT_GRADIENT, kind: 'linear', angle: 160, stops: stops('#ddd6fe', '#fbcfe8', '#fef3c7') }) },
  { name: 'Mint lime', g: () => ({ ...DEFAULT_GRADIENT, kind: 'linear', angle: 120, stops: stops('#a7f3d0', '#d9f99d') }) },
  { name: 'Deep sea', g: () => ({ ...DEFAULT_GRADIENT, kind: 'linear', angle: 180, stops: stops('#0ea5e9', '#1e3a8a', '#0b1026') }) },
  { name: 'Ember', g: () => ({ ...DEFAULT_GRADIENT, kind: 'radial', shape: 'ellipse', cx: 50, cy: 100, stops: stops('#fde68a', '#f97316', '#7f1d1d') }) },
  { name: 'Studio', g: () => ({ ...DEFAULT_GRADIENT }) },
  { name: 'Spectrum', g: () => ({ ...DEFAULT_GRADIENT, kind: 'conic', angle: 0, hue: 'longer', stops: stops('#ef4444', '#ef4444') }) },
  { name: 'Pastel wheel', g: () => ({ ...DEFAULT_GRADIENT, kind: 'conic', angle: 45, stops: stops('#fbcfe8', '#c7d2fe', '#bbf7d0', '#fef08a', '#fbcfe8') }) },
  { name: 'Spotlight', g: () => ({ ...DEFAULT_GRADIENT, kind: 'radial', shape: 'circle', cx: 30, cy: 30, stops: stops('#ffffff', '#c4b5fd', '#3b0764') }) },
  { name: 'Soft mesh', g: () => ({ ...DEFAULT_GRADIENT, kind: 'mesh' }) },
  { name: 'Aurora', g: () => ({ ...DEFAULT_GRADIENT, kind: 'mesh', ...pts('#0b1026', ['#22d3ee', 15, 20, 55], ['#a3e635', 70, 15, 50], ['#c026d3', 85, 80, 60], ['#4f46e5', 25, 85, 55]) }) },
  { name: 'Peach cream', g: () => ({ ...DEFAULT_GRADIENT, kind: 'mesh', ...pts('#fff7ed', ['#fdba74', 10, 10, 60], ['#fda4af', 90, 40, 55], ['#fde68a', 40, 95, 60]) }) },
  { name: 'Night city', g: () => ({ ...DEFAULT_GRADIENT, kind: 'linear', angle: 200, space: 'oklab', stops: stops('#f472b6', '#7c3aed', '#0f172a') }) },
];

/** A random gradient from a seed (the same seed always gives the same gradient). */
export const randomGradient = (seed: string): Gradient => {
  const r = rng(`gradient|${seed}`);
  const kinds: GradientKind[] = ['linear', 'linear', 'radial', 'conic', 'mesh', 'mesh'];
  const kind = kinds[Math.floor(r() * kinds.length)];
  const h0 = r() * 360;
  const spread = between(r, 40, 160);
  const pastel = r() < 0.4;
  const col = (h: number) => convert(toGamut(color('oklch', [pastel ? between(r, 0.82, 0.93) : between(r, 0.5, 0.82), pastel ? between(r, 0.05, 0.11) : between(r, 0.12, 0.22), ((h % 360) + 360) % 360]), 'srgb'), 'oklch');
  const n = 2 + Math.floor(r() * 2);
  const st: Stop[] = Array.from({ length: n }, (_, i) => ({ id: gradId(), color: col(h0 + (spread * i) / (n - 1)), pos: (i / (n - 1)) * 100 }));
  if (kind === 'conic') st.push({ id: gradId(), color: st[0].color, pos: 100 });
  if (kind === 'conic') st.forEach((s, i) => (s.pos = (i / (st.length - 1)) * 100));
  const mesh: MeshPoint[] = Array.from({ length: 3 + Math.floor(r() * 2) }, (_, i) => ({ id: gradId(), color: col(h0 + i * (spread / 2)), x: Math.round(between(r, 5, 95)), y: Math.round(between(r, 5, 95)), size: Math.round(between(r, 45, 70)) }));
  return {
    kind,
    angle: Math.round(r() * 360),
    stops: st,
    space: 'oklch',
    hue: 'shorter',
    cx: Math.round(between(r, 20, 80)),
    cy: Math.round(between(r, 20, 80)),
    shape: r() < 0.5 ? 'circle' : 'ellipse',
    mesh,
    base: col(h0 + 180),
  };
};
