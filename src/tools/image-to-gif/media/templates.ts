/*
 * Templates, text-to-GIF, and saved presets.
 * A Scene is a ready animation made of plain frames (just the background) plus layers.
 */
import { fontStack } from '@/components/tools/fonts';
import { newEmoji, newShape, newText, type EnterKind, type Layer, type LoopKind, type RevealKind, type TextLayer } from '../core/layers';
import type { Playback } from '../core/timeline';
import type { Transition } from '../core/transitions';
import type { Backdrop } from './compose';
import type { ExportSettings } from './export';

export interface Scene {
  width: number;
  height: number;
  /** One plain frame per duration. */
  durations: number[];
  background: string;
  backdrop?: Backdrop;
  background2?: string;
  angle?: number;
  layers: Layer[];
  loop?: number;
  smooth?: number;
}

const text = (W: number, H: number, s: string, o: Partial<TextLayer> = {}): TextLayer => ({ ...newText(W, H, s), shadow: false, ...o });

/* ---------- starters ---------- */

export const STARTERS: { id: string; name: string; hint: string; icon: string; make: () => Scene }[] = [
  {
    id: 'typing',
    name: 'Typing text',
    hint: 'Words typed out one letter at a time.',
    icon: '⌨️',
    make: () => ({
      width: 480,
      height: 270,
      durations: [3200],
      background: '#16151f',
      smooth: 20,
      layers: [text(480, 270, 'Hello, world!', { font: 'Space Grotesk', size: 46, color: '#ffffff', reveal: { kind: 'typewriter', ms: 1400 } })],
    }),
  },
  {
    id: 'countdown',
    name: 'Countdown',
    hint: '3, 2, 1, Go! Each number pops in.',
    icon: '⏱️',
    make: () => ({
      width: 400,
      height: 400,
      durations: [3200],
      background: '#e9e3ff',
      smooth: 20,
      layers: ['3', '2', '1', 'Go!'].map((s, i) => text(400, 400, s, { font: 'Anton', size: 170, color: '#5b2be0', start: i * 800, end: (i + 1) * 800, enter: { kind: 'pop', ms: 350 } })),
    }),
  },
  {
    id: 'sale',
    name: 'Sale badge',
    hint: 'A spinning star with a pulsing price.',
    icon: '🏷️',
    make: () => {
      const star = { ...newShape(400, 400, 'star'), w: 330, h: 330, fill: '#ffe066', loop: { kind: 'spin' as LoopKind, speed: 0.25 } };
      return {
        width: 400,
        height: 400,
        durations: [4000],
        background: '#ffd6e8',
        smooth: 20,
        layers: [star, text(400, 400, 'SALE', { font: 'Anton', size: 92, color: '#16151f', y: 0.46, loop: { kind: 'pulse', speed: 1 } }), text(400, 400, '50% off', { font: 'Poppins', size: 34, color: '#16151f', y: 0.62 })],
      };
    },
  },
  {
    id: 'spinner',
    name: 'Loading spinner',
    hint: 'A small ring that keeps turning.',
    icon: '🔄',
    make: () => ({
      width: 160,
      height: 160,
      durations: [1000],
      background: 'transparent',
      smooth: 25,
      layers: [{ ...newShape(160, 160, 'ring'), w: 96, h: 96, fill: '#5b2be0', loop: { kind: 'spin', speed: 1 } }],
    }),
  },
  {
    id: 'bounce',
    name: 'Bouncing emoji',
    hint: 'An emoji that bounces with keyframes.',
    icon: '🏀',
    make: () => {
      const e = newEmoji(360, 360, '🏀');
      e.size = 110;
      e.keys = [
        { t: 0, x: 0.5, y: 0.25, scale: 1, rotation: 0, opacity: 1 },
        { t: 450, x: 0.5, y: 0.72, scale: 1, rotation: 90, opacity: 1 },
        { t: 900, x: 0.5, y: 0.25, scale: 1, rotation: 180, opacity: 1 },
      ];
      return { width: 360, height: 360, durations: [900], background: '#eef8c8', smooth: 25, layers: [e] };
    },
  },
  {
    id: 'quote',
    name: 'Quote card',
    hint: 'A quote that appears word by word.',
    icon: '💬',
    make: () => ({
      width: 540,
      height: 540,
      durations: [5000],
      background: '#e9e3ff',
      backdrop: 'gradient',
      background2: '#d6ecff',
      angle: 135,
      smooth: 20,
      layers: [
        text(540, 540, 'Small steps\nevery day.', { font: 'Playfair Display', size: 64, color: '#16151f', reveal: { kind: 'words', ms: 1600 } }),
        text(540, 540, '— Your name', { font: 'Poppins', size: 24, weight: 400, color: '#4b4a57', y: 0.7, start: 1800, enter: { kind: 'fade', ms: 600 } }),
      ],
    }),
  },
  {
    id: 'button',
    name: 'Click button',
    hint: 'A button that pops in and pulses.',
    icon: '👆',
    make: () => {
      const b = { ...newShape(480, 270, 'rect'), w: 260, h: 76, radius: 38, fill: '#5b2be0', enter: { kind: 'pop' as EnterKind, ms: 400 }, loop: { kind: 'pulse' as LoopKind, speed: 1.2 } };
      return {
        width: 480,
        height: 270,
        durations: [3000],
        background: '#ffffff',
        smooth: 20,
        layers: [b, text(480, 270, 'Subscribe', { font: 'Poppins', size: 32, color: '#ffffff', enter: { kind: 'pop', ms: 400 }, loop: { kind: 'pulse', speed: 1.2 } }), { ...newEmoji(480, 270, '👆'), size: 56, x: 0.62, y: 0.72, start: 600, enter: { kind: 'slide-up', ms: 500 } }],
      };
    },
  },
  {
    id: 'thanks',
    name: 'Thank you',
    hint: 'A beating heart with popping letters.',
    icon: '💖',
    make: () => ({
      width: 400,
      height: 400,
      durations: [3000],
      background: '#ffd6e8',
      smooth: 20,
      layers: [{ ...newShape(400, 400, 'heart'), w: 150, h: 140, y: 0.36, fill: '#ff4d8d', loop: { kind: 'pulse', speed: 1.5 } }, text(400, 400, 'Thank you!', { font: 'Pacifico', size: 52, color: '#16151f', y: 0.72, reveal: { kind: 'pop', ms: 1000 } })],
    }),
  },
];

/* ---------- overlays for the user's own frames ---------- */

export const OVERLAYS: { id: string; name: string; hint: string; icon: string; make: (W: number, H: number) => Layer[] }[] = [
  {
    id: 'caption',
    name: 'Top and bottom text',
    hint: 'Big white captions with a black outline.',
    icon: '🗯️',
    make: (W, H) => {
      const size = Math.round(Math.min(W, H) * 0.12);
      const o = { font: 'Anton', size, color: '#ffffff', stroke: '#000000', strokeWidth: Math.max(2, Math.round(size / 14)) };
      return [text(W, H, 'TOP TEXT', { ...o, y: 0.12 }), text(W, H, 'BOTTOM TEXT', { ...o, y: 0.88 })];
    },
  },
  {
    id: 'watermark',
    name: 'Watermark',
    hint: 'Your name in the corner, half see-through.',
    icon: '©️',
    make: (W, H) => [watermark(W, H)],
  },
  {
    id: 'title',
    name: 'Opening title',
    hint: 'A title that fades in and out at the start.',
    icon: '🎬',
    make: (W, H) => [text(W, H, 'Your title', { font: 'Montserrat', size: Math.round(Math.min(W, H) * 0.13), shadow: true, end: 2000, enter: { kind: 'fade', ms: 500 }, exit: { kind: 'fade', ms: 500 } })],
  },
  {
    id: 'lower',
    name: 'Name tag',
    hint: 'A text box that slides in near the bottom.',
    icon: '🏷️',
    make: (W, H) => [text(W, H, 'Name · Title', { font: 'Poppins', size: Math.round(Math.min(W, H) * 0.06), color: '#ffffff', box: '#5b2be0', y: 0.84, x: 0.3, enter: { kind: 'slide-right', ms: 500 } })],
  },
];

export const watermark = (W: number, H: number): TextLayer => {
  const size = Math.max(10, Math.round(Math.min(W, H) * 0.05));
  const t = text(W, H, '© Your name', { font: 'Inter', size, weight: 700, color: '#ffffff', opacity: 0.6, shadow: true, align: 'right' });
  // bottom-right corner (centre point, so measure roughly)
  const m = new OffscreenCanvas(1, 1).getContext('2d')!;
  m.font = `700 ${size}px ${fontStack('Inter')}`;
  const w = m.measureText(t.text).width;
  t.x = Math.max(0.5, 1 - (w / 2 + size * 0.8) / W);
  t.y = 1 - (size * 1.2) / H;
  return t;
};

/* ---------- text to GIF ---------- */

export type TextShow = 'all' | 'words' | 'lines';
export type TextEffect = RevealKind | 'fade' | 'pop-in' | 'slide-up' | 'wave' | 'rainbow';
export const TEXT_EFFECTS: { value: TextEffect; label: string }[] = [
  { value: 'typewriter', label: 'Typewriter' },
  { value: 'letters', label: 'Letters fade in' },
  { value: 'pop', label: 'Letters pop' },
  { value: 'words', label: 'Word by word' },
  { value: 'scramble', label: 'Scramble' },
  { value: 'fade', label: 'Fade in' },
  { value: 'pop-in', label: 'Pop in' },
  { value: 'slide-up', label: 'Slide up' },
  { value: 'wave', label: 'Wave' },
  { value: 'rainbow', label: 'Rainbow' },
  { value: 'none', label: 'No movement' },
];

export interface TextToGif {
  text: string;
  show: TextShow;
  effect: TextEffect;
  font: string;
  color: string;
  background: string;
  background2: string;
  backdrop: 'solid' | 'gradient';
  width: number;
  height: number;
  /** 1 = normal; bigger = slower. */
  pace: number;
  /** Time the finished text stays (ms). */
  hold: number;
}

/** Largest text size that fits the lines in about 86 % of the width and 70 % of the height. */
export const fitTextSize = (lines: string[], font: string, W: number, H: number, weight = 700) => {
  const m = new OffscreenCanvas(1, 1).getContext('2d')!;
  m.font = `${weight} 100px ${fontStack(font)}`;
  const widest = Math.max(1, ...lines.map((s) => m.measureText(s).width));
  return Math.max(10, Math.floor(Math.min((100 * W * 0.86) / widest, (H * 0.7) / (lines.length * 1.15))));
};

export const textScene = (o: TextToGif): Scene => {
  const W = o.width;
  const H = o.height;
  const clean = o.text.trim() || 'Hello!';
  const base = (s: string, extra: Partial<TextLayer> = {}) => text(W, H, s, { font: o.font, color: o.color, size: fitTextSize(s.split('\n'), o.font, W, H), ...extra });
  const layers: Layer[] = [];
  let total: number;
  if (o.show === 'all') {
    const letters = Array.from(clean).length;
    const words = clean.split(/\s+/).length;
    const l = base(clean);
    const revealMs = Math.round((o.effect === 'words' ? words * 260 : Math.min(3000, letters * 70 + 200)) * o.pace);
    if (['typewriter', 'letters', 'pop', 'words', 'scramble'].includes(o.effect)) l.reveal = { kind: o.effect as RevealKind, ms: revealMs };
    else if (o.effect === 'fade' || o.effect === 'slide-up') l.enter = { kind: o.effect, ms: Math.round(600 * o.pace) };
    else if (o.effect === 'pop-in') l.enter = { kind: 'pop', ms: Math.round(450 * o.pace) };
    else if (o.effect === 'wave' || o.effect === 'rainbow') l.loop = { kind: o.effect, speed: 1 / o.pace };
    layers.push(l);
    const moving = l.reveal.kind !== 'none' ? revealMs : l.enter.kind !== 'none' ? l.enter.ms : o.effect === 'wave' || o.effect === 'rainbow' ? Math.round(1000 * o.pace) : 0;
    total = moving + o.hold;
  } else {
    const parts = o.show === 'words' ? clean.split(/\s+/) : clean.split('\n').filter((s) => s.trim());
    const each = Math.round((o.show === 'words' ? 450 : 1100) * o.pace);
    const size = Math.min(...parts.map((p) => fitTextSize([p], o.font, W, H)));
    parts.forEach((p, i) => {
      const last = i === parts.length - 1;
      const l = base(p, { size, start: i * each, end: last ? null : (i + 1) * each });
      const enter: EnterKind = o.effect === 'fade' || o.effect === 'slide-up' ? o.effect : o.effect === 'none' ? 'none' : 'pop';
      l.enter = { kind: enter, ms: Math.min(each - 50, Math.round(300 * o.pace)) };
      layers.push(l);
    });
    total = parts.length * each + Math.max(0, o.hold - each);
  }
  return { width: W, height: H, durations: [Math.max(200, Math.round(total))], background: o.background, backdrop: o.backdrop, background2: o.background2, angle: 135, layers, smooth: 20 };
};

/* ---------- saved presets ---------- */

export interface Preset {
  name: string;
  layers: Layer[];
  transition: Transition | null;
  playback: Playback;
  loop: number;
  smooth: number;
  export: Omit<ExportSettings, 'name'>;
}

const KEY = 'ft-gif-presets';
export const loadPresets = (): Preset[] => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};
export const savePresets = (list: Preset[]) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
};
