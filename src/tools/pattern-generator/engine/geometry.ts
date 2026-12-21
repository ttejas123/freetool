/*
 * Native SVG geometry helpers. Every function returns path data (the `d` attribute) built
 * from numbers only, so pattern markup never contains user text.
 */

export type Pt = [number, number];

export const SQRT3 = Math.sqrt(3);
const RAD = Math.PI / 180;

/** Numbers rounded to 2 decimals, without "-0". */
export const f = (v: number) => {
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? '0' : String(r);
};

export const polar = (cx: number, cy: number, r: number, deg: number): Pt => [cx + r * Math.cos(deg * RAD), cy + r * Math.sin(deg * RAD)];

export const poly = (pts: Pt[], close = true) => 'M' + pts.map(([x, y]) => `${f(x)} ${f(y)}`).join('L') + (close ? 'Z' : '');
export const seg = (x1: number, y1: number, x2: number, y2: number) => `M${f(x1)} ${f(y1)}L${f(x2)} ${f(y2)}`;
export const rect = (x: number, y: number, w: number, h: number) => `M${f(x)} ${f(y)}h${f(w)}v${f(h)}h${f(-w)}Z`;
export const square = (cx: number, cy: number, half: number) => rect(cx - half, cy - half, half * 2, half * 2);

export const rrect = (x: number, y: number, w: number, h: number, r: number) => {
  const q = Math.max(0, Math.min(r, w / 2, h / 2));
  if (!q) return rect(x, y, w, h);
  return (
    `M${f(x + q)} ${f(y)}H${f(x + w - q)}A${f(q)} ${f(q)} 0 0 1 ${f(x + w)} ${f(y + q)}V${f(y + h - q)}` +
    `A${f(q)} ${f(q)} 0 0 1 ${f(x + w - q)} ${f(y + h)}H${f(x + q)}A${f(q)} ${f(q)} 0 0 1 ${f(x)} ${f(y + h - q)}` +
    `V${f(y + q)}A${f(q)} ${f(q)} 0 0 1 ${f(x + q)} ${f(y)}Z`
  );
};

export const circle = (cx: number, cy: number, r: number) =>
  `M${f(cx - r)} ${f(cy)}a${f(r)} ${f(r)} 0 1 0 ${f(r * 2)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-r * 2)} 0Z`;

export const ellipse = (cx: number, cy: number, rx: number, ry: number) =>
  `M${f(cx - rx)} ${f(cy)}a${f(rx)} ${f(ry)} 0 1 0 ${f(rx * 2)} 0a${f(rx)} ${f(ry)} 0 1 0 ${f(-rx * 2)} 0Z`;

/** Open arc from angle a0 to a1 (degrees, clockwise on screen). */
export const arc = (cx: number, cy: number, r: number, a0: number, a1: number) => {
  const [x0, y0] = polar(cx, cy, r, a0);
  const [x1, y1] = polar(cx, cy, r, a1);
  const large = Math.abs(a1 - a0) % 360 > 180 ? 1 : 0;
  return `M${f(x0)} ${f(y0)}A${f(r)} ${f(r)} 0 ${large} 1 ${f(x1)} ${f(y1)}`;
};

/** Filled ring sector (a thick arc) between radii r0 < r1. */
export const sector = (cx: number, cy: number, r0: number, r1: number, a0: number, a1: number) => {
  const large = a1 - a0 > 180 ? 1 : 0;
  const [ax, ay] = polar(cx, cy, r1, a0);
  const [bx, by] = polar(cx, cy, r1, a1);
  const [c2x, c2y] = polar(cx, cy, r0, a1);
  const [dx, dy] = polar(cx, cy, r0, a0);
  if (r0 <= 0) return `M${f(cx)} ${f(cy)}L${f(ax)} ${f(ay)}A${f(r1)} ${f(r1)} 0 ${large} 1 ${f(bx)} ${f(by)}Z`;
  return (
    `M${f(ax)} ${f(ay)}A${f(r1)} ${f(r1)} 0 ${large} 1 ${f(bx)} ${f(by)}` +
    `L${f(c2x)} ${f(c2y)}A${f(r0)} ${f(r0)} 0 ${large} 0 ${f(dx)} ${f(dy)}Z`
  );
};

export const ngonPts = (cx: number, cy: number, r: number, n: number, rot = -90): Pt[] =>
  Array.from({ length: n }, (_, i) => polar(cx, cy, r, rot + (360 / n) * i));
export const ngon = (cx: number, cy: number, r: number, n: number, rot = -90) => poly(ngonPts(cx, cy, r, n, rot));

export const starPts = (cx: number, cy: number, R: number, r: number, n: number, rot = -90): Pt[] =>
  Array.from({ length: n * 2 }, (_, i) => polar(cx, cy, i % 2 ? r : R, rot + (180 / n) * i));
export const star = (cx: number, cy: number, R: number, r: number, n: number, rot = -90) => poly(starPts(cx, cy, R, r, n, rot));

/** Four-point sparkle with curved (concave) sides. */
export const sparkle = (cx: number, cy: number, a: number, rot = 0) => {
  const p = [0, 90, 180, 270].map((d) => polar(cx, cy, a, d + rot));
  return `M${f(p[0][0])} ${f(p[0][1])}` + [1, 2, 3, 0].map((i) => `Q${f(cx)} ${f(cy)} ${f(p[i][0])} ${f(p[i][1])}`).join('') + 'Z';
};

export const plus = (cx: number, cy: number, a: number) => `M${f(cx - a)} ${f(cy)}H${f(cx + a)}M${f(cx)} ${f(cy - a)}V${f(cy + a)}`;
export const cross = (cx: number, cy: number, a: number) =>
  `M${f(cx - a)} ${f(cy - a)}L${f(cx + a)} ${f(cy + a)}M${f(cx + a)} ${f(cy - a)}L${f(cx - a)} ${f(cy + a)}`;

/** Filled plus shape (Swiss cross) with arm length a and thickness t. */
export const plusShape = (cx: number, cy: number, a: number, t: number) => {
  const h = t / 2;
  return poly([
    [cx - h, cy - a], [cx + h, cy - a], [cx + h, cy - h], [cx + a, cy - h], [cx + a, cy + h], [cx + h, cy + h],
    [cx + h, cy + a], [cx - h, cy + a], [cx - h, cy + h], [cx - a, cy + h], [cx - a, cy - h], [cx - h, cy - h],
  ]);
};

export const diamond = (cx: number, cy: number, rx: number, ry = rx) => poly([[cx, cy - ry], [cx + rx, cy], [cx, cy + ry], [cx - rx, cy]]);

/** Equilateral triangle by centroid; `up` points the apex up. */
export const triangle = (cx: number, cy: number, side: number, up = true) => {
  const h = side * (SQRT3 / 2);
  const s = up ? 1 : -1;
  return poly([[cx, cy - (s * h * 2) / 3], [cx + side / 2, cy + (s * h) / 3], [cx - side / 2, cy + (s * h) / 3]]);
};

/** Scale points toward their centroid. */
export const shrink = (pts: Pt[], k: number): Pt[] => {
  const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length;
  const cy = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  return pts.map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k]);
};

export const rotatePts = (pts: Pt[], cx: number, cy: number, deg: number): Pt[] => {
  const c = Math.cos(deg * RAD);
  const s = Math.sin(deg * RAD);
  return pts.map(([x, y]) => [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c]);
};

/** Petal / leaf from (cx,cy) outward at `deg`, length `len`, half-width `wid`. */
export const petal = (cx: number, cy: number, len: number, wid: number, deg: number) => {
  const [tx, ty] = polar(cx, cy, len, deg);
  const [ax, ay] = polar(cx, cy, len / 2, deg);
  const [l1x, l1y] = polar(ax, ay, wid * 1.3, deg - 90);
  const [r1x, r1y] = polar(ax, ay, wid * 1.3, deg + 90);
  return `M${f(cx)} ${f(cy)}Q${f(l1x)} ${f(l1y)} ${f(tx)} ${f(ty)}Q${f(r1x)} ${f(r1y)} ${f(cx)} ${f(cy)}Z`;
};

/** Leaf centred at (cx,cy) along `deg`. */
export const leaf = (cx: number, cy: number, len: number, wid: number, deg: number) => {
  const [sx, sy] = polar(cx, cy, len / 2, deg + 180);
  return petal(sx, sy, len, wid, deg);
};

/** Heart centred at (cx,cy), roughly 2s wide. */
export const heart = (cx: number, cy: number, s: number) =>
  `M${f(cx)} ${f(cy + s)}C${f(cx - 2 * s)} ${f(cy - 0.3 * s)} ${f(cx - s)} ${f(cy - 2 * s)} ${f(cx)} ${f(cy - s)}` +
  `C${f(cx + s)} ${f(cy - 2 * s)} ${f(cx + 2 * s)} ${f(cy - 0.3 * s)} ${f(cx)} ${f(cy + s)}Z`;

/** Teardrop pointing up. */
export const drop = (cx: number, cy: number, r: number) =>
  `M${f(cx)} ${f(cy - r * 2.2)}C${f(cx + r * 0.6)} ${f(cy - r)} ${f(cx + r)} ${f(cy - r * 0.6)} ${f(cx + r)} ${f(cy)}` +
  `A${f(r)} ${f(r)} 0 0 1 ${f(cx - r)} ${f(cy)}C${f(cx - r)} ${f(cy - r * 0.6)} ${f(cx - r * 0.6)} ${f(cy - r)} ${f(cx)} ${f(cy - r * 2.2)}Z`;

/**
 * Horizontal wave from x0 over `halves` half-periods of length `len`, peak height `amp`.
 * Uses one quadratic per half-period, so an even number of halves ends in phase.
 */
export const wave = (x0: number, y: number, len: number, amp: number, halves: number, startUp = true) => {
  let d = `M${f(x0)} ${f(y)}`;
  for (let i = 0; i < halves; i++) {
    const up = (i % 2 === 0) === startUp;
    d += `Q${f(x0 + len * i + len / 2)} ${f(y + (up ? -2 * amp : 2 * amp))} ${f(x0 + len * (i + 1))} ${f(y)}`;
  }
  return d;
};

/** Same wave running downwards. */
export const vwave = (x: number, y0: number, len: number, amp: number, halves: number, startRight = true) => {
  let d = `M${f(x)} ${f(y0)}`;
  for (let i = 0; i < halves; i++) {
    const right = (i % 2 === 0) === startRight;
    d += `Q${f(x + (right ? 2 * amp : -2 * amp))} ${f(y0 + len * i + len / 2)} ${f(x)} ${f(y0 + len * (i + 1))}`;
  }
  return d;
};

/** Smooth sine through `steps` samples per period (cubic Catmull-Rom), from x0 to x0 + w. */
export const sine = (x0: number, y: number, w: number, amp: number, periods = 1, phase = 0, steps = 16, harmonics: [number, number][] = []) => {
  const pts: Pt[] = [];
  const n = steps * periods;
  for (let i = -1; i <= n + 1; i++) {
    const t = i / n;
    let v = Math.sin(2 * Math.PI * (periods * t + phase));
    for (const [mult, a] of harmonics) v += a * Math.sin(2 * Math.PI * (periods * mult * t + phase));
    pts.push([x0 + w * t, y + amp * v]);
  }
  return smoothOpen(pts);
};

/** Smooth sine running downwards from y0 to y0 + h, centred on x. */
export const vsine = (x: number, y0: number, h: number, amp: number, periods = 1, phase = 0, steps = 16) => {
  const pts: Pt[] = [];
  const n = steps * periods;
  for (let i = -1; i <= n + 1; i++) {
    const t = i / n;
    pts.push([x + amp * Math.sin(2 * Math.PI * (periods * t + phase)), y0 + h * t]);
  }
  return smoothOpen(pts);
};

/** Catmull-Rom through points (first and last are only used as tangents). */
export const smoothOpen = (pts: Pt[]) => {
  let d = `M${f(pts[1][0])} ${f(pts[1][1])}`;
  for (let i = 1; i < pts.length - 2; i++) {
    const [p0, p1, p2, p3] = [pts[i - 1], pts[i], pts[i + 1], pts[i + 2]];
    d += `C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return d;
};

/** Closed smooth curve through points. */
export const smoothClosed = (pts: Pt[]) => {
  const n = pts.length;
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    d += `C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return d + 'Z';
};

/** Deterministic pseudo-random numbers (mulberry32), so seeded patterns look the same every time. */
export const rng = (seed: number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** Irregular rounded blob. */
export const blob = (cx: number, cy: number, r: number, rand: () => number, points = 7, jitter = 0.35) =>
  smoothClosed(
    Array.from({ length: points }, (_, i) => polar(cx, cy, r * (1 - jitter / 2 + jitter * rand()), (360 / points) * i + rand() * 12)),
  );

/** Irregular polygon (terrazzo chips). */
export const shard = (cx: number, cy: number, r: number, rand: () => number, points = 5) =>
  poly(Array.from({ length: points }, (_, i) => polar(cx, cy, r * (0.55 + 0.45 * rand()), (360 / points) * (i + rand() * 0.6))));

export const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/** Centres of a grid of cols × rows cells inside w × h; odd rows shift by half a cell when `stagger`. */
export const lattice = (w: number, h: number, cols: number, rows: number, stagger = false): Pt[] => {
  const cw = w / cols;
  const ch = h / rows;
  const out: Pt[] = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) out.push([cw * (i + 0.5) + (stagger && j % 2 ? cw / 2 : 0), ch * (j + 0.5)]);
  return out;
};

/**
 * Pixel art: rows of characters, '.' empty, '1'–'4' a colour slot. Returns one path per slot.
 * `inset` shrinks each pixel (0 = touching).
 */
export const bitmap = (rows: string[], px: number, ox = 0, oy = 0, inset = 0): string[] => {
  const out = ['', '', '', ''];
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      const slot = '1234'.indexOf(ch);
      if (slot >= 0) out[slot] += rect(ox + x * px + inset, oy + y * px + inset, px - inset * 2, px - inset * 2);
    }),
  );
  return out;
};
