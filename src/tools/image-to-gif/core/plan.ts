/*
 * The render plan: every picture the animation shows, in order, with its time.
 * Used by both the preview and every exporter, so what plays is exactly what is saved.
 *
 *   frames (in play order, from `sequence`)  →  + transition in-betweens  →  split where layers move
 *
 * A step shows frame `a`, or (when `b` is set) the transition from `a` to `b` at progress `t`.
 */
import { sequence, type Playback } from './timeline';
import type { Transition, TransitionId } from './transitions';

export interface PlanStep {
  a: number;
  b?: number;
  /** Transition progress 0–1 (already eased). */
  t?: number;
  kind?: TransitionId;
  time: number;
  duration: number;
}

/** Times where something starts or stops (cuts), and spans where something keeps moving. */
export interface Activity {
  cuts: number[];
  spans: [number, number][];
}

const smoothstep = (x: number) => x * x * (3 - 2 * x);

/**
 * Which transition plays when the animation goes from frame x to frame y.
 * A frame's transition leads into the next frame; the last frame's leads back to the first on loop.
 */
export const transitionFor = (x: number, y: number, n: number, wrap: boolean, trs: (Transition | undefined)[]) => {
  if (wrap) return trs[n - 1];
  if (Math.abs(x - y) === 1) return trs[Math.min(x, y)];
  return undefined;
};

export const plan = (o: {
  durations: number[];
  transitions: (Transition | undefined)[];
  playback: Playback;
  /** 0 = forever, 1 = once, n = n times. */
  loop: number;
  /** Frames per second used for transitions and moving layers. */
  smooth: number;
  activity?: (total: number) => Activity;
}): PlanStep[] => {
  const n = o.durations.length;
  const seq = sequence(o.durations, o.playback);
  if (!seq.length) return [];
  const k = 100 / Math.max(1, o.playback.speed);
  const interval = 1000 / Math.max(1, o.smooth);
  const canWrap = o.loop !== 1 && o.playback.direction !== 'pingpong' && n > 1;

  const base: Omit<PlanStep, 'time'>[] = [];
  seq.forEach((s, i) => {
    base.push({ a: s.index, duration: s.duration });
    const last = i === seq.length - 1;
    if (last && !canWrap) return;
    const next = last ? seq[0] : seq[i + 1];
    const tr = transitionFor(s.index, next.index, n, last, o.transitions);
    if (!tr || tr.ms <= 0) return;
    const ms = tr.ms * k;
    const count = Math.max(1, Math.round(ms / interval));
    for (let j = 0; j < count; j++) {
      const p = (j + 1) / (count + 1);
      base.push({ a: s.index, b: next.index, t: tr.ease === 'smooth' ? smoothstep(p) : p, kind: tr.kind, duration: ms / count });
    }
  });

  // times
  let time = 0;
  const timed: PlanStep[] = base.map((s) => {
    const st = { ...s, time };
    time += s.duration;
    return st;
  });
  const total = time;
  if (!o.activity) return timed;

  // split steps at cuts, and into `smooth` fps pieces where something moves
  const { cuts, spans } = o.activity(total);
  const out: PlanStep[] = [];
  for (const s of timed) {
    const end = s.time + s.duration;
    const marks = [s.time, ...cuts.filter((c) => c > s.time + 0.5 && c < end - 0.5).sort((x, y) => x - y), end];
    for (let m = 0; m < marks.length - 1; m++) {
      const t0 = marks[m];
      const t1 = marks[m + 1];
      const len = t1 - t0;
      const moving = spans.some(([a, b]) => a < t1 && b > t0);
      const parts = moving && len > interval * 1.2 ? Math.ceil(len / interval - 1e-6) : 1;
      for (let p = 0; p < parts; p++) out.push({ ...s, time: t0 + (len * p) / parts, duration: len / parts });
    }
  }
  return out;
};

export const planTotal = (steps: PlanStep[]) => (steps.length ? steps[steps.length - 1].time + steps[steps.length - 1].duration : 0);

/** Index of the step showing at `time`. */
export const stepAt = (steps: PlanStep[], time: number) => {
  let lo = 0;
  let hi = steps.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (steps[mid].time <= time + 1e-6) lo = mid;
    else hi = mid - 1;
  }
  return Math.max(0, lo);
};

/** When each frame first appears (−1 if it never does). */
export const firstTimes = (steps: PlanStep[], n: number) => {
  const out = new Array<number>(n).fill(-1);
  for (const s of steps) if (s.b === undefined && out[s.a] < 0) out[s.a] = s.time;
  return out;
};
