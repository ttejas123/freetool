/*
 * The tracer: prepared pixels in, vector layers out. Four engines share the same steps
 * (colour reduction → masks → outlines or centre lines → simplification or curve fitting).
 */
import type { Progress, Raster, TraceLayer, TraceResult, TraceSettings } from './types';
import { toHex, type RGB } from './color';
import { binarize, labelImage } from './quantize';
import { area, bezierPath, densify, fitClosed, fitOpen, outlines, polygonPath, rdp, simplifyLoop, type Pt } from './geometry';
import { closeMask, lineLength, skeletonLines, thin } from './morphology';

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** One closed loop → path data and its anchor count, curve-fitted or simplified. */
const loopPath = (loop: Pt[], s: TraceSettings, tolScale: number) => {
  if (s.smoothing > 0 && loop.length > 3) {
    const dense = densify(loop);
    if (dense.length >= 8) {
      const segs = fitClosed(dense, { cornerThreshold: s.cornerThreshold, smoothing: s.smoothing, fitTolerance: s.fitTolerance * tolScale });
      if (segs.length) return { d: bezierPath(segs, s.precision, true), nodes: segs.length };
    }
  }
  const pts = simplifyLoop(loop, s.nodeReduction * tolScale);
  return { d: polygonPath(pts, s.precision), nodes: pts.length };
};

/** Same, but simplified further until it has at most maxNodes anchors. */
const cappedLoop = (loop: Pt[], s: TraceSettings) => {
  let scale = 1;
  let r = loopPath(loop, s, scale);
  let capped = false;
  // with no simplification set, start from half a pixel so the scaling has something to grow
  const base = { ...s, nodeReduction: Math.max(0.5, s.nodeReduction), fitTolerance: Math.max(0.5, s.fitTolerance) };
  while (s.maxNodes > 0 && r.nodes > s.maxNodes && scale < 40) {
    scale *= 1.6;
    r = loopPath(loop, base, scale);
    capped = true;
  }
  return { ...r, capped };
};

const openPath = (line: Pt[], s: TraceSettings) => {
  if (line.length === 1) {
    const [x, y] = line[0];
    const f = (v: number) => Math.round(v * 10 ** s.precision) / 10 ** s.precision;
    return { d: `M${f(x)} ${f(y)}h0`, nodes: 1 };
  }
  if (s.smoothing > 0 && line.length > 3) {
    const segs = fitOpen(line, { cornerThreshold: s.cornerThreshold, smoothing: s.smoothing, fitTolerance: s.fitTolerance });
    if (segs.length) return { d: bezierPath(segs, s.precision, false), nodes: segs.length + 1 };
  }
  const pts = rdp(line, Math.max(0.3, s.nodeReduction));
  return { d: polygonPath(pts, s.precision, false), nodes: pts.length };
};

/** Mean colour of the pixels where mask is 1. */
const meanColor = (r: Raster, mask: Uint8Array): RGB => {
  let R = 0;
  let G = 0;
  let B = 0;
  let n = 0;
  for (let p = 0; p < mask.length; p++) {
    if (!mask[p]) continue;
    R += r.data[p * 4];
    G += r.data[p * 4 + 1];
    B += r.data[p * 4 + 2];
    n++;
  }
  return n ? [R / n, G / n, B / n] : [0, 0, 0];
};

/** The colour index found most often along the border (the likely background). */
const borderLabel = (labels: Int16Array, w: number, h: number) => {
  const tally = new Map<number, number>();
  const see = (p: number) => labels[p] >= 0 && tally.set(labels[p], (tally.get(labels[p]) ?? 0) + 1);
  for (let x = 0; x < w; x++) {
    see(x);
    see((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    see(y * w);
    see(y * w + w - 1);
  }
  let best = -1;
  let bn = 0;
  for (const [k, n] of tally) if (n > bn) [best, bn] = [k, n];
  return best;
};

const inkMask = (r: Raster, s: TraceSettings) => {
  const labels = binarize(r, s);
  const mask = new Uint8Array(labels.length);
  for (let p = 0; p < labels.length; p++) mask[p] = labels[p] === 1 ? 1 : 0;
  return s.gapClose > 0 ? closeMask(mask, r.width, r.height, Math.min(8, s.gapClose)) : mask;
};

/* ---------- engines ---------- */

const traceRegions = (r: Raster, s: TraceSettings, progress: Progress, exact: boolean) => {
  const { width: w, height: h } = r;
  const total = w * h;
  const lm = labelImage(r, s, exact);
  const { labels, colors } = lm;
  // fill gaps in black & white artwork (silhouettes, scans)
  if (s.colorMode === 'bw' && s.gapClose > 0 && !exact) {
    const ink = new Uint8Array(total);
    for (let p = 0; p < total; p++) ink[p] = labels[p] === 1 ? 1 : 0;
    const closed = closeMask(ink, w, h, Math.min(8, s.gapClose));
    for (let p = 0; p < total; p++) if (closed[p]) labels[p] = 1;
  }
  const counts = colors.map(() => 0);
  for (let p = 0; p < total; p++) if (labels[p] >= 0) counts[labels[p]]++;
  const order = colors.map((_, i) => i).filter((i) => counts[i] > 0).sort((a, b) => counts[b] - counts[a]);
  const bg = s.dropBackground ? borderLabel(labels, w, h) : -1;
  if (bg >= 0 && order.includes(bg)) {
    // the background goes to the bottom, so leaving it out uncovers nothing else
    order.splice(order.indexOf(bg), 1);
    order.unshift(bg);
  }
  const rank = new Int16Array(colors.length).fill(-1);
  order.forEach((c, i) => (rank[c] = i));
  const stacked = s.layering === 'stacked' && !exact;
  const mask = new Uint8Array(total);
  const layers: TraceLayer[] = [];
  let capped = false;
  order.forEach((c, i) => {
    progress('Tracing colours', i / order.length);
    if (c === bg) return;
    for (let p = 0; p < total; p++) mask[p] = labels[p] < 0 ? 0 : stacked ? (rank[labels[p]] >= i ? 1 : 0) : labels[p] === c ? 1 : 0;
    const minArea = exact ? 1 : Math.max(1, s.minArea);
    const loops = outlines(mask, w, h).filter((l) => {
      const a = area(l);
      if (!s.holes && a < 0) return false;
      return Math.abs(a) >= minArea;
    });
    if (!loops.length) return;
    let d = '';
    let nodes = 0;
    let paths = 0;
    for (const l of loops) {
      const p = exact ? { d: polygonPath(l, 0), nodes: l.length, capped: false } : cappedLoop(l, s);
      d += p.d;
      nodes += p.nodes;
      if (area(l) > 0) paths++;
      capped ||= p.capped;
    }
    layers.push({ id: `c${c}`, color: toHex(colors[c]), kind: 'fill', strokeWidth: 0, d, paths: Math.max(1, paths), nodes, coverage: counts[c] / total });
  });
  return { layers, capped };
};

const traceOutline = (r: Raster, s: TraceSettings, progress: Progress) => {
  const { width: w, height: h } = r;
  progress('Finding edges', 0.2);
  const mask = inkMask(r, s);
  const loops = outlines(mask, w, h).filter((l) => {
    const a = area(l);
    return (s.holes || a > 0) && Math.abs(a) >= Math.max(1, s.minArea);
  });
  progress('Fitting curves', 0.5);
  let d = '';
  let nodes = 0;
  let capped = false;
  for (const l of loops) {
    const p = cappedLoop(l, s);
    d += p.d;
    nodes += p.nodes;
    capped ||= p.capped;
  }
  const ink = mask.reduce((a, v) => a + v, 0);
  const layers: TraceLayer[] = loops.length
    ? [{ id: 'outline', color: toHex(meanColor(r, mask)), kind: 'stroke', strokeWidth: s.strokeWidth || 1, d, paths: loops.length, nodes, coverage: ink / (w * h) }]
    : [];
  return { layers, capped };
};

const traceCenterline = (r: Raster, s: TraceSettings, progress: Progress) => {
  const { width: w, height: h } = r;
  progress('Finding lines', 0.15);
  const mask = inkMask(r, s);
  progress('Thinning', 0.35);
  const skel = thin(mask, w, h);
  progress('Following lines', 0.6);
  const minLen = Math.max(2, Math.sqrt(Math.max(1, s.minArea)) * 1.5);
  const lines = skeletonLines(skel, w, h)
    .filter((l) => l.length === 1 ? s.minArea <= 4 : lineLength(l) >= minLen)
    .map((l) => l.map(([x, y]) => [x + 0.5, y + 0.5] as Pt));
  let ink = 0;
  let bones = 0;
  for (let p = 0; p < mask.length; p++) {
    ink += mask[p];
    bones += skel[p];
  }
  // automatic width: ink area divided by line length
  const width = s.strokeWidth || Math.max(1, Math.round((ink / Math.max(1, bones)) * 10) / 10);
  let d = '';
  let nodes = 0;
  for (const l of lines) {
    const p = openPath(l, s);
    d += p.d;
    nodes += p.nodes;
  }
  const layers: TraceLayer[] = lines.length
    ? [{ id: 'lines', color: toHex(meanColor(r, mask)), kind: 'stroke', strokeWidth: width, d, paths: lines.length, nodes, coverage: ink / (w * h) }]
    : [];
  return { layers, capped: false };
};

export const traceRaster = (r: Raster, s: TraceSettings, progress: Progress = () => {}): TraceResult => {
  const t0 = now();
  const run =
    s.engine === 'outline'
      ? traceOutline(r, s, progress)
      : s.engine === 'centerline'
        ? traceCenterline(r, s, progress)
        : traceRegions(r, s, progress, s.engine === 'pixel');
  progress('Done', 1);
  return { viewW: r.width, viewH: r.height, layers: run.layers, capped: run.capped, ms: Math.round(now() - t0) };
};
