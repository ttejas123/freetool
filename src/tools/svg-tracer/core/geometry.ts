/*
 * Geometry for the tracer:
 *   outlines()   – closed outlines of a binary mask along pixel edges (shapes clockwise, holes counter-clockwise)
 *   polygon mode – Ramer–Douglas–Peucker simplification of those outlines
 *   curve mode   – corner detection, smoothing between corners, then least-squares cubic Bézier fitting
 *                  (Schneider, "An Algorithm for Automatically Fitting Digitized Curves", Graphics Gems 1990)
 */

export type Pt = [number, number];

/* ---------- outlines ---------- */

/** Closed outlines along pixel edges; each loop lists only its turning points. */
export const outlines = (mask: Uint8Array, w: number, h: number): Pt[][] => {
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
      const first = dir;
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
      // the start vertex is a turn only if the last edge arrives in another direction
      if (loop.length > 1 && prev === first) loop.shift();
      if (loop.length > 2) loops.push(loop);
    }
  }
  return loops;
};

/** Signed area: positive for shapes (clockwise on screen), negative for holes. */
export const area = (pts: Pt[]) => {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
};

/* ---------- polygon simplification ---------- */

export const rdp = (pts: Pt[], tol: number): Pt[] => {
  if (pts.length < 3 || tol <= 0) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop() as [number, number];
    const [ax, ay] = pts[a];
    const [bx, by] = pts[b];
    const len = Math.hypot(bx - ax, by - ay);
    let far = -1;
    let fd = tol;
    for (let i = a + 1; i < b; i++) {
      const d = len ? Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / len : Math.hypot(pts[i][0] - ax, pts[i][1] - ay);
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
export const simplifyLoop = (loop: Pt[], tol: number) => {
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
  const out = [...a.slice(0, -1), ...b.slice(0, -1)];
  return out.length >= 3 ? out : loop;
};

/* ---------- curve fitting ---------- */

/** One point per pixel edge along a closed loop of turning points. */
export const densify = (loop: Pt[]): Pt[] => {
  const out: Pt[] = [];
  for (let i = 0; i < loop.length; i++) {
    const [ax, ay] = loop[i];
    const [bx, by] = loop[(i + 1) % loop.length];
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay)));
    for (let k = 0; k < n; k++) out.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
  }
  return out;
};

/** Indices of corners: points where the outline turns sharper than `threshold` degrees (180 = straight). */
export const findCorners = (pts: Pt[], threshold: number, closed: boolean): number[] => {
  const n = pts.length;
  const k = Math.max(2, Math.min(5, Math.floor(n / 8)));
  if (n < 4 * k) return [];
  const angle = new Float32Array(n).fill(180);
  for (let i = 0; i < n; i++) {
    if (!closed && (i < k || i >= n - k)) continue;
    const a = pts[(i - k + n) % n];
    const b = pts[(i + k) % n];
    const p = pts[i];
    const ux = a[0] - p[0];
    const uy = a[1] - p[1];
    const vx = b[0] - p[0];
    const vy = b[1] - p[1];
    const cos = (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1);
    angle[i] = (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
  }
  const corners: number[] = [];
  for (let i = 0; i < n; i++) {
    if (angle[i] >= threshold) continue;
    let isMin = true;
    for (let j = -k; j <= k && isMin; j++) {
      if (!j) continue;
      const q = closed ? (i + j + n) % n : i + j;
      if (q < 0 || q >= n) continue;
      if (angle[q] < angle[i] || (angle[q] === angle[i] && j < 0)) isMin = false;
    }
    if (isMin) corners.push(i);
  }
  return corners;
};

/** Laplacian smoothing that keeps the given indices (corners, line ends) fixed. */
export const smoothPoints = (pts: Pt[], iterations: number, fixed: Set<number>, closed: boolean): Pt[] => {
  let cur = pts;
  const n = pts.length;
  for (let it = 0; it < iterations; it++) {
    const next: Pt[] = cur.map((p) => [p[0], p[1]]);
    for (let i = 0; i < n; i++) {
      if (fixed.has(i)) continue;
      if (!closed && (i === 0 || i === n - 1)) continue;
      const a = cur[(i - 1 + n) % n];
      const b = cur[(i + 1) % n];
      next[i] = [(a[0] + 2 * cur[i][0] + b[0]) / 4, (a[1] + 2 * cur[i][1] + b[1]) / 4];
    }
    cur = next;
  }
  return cur;
};

type Bez = [Pt, Pt, Pt, Pt];
const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const addp = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]];
const scale = (a: Pt, s: number): Pt => [a[0] * s, a[1] * s];
const dot = (a: Pt, b: Pt) => a[0] * b[0] + a[1] * b[1];
const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const norm = (a: Pt): Pt => {
  const l = Math.hypot(a[0], a[1]);
  return l ? [a[0] / l, a[1] / l] : [0, 0];
};

const bezierAt = (b: Bez, t: number): Pt => {
  const mt = 1 - t;
  const a = mt * mt * mt;
  const c1 = 3 * mt * mt * t;
  const c2 = 3 * mt * t * t;
  const d = t * t * t;
  return [a * b[0][0] + c1 * b[1][0] + c2 * b[2][0] + d * b[3][0], a * b[0][1] + c1 * b[1][1] + c2 * b[2][1] + d * b[3][1]];
};

const chordParams = (pts: Pt[], first: number, last: number) => {
  const u = [0];
  for (let i = first + 1; i <= last; i++) u.push(u[u.length - 1] + dist(pts[i], pts[i - 1]));
  const total = u[u.length - 1] || 1;
  return u.map((v) => v / total);
};

const generateBezier = (pts: Pt[], first: number, last: number, u: number[], t1: Pt, t2: Pt): Bez => {
  const p0 = pts[first];
  const p3 = pts[last];
  const C = [
    [0, 0],
    [0, 0],
  ];
  const X = [0, 0];
  for (let i = 0; i < u.length; i++) {
    const t = u[i];
    const mt = 1 - t;
    const b0 = mt * mt * mt;
    const b1 = 3 * mt * mt * t;
    const b2 = 3 * mt * t * t;
    const b3 = t * t * t;
    const a0 = scale(t1, b1);
    const a1 = scale(t2, b2);
    C[0][0] += dot(a0, a0);
    C[0][1] += dot(a0, a1);
    C[1][1] += dot(a1, a1);
    const tmp = sub(pts[first + i], addp(scale(p0, b0 + b1), scale(p3, b2 + b3)));
    X[0] += dot(a0, tmp);
    X[1] += dot(a1, tmp);
  }
  C[1][0] = C[0][1];
  const det = C[0][0] * C[1][1] - C[1][0] * C[0][1];
  let al = det ? (X[0] * C[1][1] - X[1] * C[0][1]) / det : 0;
  let ar = det ? (C[0][0] * X[1] - C[1][0] * X[0]) / det : 0;
  const seg = dist(p0, p3);
  if (al < 1e-6 * seg || ar < 1e-6 * seg || al > seg * 2 || ar > seg * 2) al = ar = seg / 3;
  return [p0, addp(p0, scale(t1, al)), addp(p3, scale(t2, ar)), p3];
};

const maxError = (pts: Pt[], first: number, last: number, b: Bez, u: number[]) => {
  let max = 0;
  let split = Math.floor((first + last) / 2);
  for (let i = first + 1; i < last; i++) {
    const d = dist(bezierAt(b, u[i - first]), pts[i]) ** 2;
    if (d >= max) {
      max = d;
      split = i;
    }
  }
  return { max, split };
};

const reparameterize = (pts: Pt[], first: number, b: Bez, u: number[]) =>
  u.map((t, i) => {
    // one Newton–Raphson step towards the closest point on the curve
    const p = pts[first + i];
    const q = bezierAt(b, t);
    const d1: Bez = [scale(sub(b[1], b[0]), 3), scale(sub(b[2], b[1]), 3), scale(sub(b[3], b[2]), 3), [0, 0]];
    const mt = 1 - t;
    const q1: Pt = addp(addp(scale(d1[0], mt * mt), scale(d1[1], 2 * mt * t)), scale(d1[2], t * t));
    const q2: Pt = addp(scale(sub(d1[1], d1[0]), 2 * mt), scale(sub(d1[2], d1[1]), 2 * t));
    const num = dot(sub(q, p), q1);
    const den = dot(q1, q1) + dot(sub(q, p), q2);
    const nt = den ? t - num / den : t;
    return Math.max(0, Math.min(1, nt));
  });

/** Fit cubic Béziers to pts[first..last] with tangents t1 (out of first) and t2 (into last, pointing back). */
const fitCubic = (pts: Pt[], first: number, last: number, t1: Pt, t2: Pt, err: number, out: Bez[], depth = 0) => {
  if (last - first === 1 || depth > 24) {
    const d = dist(pts[first], pts[last]) / 3;
    out.push([pts[first], addp(pts[first], scale(t1, d)), addp(pts[last], scale(t2, d)), pts[last]]);
    return;
  }
  let u = chordParams(pts, first, last);
  let b = generateBezier(pts, first, last, u, t1, t2);
  let { max, split } = maxError(pts, first, last, b, u);
  const e2 = err * err;
  if (max < e2) {
    out.push(b);
    return;
  }
  if (max < e2 * 4) {
    for (let i = 0; i < 4; i++) {
      u = reparameterize(pts, first, b, u);
      b = generateBezier(pts, first, last, u, t1, t2);
      ({ max, split } = maxError(pts, first, last, b, u));
      if (max < e2) {
        out.push(b);
        return;
      }
    }
  }
  split = Math.min(last - 1, Math.max(first + 1, split));
  const tc = norm(sub(pts[split - 1], pts[split + 1]));
  fitCubic(pts, first, split, t1, tc, err, out, depth + 1);
  fitCubic(pts, split, last, scale(tc, -1), t2, err, out, depth + 1);
};

const tangentOut = (pts: Pt[], i: number, closed: boolean) => {
  const n = pts.length;
  const j = closed ? (i + 2) % n : Math.min(n - 1, i + 2);
  return norm(sub(pts[j], pts[i]));
};
const tangentIn = (pts: Pt[], i: number, closed: boolean) => {
  const n = pts.length;
  const j = closed ? (i - 2 + n) % n : Math.max(0, i - 2);
  return norm(sub(pts[j], pts[i]));
};

/** Fit a run of points, given as indices into a (possibly closed) list, between two break points. */
const fitRun = (run: Pt[], err: number, t1: Pt, t2: Pt, out: Bez[]) => {
  if (run.length < 2) return;
  if (run.length === 2) {
    const d = dist(run[0], run[1]) / 3;
    out.push([run[0], addp(run[0], scale(t1, d)), addp(run[1], scale(t2, d)), run[1]]);
    return;
  }
  fitCubic(run, 0, run.length - 1, t1, t2, err, out);
};

export interface CurveOptions {
  cornerThreshold: number;
  smoothing: number;
  fitTolerance: number;
}

/** Closed loop of dense points → Bézier segments (corners kept sharp, smooth joints elsewhere). */
export const fitClosed = (dense: Pt[], o: CurveOptions): Bez[] => {
  const n = dense.length;
  const corners = findCorners(dense, o.cornerThreshold, true);
  const pts = smoothPoints(dense, o.smoothing * 2, new Set(corners), true);
  const out: Bez[] = [];
  // break points: the corners, or (with none) two opposite points with a shared smooth tangent
  const breaks = corners.length ? corners : [0, Math.floor(n / 2)];
  const sharp = new Set(corners);
  const centre = (i: number) => norm(sub(pts[(i + 1) % n], pts[(i - 1 + n) % n]));
  for (let b = 0; b < breaks.length; b++) {
    const s = breaks[b];
    const e = breaks[(b + 1) % breaks.length];
    const run: Pt[] = [];
    for (let i = s; ; i = (i + 1) % n) {
      run.push(pts[i]);
      if (i === e && run.length > 1) break;
      if (run.length > n + 1) break;
    }
    const t1 = sharp.has(s) ? tangentOut(run, 0, false) : centre(s);
    const t2 = sharp.has(e) ? tangentIn(run, run.length - 1, false) : scale(centre(e), -1);
    fitRun(run, o.fitTolerance, t1, t2, out);
  }
  return out;
};

/** Open polyline → Bézier segments. */
export const fitOpen = (raw: Pt[], o: CurveOptions): Bez[] => {
  if (raw.length < 2) return [];
  const corners = findCorners(raw, o.cornerThreshold, false);
  const fixed = new Set([0, raw.length - 1, ...corners]);
  const pts = smoothPoints(raw, o.smoothing * 2, fixed, false);
  const breaks = [0, ...corners.filter((c) => c > 0 && c < pts.length - 1), pts.length - 1];
  const out: Bez[] = [];
  for (let b = 0; b < breaks.length - 1; b++) {
    const run = pts.slice(breaks[b], breaks[b + 1] + 1);
    fitRun(run, o.fitTolerance, tangentOut(run, 0, false), tangentIn(run, run.length - 1, false), out);
  }
  return out;
};

/* ---------- path data ---------- */

export const fmt = (precision: number) => {
  const k = 10 ** precision;
  return (v: number) => {
    const r = Math.round(v * k) / k;
    return Object.is(r, -0) ? '0' : String(r);
  };
};

export const polygonPath = (pts: Pt[], precision: number, closed = true) => {
  const f = fmt(precision);
  return 'M' + pts.map(([x, y]) => `${f(x)} ${f(y)}`).join('L') + (closed ? 'Z' : '');
};

export const bezierPath = (segs: Bez[], precision: number, closed: boolean) => {
  if (!segs.length) return '';
  const f = fmt(precision);
  let d = `M${f(segs[0][0][0])} ${f(segs[0][0][1])}`;
  for (const s of segs) d += `C${f(s[1][0])} ${f(s[1][1])} ${f(s[2][0])} ${f(s[2][1])} ${f(s[3][0])} ${f(s[3][1])}`;
  return d + (closed ? 'Z' : '');
};
