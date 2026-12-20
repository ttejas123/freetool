/*
 * Bitmap → vector tracing (our own code, no dependencies).
 *
 *   1. shrink the image to the detail size and soften it a little,
 *   2. reduce it to N colours (k-means), or to black and white,
 *   3. for each colour, from the most common down, trace the outline of "this colour or any rarer one"
 *      (stacked layers, so neighbouring colours never leave hairline gaps),
 *   4. drop tiny specks, simplify the outlines (Ramer–Douglas–Peucker) and optionally round the corners.
 */

export type TraceMode = 'colour' | 'bw';
export interface TraceOptions {
  mode: TraceMode;
  colors: number;
  threshold: number; // black & white cut-off, 0–255
  invert: boolean;
  detail: number; // longest side in px while tracing
  blur: number; // softening passes, 0–3
  specks: number; // drop shapes smaller than this many px²
  simplify: number; // outline tolerance in px
  smooth: boolean; // round corners with curves
}
export interface TraceResult {
  svg: string;
  width: number;
  height: number;
  shapes: number;
  palette: string[];
}

type Pt = [number, number];

const toHex = (c: number[]) => '#' + c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');

const boxBlur = (px: Uint8ClampedArray, w: number, h: number) => {
  const src = new Uint8ClampedArray(px);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const s = [0, 0, 0, 0];
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          const i = (yy * w + xx) * 4;
          s[0] += src[i];
          s[1] += src[i + 1];
          s[2] += src[i + 2];
          s[3] += src[i + 3];
          n++;
        }
      }
      const i = (y * w + x) * 4;
      px[i] = s[0] / n;
      px[i + 1] = s[1] / n;
      px[i + 2] = s[2] / n;
      px[i + 3] = s[3] / n;
    }
  }
};

/*
 * Colours are compared in a brightness + colour space where hue counts more than in plain RGB,
 * so a pale lime or pink stays apart from white instead of being merged into it.
 */
const CHROMA = 2;
const toTone = (r: number, g: number, b: number) => {
  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  return [y, (b - y) * CHROMA, (r - y) * CHROMA];
};
const fromTone = ([y, cb, cr]: number[]) => {
  const r = y + cr / CHROMA;
  const b = y + cb / CHROMA;
  return [r, (y - 0.299 * r - 0.114 * b) / 0.587, b];
};

/** k-means (in tone space) on a sample of the opaque pixels; returns the centres. */
const kmeans = (px: Uint8ClampedArray, k: number): number[][] => {
  const sample: number[][] = [];
  const keys: number[] = [];
  const total = px.length / 4;
  const stride = Math.max(1, Math.floor(total / 20000));
  for (let i = 0; i < total; i += stride) {
    if (px[i * 4 + 3] < 128) continue;
    sample.push(toTone(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]));
    keys.push(((px[i * 4] >> 4) << 8) | ((px[i * 4 + 1] >> 4) << 4) | (px[i * 4 + 2] >> 4));
  }
  if (!sample.length) return [[0, 0, 0]];
  // starting colours: group the sample into coarse colour bins, then repeatedly take the bin that is both
  // common and far from the colours already picked (so big areas win over thin blended edges)
  const dist = (p: number[], c: number[]) => (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2;
  const bins = new Map<number, number[]>();
  sample.forEach((p, i) => {
    const key = keys[i];
    const b = bins.get(key);
    if (b) {
      b[0] += p[0];
      b[1] += p[1];
      b[2] += p[2];
      b[3]++;
    } else bins.set(key, [p[0], p[1], p[2], 1]);
  });
  const groups = [...bins.values()].map((b) => ({ c: [b[0] / b[3], b[1] / b[3], b[2] / b[3]], n: b[3] }));
  groups.sort((a, b) => b.n - a.n);
  let centres = [groups[0].c];
  const near = groups.map((g) => dist(g.c, groups[0].c));
  while (centres.length < k) {
    let best = -1;
    let score = 0;
    for (let i = 0; i < groups.length; i++) {
      const sc = near[i] * Math.sqrt(groups[i].n);
      if (near[i] > 600 && sc > score) {
        score = sc;
        best = i;
      }
    }
    if (best < 0) break; // no more distinct colours
    const c = groups[best].c;
    centres.push(c);
    for (let i = 0; i < groups.length; i++) near[i] = Math.min(near[i], dist(groups[i].c, c));
  }
  for (let iter = 0; iter < 10; iter++) {
    const sums = centres.map(() => [0, 0, 0, 0]);
    for (const p of sample) {
      let best = 0;
      let bd = Infinity;
      for (let c = 0; c < centres.length; c++) {
        const d = (p[0] - centres[c][0]) ** 2 + (p[1] - centres[c][1]) ** 2 + (p[2] - centres[c][2]) ** 2;
        if (d < bd) {
          bd = d;
          best = c;
        }
      }
      const s = sums[best];
      s[0] += p[0];
      s[1] += p[1];
      s[2] += p[2];
      s[3]++;
    }
    centres = centres.map((c, i) => (sums[i][3] ? [sums[i][0] / sums[i][3], sums[i][1] / sums[i][3], sums[i][2] / sums[i][3]] : c));
  }
  return centres;
};

/** Closed outlines of a mask, along pixel edges, clockwise for shapes and counter-clockwise for holes. */
const outlines = (mask: Uint8Array, w: number, h: number): Pt[][] => {
  const W = w + 1;
  const at = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] === 1;
  // out-edges per grid vertex: direction 0 right, 1 down, 2 left, 3 up
  const edges = new Map<number, number[]>();
  const add = (x: number, y: number, dir: number) => {
    const key = y * W + x;
    const list = edges.get(key);
    if (list) list.push(dir);
    else edges.set(key, [dir]);
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!at(x, y)) continue;
      if (!at(x, y - 1)) add(x, y, 0);
      if (!at(x + 1, y)) add(x + 1, y, 1);
      if (!at(x, y + 1)) add(x + 1, y + 1, 2);
      if (!at(x - 1, y)) add(x, y + 1, 3);
    }
  }
  const DX = [1, 0, -1, 0];
  const DY = [0, 1, 0, -1];
  const loops: Pt[][] = [];
  for (const [startKey, list] of edges) {
    while (list.length) {
      let dir = list.pop() as number;
      let x = startKey % W;
      let y = Math.floor(startKey / W);
      const loop: Pt[] = [[x, y]];
      let prev = dir;
      for (let guard = 0; guard < 4 * w * h + 8; guard++) {
        x += DX[dir];
        y += DY[dir];
        const key = y * W + x;
        if (key === startKey) break; // closed; any other edges here start their own loop
        const out = edges.get(key);
        if (!out || !out.length) break;
        // at a pinch point prefer turning right, so touching corners stay separate shapes
        let pick = 0;
        if (out.length > 1) {
          const want = [(prev + 1) % 4, prev, (prev + 3) % 4].find((d) => out.includes(d));
          pick = want === undefined ? 0 : out.indexOf(want);
        }
        dir = out.splice(pick, 1)[0];
        if (dir !== prev) loop.push([x, y]);
        prev = dir;
      }
      if (loop.length > 2) loops.push(loop);
    }
  }
  return loops;
};

const area = (pts: Pt[]) => {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
};

const rdp = (pts: Pt[], tol: number): Pt[] => {
  if (pts.length < 3 || tol <= 0) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop() as [number, number];
    const [ax, ay] = pts[a];
    const [bx, by] = pts[b];
    const len = Math.hypot(bx - ax, by - ay) || 1;
    let far = -1;
    let fd = tol;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / len;
      if (d > fd) {
        fd = d;
        far = i;
      }
    }
    if (far > 0) {
      keep[far] = 1;
      stack.push([a, far], [far, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
};

/** Simplify a closed loop: split at the point farthest from the start so both halves keep their shape. */
const simplifyLoop = (loop: Pt[], tol: number) => {
  if (loop.length < 4 || tol <= 0) return loop;
  let far = 0;
  let fd = -1;
  for (let i = 1; i < loop.length; i++) {
    const d = (loop[i][0] - loop[0][0]) ** 2 + (loop[i][1] - loop[0][1]) ** 2;
    if (d > fd) {
      fd = d;
      far = i;
    }
  }
  const a = rdp(loop.slice(0, far + 1), tol);
  const b = rdp([...loop.slice(far), loop[0]], tol);
  return [...a.slice(0, -1), ...b.slice(0, -1)];
};

const f = (v: number) => Math.round(v * 10) / 10;
const pathOf = (p: Pt[], smooth: boolean) => {
  if (!smooth || p.length < 3) return 'M' + p.map(([x, y]) => `${f(x)} ${f(y)}`).join('L') + 'Z';
  // corner cutting: curve through the middle of every side, each corner as the control point
  const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const start = mid(p[p.length - 1], p[0]);
  let d = `M${f(start[0])} ${f(start[1])}`;
  for (let i = 0; i < p.length; i++) {
    const m = mid(p[i], p[(i + 1) % p.length]);
    d += `Q${f(p[i][0])} ${f(p[i][1])} ${f(m[0])} ${f(m[1])}`;
  }
  return d + 'Z';
};

export const trace = (img: HTMLImageElement, o: TraceOptions): TraceResult => {
  const scale = Math.min(1, o.detail / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { svg: '', width: w, height: h, shapes: 0, palette: [] };
  ctx.drawImage(img, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;
  for (let i = 0; i < o.blur; i++) boxBlur(px, w, h);

  // every pixel gets a colour index (-1 = transparent)
  const label = new Int16Array(w * h);
  let centres: number[][]; // in tone space for colour mode
  let colours: number[][]; // what gets written
  if (o.mode === 'bw') {
    const dark = o.invert ? [255, 255, 255] : [17, 17, 17];
    const light = o.invert ? [17, 17, 17] : [255, 255, 255];
    centres = [light, dark];
    colours = centres;
    for (let i = 0; i < w * h; i++) {
      if (px[i * 4 + 3] < 128) label[i] = -1;
      else label[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2] < o.threshold ? 1 : 0;
    }
  } else {
    centres = kmeans(px, o.colors);
    colours = centres.map(fromTone);
    for (let i = 0; i < w * h; i++) {
      if (px[i * 4 + 3] < 128) {
        label[i] = -1;
        continue;
      }
      const t = toTone(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]);
      let best = 0;
      let bd = Infinity;
      for (let c = 0; c < centres.length; c++) {
        const d = (t[0] - centres[c][0]) ** 2 + (t[1] - centres[c][1]) ** 2 + (t[2] - centres[c][2]) ** 2;
        if (d < bd) {
          bd = d;
          best = c;
        }
      }
      label[i] = best;
    }
  }

  // most common colour first; each layer covers its colour and every rarer one
  const counts = centres.map(() => 0);
  for (let i = 0; i < w * h; i++) if (label[i] >= 0) counts[label[i]]++;
  const order = centres.map((_, i) => i).filter((i) => counts[i] > 0).sort((a, b) => counts[b] - counts[a]);
  const rank = new Int16Array(centres.length).fill(-1);
  order.forEach((c, r) => (rank[c] = r));

  // outlines stay in tracing pixels (viewBox); the SVG's own size matches the original image (up to 1600 px)
  const fit = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
  const W = Math.round(img.naturalWidth * fit);
  const H = Math.round(img.naturalHeight * fit);
  const layers: string[] = [];
  let shapes = 0;
  const mask = new Uint8Array(w * h);
  order.forEach((c, r) => {
    for (let i = 0; i < w * h; i++) mask[i] = label[i] >= 0 && rank[label[i]] >= r ? 1 : 0;
    const loops = outlines(mask, w, h).filter((l) => Math.abs(area(l)) >= Math.max(1, o.specks));
    if (!loops.length) return;
    const d = loops.map((l) => pathOf(simplifyLoop(l, o.simplify), o.smooth)).join('');
    shapes += loops.length;
    layers.push(`<path fill="${toHex(colours[c])}" d="${d}"/>`);
  });

  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${w} ${h}">\n${layers.join('\n')}\n</svg>`,
    width: W,
    height: H,
    shapes,
    palette: order.map((c) => toHex(colours[c])),
  };
};
