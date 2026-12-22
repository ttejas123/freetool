/*
 * Timing and frame-list helpers shared by playback and export, so what plays is what is saved.
 */
import type { Rgba } from './types';

export type Direction = 'forward' | 'reverse' | 'pingpong';
export type Easing = 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out';

export interface Playback {
  /** Percent: 200 = twice as fast. */
  speed: number;
  direction: Direction;
  easing: Easing;
}
export const DEFAULT_PLAYBACK: Playback = { speed: 100, direction: 'forward', easing: 'linear' };

export interface Step {
  /** Index into the frame list. */
  index: number;
  duration: number;
}

const EASE: Record<Easing, (t: number) => number> = {
  linear: (t) => t,
  'ease-in': (t) => t * t * t,
  'ease-out': (t) => 1 - (1 - t) ** 3,
  'ease-in-out': (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
};

/**
 * Easing redistributes time across the frames (same total): with ease-in the first frames are held
 * longer so the motion appears to speed up.
 */
export const easeDurations = (durations: number[], easing: Easing): number[] => {
  if (easing === 'linear' || durations.length < 2) return durations.slice();
  const total = durations.reduce((a, b) => a + b, 0);
  const f = EASE[easing];
  // frame k should appear when progress reaches its original share; find the time for that progress
  const timeFor = (progress: number) => {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (f(mid) < progress) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  };
  const out: number[] = [];
  let acc = 0;
  let prevT = 0;
  for (const d of durations) {
    acc += d;
    const t = timeFor(acc / total) * total;
    out.push(Math.max(1, t - prevT));
    prevT = t;
  }
  return out;
};

/** The order and timing frames actually play in (used by the player and every exporter). */
export const sequence = (durations: number[], pb: Playback): Step[] => {
  const n = durations.length;
  if (!n) return [];
  let order = [...Array(n).keys()];
  if (pb.direction === 'reverse') order.reverse();
  if (pb.direction === 'pingpong' && n > 2) order = [...order, ...order.slice(1, -1).reverse()];
  const k = 100 / Math.max(1, pb.speed);
  const eased = easeDurations(
    order.map((i) => durations[i] * k),
    pb.easing,
  );
  return order.map((index, i) => ({ index, duration: eased[i] }));
};

export const totalMs = (steps: { duration: number }[]) => steps.reduce((a, s) => a + s.duration, 0);

/** Keeps every `n`-th frame; the skipped frames' time goes to the kept one before them. */
export const skipFrames = <T extends { duration: number }>(frames: T[], n: number): T[] => {
  if (n <= 1) return frames.slice();
  const out: T[] = [];
  frames.forEach((f, i) => {
    if (i % n === 0) out.push({ ...f });
    else out[out.length - 1].duration += f.duration;
  });
  return out;
};

/** Mean absolute difference per channel (0–255) between two same-size images. */
export const frameDifference = (a: Rgba, b: Rgba, step = 1) => {
  if (a.width !== b.width || a.height !== b.height) return 255;
  let s = 0;
  let n = 0;
  for (let i = 0; i < a.data.length; i += 4 * step) {
    s += Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]) + Math.abs(a.data[i + 3] - b.data[i + 3]);
    n += 4;
  }
  return s / Math.max(1, n);
};

/** Number of pixels where any channel differs by more than `threshold`. */
export const changedPixels = (a: Rgba, b: Rgba, threshold: number) => {
  if (a.width !== b.width || a.height !== b.height) return a.width * a.height;
  let n = 0;
  const d1 = a.data;
  const d2 = b.data;
  for (let i = 0; i < d1.length; i += 4)
    if (Math.abs(d1[i] - d2[i]) > threshold || Math.abs(d1[i + 1] - d2[i + 1]) > threshold || Math.abs(d1[i + 2] - d2[i + 2]) > threshold || Math.abs(d1[i + 3] - d2[i + 3]) > threshold) n++;
  return n;
};

/**
 * Folds frames that look the same as the one before into it, adding their time.
 * "The same" = almost no pixel changed by more than `threshold` per channel: small sharp changes
 * (a typed letter) are kept, while faint noise from re-encoding is ignored.
 */
export const foldDuplicates = <T extends Rgba & { duration: number }>(frames: T[], threshold = 24): { frames: T[]; removed: number } => {
  const out: T[] = [];
  for (const f of frames) {
    const last = out[out.length - 1];
    const allowed = Math.max(2, Math.floor(f.width * f.height * 0.0002));
    if (last && changedPixels(last, f, threshold) <= allowed) last.duration += f.duration;
    else out.push({ ...f });
  }
  return { frames: out, removed: frames.length - out.length };
};

/* ---------- sprite sheets ---------- */

export interface Grid {
  cols: number;
  rows: number;
  /** Frame size in pixels (0 = work out from the sheet size). */
  frameW: number;
  frameH: number;
  margin: number;
  spacing: number;
  /** How many frames to take (0 = all). */
  count: number;
}

/** Frame rectangles for a grid, left to right, top to bottom. */
export const gridRects = (sheetW: number, sheetH: number, g: Grid) => {
  const fw = g.frameW || Math.floor((sheetW - 2 * g.margin - (g.cols - 1) * g.spacing) / Math.max(1, g.cols));
  const fh = g.frameH || Math.floor((sheetH - 2 * g.margin - (g.rows - 1) * g.spacing) / Math.max(1, g.rows));
  const rects: { x: number; y: number; w: number; h: number }[] = [];
  if (fw < 1 || fh < 1) return rects;
  for (let r = 0; r < g.rows; r++)
    for (let c = 0; c < g.cols; c++) {
      const x = g.margin + c * (fw + g.spacing);
      const y = g.margin + r * (fh + g.spacing);
      if (x + fw > sheetW || y + fh > sheetH) continue;
      rects.push({ x, y, w: fw, h: fh });
    }
  return g.count > 0 ? rects.slice(0, g.count) : rects;
};

export const crop = (img: Rgba, r: { x: number; y: number; w: number; h: number }): Rgba => {
  const data = new Uint8ClampedArray(r.w * r.h * 4);
  for (let y = 0; y < r.h; y++) data.set(img.data.subarray(((r.y + y) * img.width + r.x) * 4, ((r.y + y) * img.width + r.x + r.w) * 4), y * r.w * 4);
  return { width: r.w, height: r.h, data };
};

/**
 * Guesses the grid of a sprite sheet from empty gutters: runs of columns and rows that are fully
 * transparent or the same colour as the top-left pixel. Returns null when no clear grid is found.
 */
export const detectGrid = (img: Rgba): Pick<Grid, 'cols' | 'rows' | 'margin' | 'spacing'> | null => {
  const { width: W, height: H, data: d } = img;
  const bg = [d[0], d[1], d[2], d[3]];
  const empty = (i: number) => (d[i + 3] < 16 && bg[3] < 16) || (Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]) + Math.abs(d[i + 3] - bg[3]) < 12);
  const colEmpty = (x: number) => {
    for (let y = 0; y < H; y++) if (!empty((y * W + x) * 4)) return false;
    return true;
  };
  const rowEmpty = (y: number) => {
    for (let x = 0; x < W; x++) if (!empty((y * W + x) * 4)) return false;
    return true;
  };
  /** Content runs along one axis. */
  const runs = (n: number, isEmpty: (i: number) => boolean) => {
    const out: [number, number][] = [];
    let start = -1;
    for (let i = 0; i <= n; i++) {
      const e = i === n || isEmpty(i);
      if (!e && start < 0) start = i;
      if (e && start >= 0) {
        out.push([start, i]);
        start = -1;
      }
    }
    return out;
  };
  const cx = runs(W, colEmpty);
  const ry = runs(H, rowEmpty);
  if (cx.length < 1 || ry.length < 1 || cx.length * ry.length < 2) return null;
  // regular sheets: one content run per column and per row; frames are equal slices of the sheet
  const cols = cx.length;
  const rows = ry.length;
  return { cols, rows, margin: 0, spacing: 0 };
};
