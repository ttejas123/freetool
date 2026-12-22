/* Turning the timeline into output frames (browser only), and the PNG-frames ZIP. */
import { loadFont } from '@/components/tools/fonts';
import { activity, type Layer } from '../core/layers';
import { plan, planTotal } from '../core/plan';
import { foldDuplicates, skipFrames, type Playback } from '../core/timeline';
import type { Transition } from '../core/transitions';
import type { Dither, PaletteMode, TimedFrame } from '../core/types';
import { Compositor, type Look } from './compose';
import { LIMITS, type Asset } from './import';

export type Format = 'gif' | 'zip';
export type Quality = 'high' | 'balanced' | 'small' | 'custom';

export interface ExportSettings {
  format: Format;
  quality: Quality;
  colors: number;
  dither: Dither;
  ditherStrength: number;
  palette: PaletteMode;
  /** Output size, percent of the canvas size. */
  scale: number;
  /** Fold frames that look the same as the one before (keeps their time). */
  dedupe: boolean;
  /** Keep every n-th frame (1 = all); skipped frames' time goes to the kept one. */
  skip: number;
  optimize: boolean;
  name: string;
}

export const QUALITY: Record<Exclude<Quality, 'custom'>, Pick<ExportSettings, 'colors' | 'dither' | 'ditherStrength' | 'palette' | 'scale' | 'skip'>> = {
  high: { colors: 256, dither: 'floyd', ditherStrength: 0.85, palette: 'local', scale: 100, skip: 1 },
  balanced: { colors: 128, dither: 'floyd', ditherStrength: 0.75, palette: 'global', scale: 100, skip: 1 },
  small: { colors: 48, dither: 'bayer4', ditherStrength: 0.6, palette: 'global', scale: 70, skip: 1 },
};

export const DEFAULT_EXPORT: ExportSettings = { format: 'gif', quality: 'balanced', ...QUALITY.balanced, dedupe: true, optimize: true, name: 'animation' };

export interface Project extends Look {
  playback: Playback;
  loop: number;
  /** Layers, bottom first. */
  layers: Layer[];
  /** Frames per second for transitions and moving layers. */
  smooth: number;
}

export interface StudioFrame {
  id: string;
  asset: string;
  duration: number;
  /** Transition into the next frame (the last frame's leads back to the first on loop). */
  transition?: Transition;
}

/** The plan for a project: every picture it shows, with times. */
export const planFor = (frames: StudioFrame[], p: Project) =>
  plan({
    durations: frames.map((f) => f.duration),
    transitions: frames.map((f) => f.transition),
    playback: p.playback,
    loop: p.loop,
    smooth: p.smooth,
    activity: p.layers.length ? (total) => activity(p.layers, total) : undefined,
  });

/** Makes sure the fonts used by text layers are ready to draw. */
export const fontsReady = (layers: Layer[]) => Promise.all(layers.flatMap((l) => (l.kind === 'text' ? [loadFont(l.font, l.weight).catch(() => undefined)] : [])));

export const outputSize = (p: Project, ex: ExportSettings) => ({ w: Math.max(1, Math.round((p.width * ex.scale) / 100)), h: Math.max(1, Math.round((p.height * ex.scale) / 100)) });

/** Renders every step of the plan at the output size. */
export const buildFrames = async (frames: StudioFrame[], assets: Map<string, Asset>, p: Project, ex: ExportSettings, onProgress?: (f: number) => void, signal?: AbortSignal) => {
  const { w, h } = outputSize(p, ex);
  const all = planFor(frames, p);
  const total = planTotal(all);
  const steps = skipFrames(all, ex.skip);
  if (steps.length * w * h > LIMITS.maxPixels) throw new Error(`That is ${steps.length} frames at ${w}×${h}, more than your browser can hold. Lower the output size, the smoothness, or skip frames.`);
  await fontsReady(p.layers);
  const comp = new Compositor(assets, p, w, h, 8);
  const c = new OffscreenCanvas(w, h);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  const out: TimedFrame[] = [];
  for (let i = 0; i < steps.length; i++) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    comp.render(ctx, steps[i], frames, p.layers, total);
    const d = ctx.getImageData(0, 0, w, h);
    out.push({ width: w, height: h, data: d.data, duration: steps[i].duration });
    if (i % 8 === 0) {
      onProgress?.(i / steps.length);
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  comp.dispose();
  if (!ex.dedupe) return { frames: out, removed: 0 };
  return foldDuplicates(out);
};

/** PNG frames in a ZIP, with a timing.json describing each frame. */
export const zipFrames = async (frames: TimedFrame[], name: string, loop: number, onProgress?: (f: number) => void) => {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const c = new OffscreenCanvas(frames[0].width, frames[0].height);
  const ctx = c.getContext('2d')!;
  const pad = String(frames.length).length;
  const meta: { file: string; duration: number }[] = [];
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    ctx.putImageData(new ImageData(new Uint8ClampedArray(f.data), f.width, f.height), 0, 0);
    const file = `${name}-${String(i + 1).padStart(Math.max(3, pad), '0')}.png`;
    zip.file(file, await c.convertToBlob({ type: 'image/png' }));
    meta.push({ file, duration: Math.round(f.duration) });
    onProgress?.((i + 1) / frames.length);
  }
  zip.file('timing.json', JSON.stringify({ width: frames[0].width, height: frames[0].height, loop, frames: meta }, null, 2));
  return zip.generateAsync({ type: 'blob', compression: 'STORE' });
};
