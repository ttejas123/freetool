/*
 * Layers drawn over the frames: text, shapes, emoji and pictures (logos, stickers, watermarks).
 * Pure maths only (what a layer looks like at a given time); drawing is in media/compose.ts.
 *
 * Positions are fractions of the canvas (x, y = centre); sizes are canvas pixels at scale 1.
 * Times are in milliseconds of the played animation (one loop), so they match the preview.
 */
import type { Activity } from './plan';

export type EnterKind = 'none' | 'fade' | 'slide-up' | 'slide-down' | 'slide-left' | 'slide-right' | 'pop' | 'zoom' | 'spin' | 'drop' | 'blur' | 'wipe';
export type LoopKind = 'none' | 'pulse' | 'float' | 'shake' | 'spin' | 'blink' | 'swing' | 'wave' | 'rainbow' | 'jitter';
export type RevealKind = 'none' | 'typewriter' | 'letters' | 'pop' | 'words' | 'lines' | 'scramble';
export type ShapeKind = 'rect' | 'ellipse' | 'triangle' | 'star' | 'heart' | 'arrow' | 'line' | 'ring';

export const ENTER: { value: EnterKind; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'fade', label: 'Fade' },
  { value: 'slide-up', label: 'Slide up' },
  { value: 'slide-down', label: 'Slide down' },
  { value: 'slide-left', label: 'Slide left' },
  { value: 'slide-right', label: 'Slide right' },
  { value: 'pop', label: 'Pop' },
  { value: 'zoom', label: 'Zoom' },
  { value: 'spin', label: 'Spin' },
  { value: 'drop', label: 'Drop and bounce' },
  { value: 'blur', label: 'Blur' },
  { value: 'wipe', label: 'Wipe' },
];
export const LOOPS: { value: LoopKind; label: string; text?: boolean }[] = [
  { value: 'none', label: 'None' },
  { value: 'pulse', label: 'Pulse' },
  { value: 'float', label: 'Float' },
  { value: 'shake', label: 'Shake' },
  { value: 'spin', label: 'Spin' },
  { value: 'blink', label: 'Blink' },
  { value: 'swing', label: 'Swing' },
  { value: 'wave', label: 'Wave (letters)', text: true },
  { value: 'rainbow', label: 'Rainbow (letters)', text: true },
  { value: 'jitter', label: 'Jitter (letters)', text: true },
];
export const REVEALS: { value: RevealKind; label: string }[] = [
  { value: 'none', label: 'All at once' },
  { value: 'typewriter', label: 'Typewriter' },
  { value: 'letters', label: 'Letters fade in' },
  { value: 'pop', label: 'Letters pop' },
  { value: 'words', label: 'Word by word' },
  { value: 'lines', label: 'Line by line' },
  { value: 'scramble', label: 'Scramble' },
];

export interface Key {
  t: number;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
}
export type TransformKey = Exclude<keyof Key, 't'>;
export const TRANSFORM: TransformKey[] = ['x', 'y', 'scale', 'rotation', 'opacity'];

interface LayerBase extends Omit<Key, 't'> {
  id: string;
  hidden?: boolean;
  start: number;
  /** null = until the end. */
  end: number | null;
  enter: { kind: EnterKind; ms: number };
  exit: { kind: EnterKind; ms: number };
  loop: { kind: LoopKind; speed: number };
  /** Keyframes, sorted by time. With any keyframes, they decide the position, size, turn and opacity. */
  keys: Key[];
}
export interface TextLayer extends LayerBase {
  kind: 'text';
  text: string;
  font: string;
  size: number;
  weight: 400 | 700 | 900;
  color: string;
  align: 'left' | 'center' | 'right';
  stroke: string;
  strokeWidth: number;
  /** Box behind the text, or 'none'. */
  box: string;
  shadow: boolean;
  letter: number;
  line: number;
  reveal: { kind: RevealKind; ms: number };
}
export interface ShapeLayer extends LayerBase {
  kind: 'shape';
  shape: ShapeKind;
  w: number;
  h: number;
  fill: string;
  stroke: string;
  strokeWidth: number;
  radius: number;
}
export interface EmojiLayer extends LayerBase {
  kind: 'emoji';
  char: string;
  size: number;
}
export interface ImageLayer extends LayerBase {
  kind: 'image';
  asset: string;
  w: number;
  h: number;
}
export type Layer = TextLayer | ShapeLayer | EmojiLayer | ImageLayer;

let n = 0;
export const layerId = () => `l${Date.now().toString(36)}${(n++).toString(36)}`;

const common = (): Omit<LayerBase, 'id'> => ({ x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1, start: 0, end: null, enter: { kind: 'none', ms: 500 }, exit: { kind: 'none', ms: 400 }, loop: { kind: 'none', speed: 1 }, keys: [] });

export const newText = (W: number, H: number, text = 'Your text'): TextLayer => ({
  ...common(),
  id: layerId(),
  kind: 'text',
  text,
  font: 'Poppins',
  size: Math.max(12, Math.round(Math.min(W, H) * 0.12)),
  weight: 700,
  color: '#ffffff',
  align: 'center',
  stroke: '#111111',
  strokeWidth: 0,
  box: 'none',
  shadow: true,
  letter: 0,
  line: 1.15,
  reveal: { kind: 'none', ms: 1000 },
});
export const newShape = (W: number, H: number, shape: ShapeKind = 'rect'): ShapeLayer => {
  const s = Math.round(Math.min(W, H) * 0.3);
  return { ...common(), id: layerId(), kind: 'shape', shape, w: shape === 'line' || shape === 'arrow' ? s * 1.4 : s, h: shape === 'line' ? 8 : s, fill: '#5b2be0', stroke: '#111111', strokeWidth: 0, radius: 12 };
};
export const newEmoji = (W: number, H: number, char = '🎉'): EmojiLayer => ({ ...common(), id: layerId(), kind: 'emoji', char, size: Math.round(Math.min(W, H) * 0.25) });
export const newImage = (asset: string, iw: number, ih: number, W: number, H: number): ImageLayer => {
  const k = Math.min(1, (Math.min(W, H) * 0.4) / Math.max(iw, ih));
  return { ...common(), id: layerId(), kind: 'image', asset, w: Math.round(iw * k), h: Math.round(ih * k) };
};

export const layerLabel = (l: Layer) => (l.kind === 'text' ? l.text.split('\n')[0].trim() || 'Text' : l.kind === 'shape' ? { rect: 'Rectangle', ellipse: 'Circle', triangle: 'Triangle', star: 'Star', heart: 'Heart', arrow: 'Arrow', line: 'Line', ring: 'Ring' }[l.shape] : l.kind === 'emoji' ? `${l.char} Emoji` : 'Picture');

/* ---------- time ---------- */

export const span = (l: Layer, total: number) => {
  const s = Math.max(0, Math.min(l.start, total));
  const e = l.end === null ? total : Math.max(s, Math.min(l.end, total));
  return { s, e };
};

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const easeOut = (x: number) => 1 - (1 - x) ** 3;
const smooth = (x: number) => x * x * (3 - 2 * x);
const backOut = (x: number) => {
  const c = 1.70158;
  return 1 + (c + 1) * (x - 1) ** 3 + c * (x - 1) ** 2;
};
const bounceOut = (x: number) => {
  const a = 7.5625;
  const d = 2.75;
  if (x < 1 / d) return a * x * x;
  if (x < 2 / d) return a * (x -= 1.5 / d) * x + 0.75;
  if (x < 2.5 / d) return a * (x -= 2.25 / d) * x + 0.9375;
  return a * (x -= 2.625 / d) * x + 0.984375;
};

/** Position, size, turn and opacity from keyframes (smoothly between them), or the layer's own values. */
export const transformAt = (l: Layer, t: number): Omit<Key, 't'> => {
  const k = l.keys;
  if (!k.length) return { x: l.x, y: l.y, scale: l.scale, rotation: l.rotation, opacity: l.opacity };
  if (t <= k[0].t) return { ...k[0] };
  const last = k[k.length - 1];
  if (t >= last.t) return { ...last };
  let i = 0;
  while (k[i + 1].t < t) i++;
  const a = k[i];
  const b = k[i + 1];
  const p = smooth((t - a.t) / Math.max(1e-6, b.t - a.t));
  const mix = (f: TransformKey) => a[f] + (b[f] - a[f]) * p;
  return { x: mix('x'), y: mix('y'), scale: mix('scale'), rotation: mix('rotation'), opacity: mix('opacity') };
};

/** Adds or updates the keyframe at time t (within 1 ms), keeping the list sorted. */
export const setKey = (l: Layer, t: number, patch: Partial<Omit<Key, 't'>>): Key[] => {
  const keys = l.keys.slice();
  const i = keys.findIndex((k) => Math.abs(k.t - t) < 1);
  if (i >= 0) keys[i] = { ...keys[i], ...patch };
  else keys.push({ ...transformAt(l, t), ...patch, t: Math.round(t) });
  return keys.sort((a, b) => a.t - b.t);
};

export interface LayerState extends Omit<Key, 't'> {
  /** Extra offset as a fraction of the canvas. */
  dx: number;
  dy: number;
  /** Blur in canvas pixels. */
  blur: number;
  /** How much is uncovered, left to right (1 = all). */
  wipe: number;
  /** Text reveal progress 0–1. */
  reveal: number;
  /** Milliseconds since the layer appeared. */
  local: number;
}

const anim = (kind: EnterKind, p: number, exit: boolean) => {
  const q = easeOut(p);
  const o = { alpha: 1, dx: 0, dy: 0, scale: 1, rotation: 0, blur: 0, wipe: 1 };
  const dir = exit ? -1 : 1;
  switch (kind) {
    case 'fade':
      o.alpha = p;
      break;
    case 'slide-up':
      o.dy = (1 - q) * 0.25 * dir;
      o.alpha = clamp01(p * 2);
      break;
    case 'slide-down':
      o.dy = -(1 - q) * 0.25 * dir;
      o.alpha = clamp01(p * 2);
      break;
    case 'slide-left':
      o.dx = (1 - q) * 0.3 * dir;
      o.alpha = clamp01(p * 2);
      break;
    case 'slide-right':
      o.dx = -(1 - q) * 0.3 * dir;
      o.alpha = clamp01(p * 2);
      break;
    case 'pop':
      o.scale = Math.max(0, backOut(p));
      o.alpha = clamp01(p * 4);
      break;
    case 'zoom':
      o.scale = 0.2 + 0.8 * q;
      o.alpha = q;
      break;
    case 'spin':
      o.rotation = -(1 - q) * 180 * dir;
      o.scale = q;
      o.alpha = clamp01(p * 2);
      break;
    case 'drop':
      o.dy = exit ? -(1 - q) * 0.5 : -(1 - bounceOut(p)) * 0.5;
      o.alpha = clamp01(p * 3);
      break;
    case 'blur':
      o.blur = (1 - q) * 24;
      o.alpha = q;
      break;
    case 'wipe':
      o.wipe = q;
      break;
  }
  return o;
};

/** What a layer looks like at time t (null when it is hidden or not showing). */
export const evaluate = (l: Layer, t: number, total: number): LayerState | null => {
  if (l.hidden) return null;
  const { s, e } = span(l, total);
  if (t < s || t >= e) return null;
  const local = t - s;
  const tr = transformAt(l, t);
  const st: LayerState = { ...tr, dx: 0, dy: 0, blur: 0, wipe: 1, reveal: 1, local };
  const apply = (o: ReturnType<typeof anim>) => {
    st.opacity *= o.alpha;
    st.dx += o.dx;
    st.dy += o.dy;
    st.scale *= o.scale;
    st.rotation += o.rotation;
    st.blur += o.blur;
    st.wipe = Math.min(st.wipe, o.wipe);
  };
  if (l.enter.kind !== 'none' && l.enter.ms > 0) apply(anim(l.enter.kind, clamp01(local / l.enter.ms), false));
  if (l.exit.kind !== 'none' && l.exit.ms > 0) apply(anim(l.exit.kind, clamp01((e - t) / l.exit.ms), true));
  const w = 2 * Math.PI * l.loop.speed * (local / 1000);
  switch (l.loop.kind) {
    case 'pulse':
      st.scale *= 1 + 0.08 * Math.sin(w);
      break;
    case 'float':
      st.dy += 0.025 * Math.sin(w);
      break;
    case 'shake':
      st.dx += 0.012 * Math.sin(w * 4);
      break;
    case 'spin':
      st.rotation += 360 * l.loop.speed * (local / 1000);
      break;
    case 'blink':
      if (Math.sin(w) < -0.3) st.opacity = 0;
      break;
    case 'swing':
      st.rotation += 12 * Math.sin(w);
      break;
    case 'wave':
      if (l.kind !== 'text') st.dy += 0.025 * Math.sin(w);
      break;
  }
  if (l.kind === 'text' && l.reveal.kind !== 'none') st.reveal = l.reveal.ms > 0 ? clamp01(local / l.reveal.ms) : 1;
  st.opacity = clamp01(st.opacity);
  return st;
};

/** Per-letter look for text reveals and letter loops. Positions are in em. */
export interface CharFx {
  alpha: number;
  dx: number;
  dy: number;
  scale: number;
  hue: number | null;
  ch: string;
}
const SCRAMBLE = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#%&*@?';
const hash = (x: number) => {
  let h = Math.imul(x ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** Does this text need to be drawn letter by letter? */
export const perLetter = (l: TextLayer) => l.reveal.kind !== 'none' || l.loop.kind === 'wave' || l.loop.kind === 'rainbow' || l.loop.kind === 'jitter';

/**
 * i: letter index in the whole text, of `count` letters; word / line: its word and line index,
 * of `words` / `lines`.
 */
export const charFx = (l: TextLayer, st: LayerState, ch: string, i: number, count: number, word: number, words: number, line: number, lines: number): CharFx => {
  const o: CharFx = { alpha: 1, dx: 0, dy: 0, scale: 1, hue: null, ch };
  const p = st.reveal;
  const stagger = (idx: number, of: number, spanShare: number) => {
    const start = of > 1 ? ((1 - spanShare) * idx) / (of - 1) : 0;
    return clamp01((p - start) / spanShare);
  };
  switch (l.reveal.kind) {
    case 'typewriter':
      o.alpha = i < Math.floor(p * count + 1e-6) ? 1 : 0;
      break;
    case 'letters': {
      const q = stagger(i, count, Math.min(1, 6 / Math.max(1, count) + 0.15));
      o.alpha = q;
      o.dy = (1 - easeOut(q)) * 0.35;
      break;
    }
    case 'pop': {
      const q = stagger(i, count, Math.min(1, 6 / Math.max(1, count) + 0.15));
      o.scale = Math.max(0, backOut(q));
      o.alpha = q > 0 ? 1 : 0;
      break;
    }
    case 'words': {
      const q = stagger(word, words, Math.min(1, 1.5 / Math.max(1, words) + 0.1));
      o.alpha = q;
      o.dy = (1 - easeOut(q)) * 0.3;
      break;
    }
    case 'lines': {
      const q = stagger(line, lines, Math.min(1, 1.2 / Math.max(1, lines) + 0.1));
      o.alpha = q;
      o.dy = (1 - easeOut(q)) * 0.4;
      break;
    }
    case 'scramble':
      if (ch.trim() && i >= Math.floor(p * count + 1e-6)) o.ch = SCRAMBLE[Math.floor(hash(i * 131 + Math.floor(st.local / 60)) * SCRAMBLE.length)];
      break;
  }
  const s = st.local / 1000;
  if (l.loop.kind === 'wave') o.dy += 0.18 * Math.sin(2 * Math.PI * l.loop.speed * s - i * 0.55);
  if (l.loop.kind === 'rainbow') o.hue = (i * 24 + s * l.loop.speed * 360) % 360;
  if (l.loop.kind === 'jitter') {
    const b = Math.floor(st.local / 80);
    o.dx += (hash(i * 7 + b * 977) - 0.5) * 0.08 * l.loop.speed;
    o.dy += (hash(i * 13 + b * 389) - 0.5) * 0.08 * l.loop.speed;
  }
  return o;
};

/** When layers start and stop, and when they move: the plan splits steps there. */
export const activity = (layers: Layer[], total: number): Activity => {
  const cuts: number[] = [];
  const spans: [number, number][] = [];
  for (const l of layers) {
    if (l.hidden) continue;
    const { s, e } = span(l, total);
    if (e <= s) continue;
    cuts.push(s, e);
    if (l.enter.kind !== 'none') spans.push([s, Math.min(e, s + l.enter.ms)]);
    if (l.exit.kind !== 'none') spans.push([Math.max(s, e - l.exit.ms), e]);
    if (l.kind === 'text' && l.reveal.kind !== 'none') spans.push([s, Math.min(e, s + l.reveal.ms)]);
    if (l.kind === 'text' && l.reveal.kind === 'scramble') spans.push([s, Math.min(e, s + l.reveal.ms)]);
    if (l.loop.kind !== 'none') spans.push([s, e]);
    if (l.keys.length > 1) {
      const a = Math.max(s, l.keys[0].t);
      const b = Math.min(e, l.keys[l.keys.length - 1].t);
      if (b > a) spans.push([a, b]);
    }
    for (const k of l.keys) if (k.t > s && k.t < e) cuts.push(k.t);
  }
  return { cuts, spans };
};
