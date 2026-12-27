/* Binary mask helpers: closing (gap filling), Zhang–Suen thinning and skeleton → polylines. */
import type { Pt } from './geometry';

/** Max (dilate) or min (erode) over a square window, done as two 1-D passes. */
const sweep = (m: Uint8Array, w: number, h: number, r: number, dilate: boolean) => {
  const tmp = new Uint8Array(w * h);
  const out = new Uint8Array(w * h);
  const want = dilate ? 1 : 0;
  // horizontal: count matching pixels in the window
  for (let y = 0; y < h; y++) {
    let n = 0;
    for (let x = 0; x <= Math.min(r, w - 1); x++) n += m[y * w + x] === want ? 1 : 0;
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = n > 0 ? want : 1 - want;
      const add = x + r + 1;
      const rem = x - r;
      if (add < w && m[y * w + add] === want) n++;
      if (rem >= 0 && m[y * w + rem] === want) n--;
    }
  }
  for (let x = 0; x < w; x++) {
    let n = 0;
    for (let y = 0; y <= Math.min(r, h - 1); y++) n += tmp[y * w + x] === want ? 1 : 0;
    for (let y = 0; y < h; y++) {
      out[y * w + x] = n > 0 ? want : 1 - want;
      const add = y + r + 1;
      const rem = y - r;
      if (add < h && tmp[add * w + x] === want) n++;
      if (rem >= 0 && tmp[rem * w + x] === want) n--;
    }
  }
  return out;
};

/** Close gaps up to about 2·r px wide (dilate, then erode). */
export const closeMask = (m: Uint8Array, w: number, h: number, r: number) => (r > 0 ? sweep(sweep(m, w, h, r, true), w, h, r, false) : m);

/** Zhang–Suen thinning: reduces strokes to 1 px wide lines along their middle. */
export const thin = (src: Uint8Array, w: number, h: number) => {
  const m = new Uint8Array(src);
  const at = (x: number, y: number) => (x >= 0 && y >= 0 && x < w && y < h ? m[y * w + x] : 0);
  const del: number[] = [];
  let changed = true;
  let guard = 0;
  while (changed && guard++ < 200) {
    changed = false;
    for (let step = 0; step < 2; step++) {
      del.length = 0;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (!m[y * w + x]) continue;
          const p2 = at(x, y - 1);
          const p3 = at(x + 1, y - 1);
          const p4 = at(x + 1, y);
          const p5 = at(x + 1, y + 1);
          const p6 = at(x, y + 1);
          const p7 = at(x - 1, y + 1);
          const p8 = at(x - 1, y);
          const p9 = at(x - 1, y - 1);
          const b = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
          if (b < 2 || b > 6) continue;
          const seq = [p2, p3, p4, p5, p6, p7, p8, p9, p2];
          let a = 0;
          for (let i = 0; i < 8; i++) if (!seq[i] && seq[i + 1]) a++;
          if (a !== 1) continue;
          if (step === 0 ? p2 * p4 * p6 || p4 * p6 * p8 : p2 * p4 * p8 || p2 * p6 * p8) continue;
          del.push(y * w + x);
        }
      }
      for (const i of del) m[i] = 0;
      if (del.length) changed = true;
    }
  }
  return m;
};

const N8: Pt[] = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
  [1, 1],
  [-1, 1],
  [-1, -1],
  [1, -1],
];
const RING: Pt[] = [
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
];

/**
 * Skeleton → polylines. Pixels where the line ends or branches (crossing number ≠ 2) are nodes;
 * the walk goes node to node, then any closed loops left over are walked on their own.
 */
export const skeletonLines = (sk: Uint8Array, w: number, h: number): Pt[][] => {
  const at = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && sk[y * w + x] === 1;
  const crossing = (x: number, y: number) => {
    let c = 0;
    for (let i = 0; i < 8; i++) {
      const a = RING[i];
      const b = RING[(i + 1) % 8];
      if (!at(x + a[0], y + a[1]) && at(x + b[0], y + b[1])) c++;
    }
    return c;
  };
  const node = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (sk[y * w + x] && crossing(x, y) !== 2) node[y * w + x] = 1;
  const seen = new Uint8Array(w * h);
  const usedPair = new Set<number>();
  const lines: Pt[][] = [];
  const walk = (sx: number, sy: number, fx: number, fy: number) => {
    const line: Pt[] = [
      [sx, sy],
      [fx, fy],
    ];
    let px = sx;
    let py = sy;
    let x = fx;
    let y = fy;
    seen[y * w + x] = 1;
    for (let guard = 0; guard < w * h && !node[y * w + x]; guard++) {
      let next: Pt | null = null;
      for (const [dx, dy] of N8) {
        const nx = x + dx;
        const ny = y + dy;
        if ((nx === px && ny === py) || !at(nx, ny)) continue;
        const k = ny * w + nx;
        if (node[k] && !(nx === sx && ny === sy && line.length < 3)) {
          next = [nx, ny];
          break;
        }
        if (!seen[k] && !next) next = [nx, ny];
      }
      if (!next) break;
      px = x;
      py = y;
      [x, y] = next;
      line.push([x, y]);
      if (!node[y * w + x]) seen[y * w + x] = 1;
    }
    return line;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!node[y * w + x]) continue;
      for (const [dx, dy] of N8) {
        const nx = x + dx;
        const ny = y + dy;
        if (!at(nx, ny)) continue;
        const k = ny * w + nx;
        if (node[k]) {
          const a = Math.min(k, y * w + x);
          const b = Math.max(k, y * w + x);
          const key = a * w * h + b;
          if (!usedPair.has(key)) {
            usedPair.add(key);
            lines.push([
              [x, y],
              [nx, ny],
            ]);
          }
          continue;
        }
        if (seen[k]) continue;
        lines.push(walk(x, y, nx, ny));
      }
      // a lone dot
      if (crossing(x, y) === 0) lines.push([[x, y]]);
    }
  }
  // closed loops with no nodes
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const k = y * w + x;
      if (!sk[k] || seen[k] || node[k]) continue;
      seen[k] = 1;
      node[k] = 1; // treat the start as a node so the walk stops when it comes back
      let first: Pt | null = null;
      for (const [dx, dy] of N8) if (at(x + dx, y + dy) && !seen[(y + dy) * w + x + dx]) first = first ?? [x + dx, y + dy];
      if (first) {
        const line = walk(x, y, first[0], first[1]);
        lines.push(line);
      }
    }
  }
  return lines;
};

/** Length of a polyline in px. */
export const lineLength = (l: Pt[]) => {
  let s = 0;
  for (let i = 1; i < l.length; i++) s += Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]);
  return s;
};
