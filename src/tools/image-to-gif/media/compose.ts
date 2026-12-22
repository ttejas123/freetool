/*
 * Compositor: draws one step of the plan (a frame, or a transition in-between) and the layers over it.
 * The preview and the exporters both use it, at their own sizes.
 */
import { fontStack } from '@/components/tools/fonts';
import { charFx, evaluate, perLetter, type Layer, type LayerState, type ShapeLayer, type TextLayer } from '../core/layers';
import type { PlanStep } from '../core/plan';
import { drawFrame, type Asset, type Fit, type Paint } from './import';
import { drawTransition } from './transitions';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export type Backdrop = 'solid' | 'gradient' | 'image';
export interface Look {
  width: number;
  height: number;
  fit: Fit;
  /** 'transparent' or a colour (the gradient's first colour). */
  background: string;
  backdrop: Backdrop;
  background2: string;
  angle: number;
  backAsset: string | null;
}

/** What goes behind every frame. */
export const paintFor = (p: Look, assets: Map<string, Asset>): Paint => {
  if (p.backdrop === 'gradient') {
    return (ctx, W, H) => {
      const a = (p.angle * Math.PI) / 180;
      const r = (Math.abs(W * Math.sin(a)) + Math.abs(H * Math.cos(a))) / 2;
      const g = ctx.createLinearGradient(W / 2 - Math.sin(a) * r, H / 2 + Math.cos(a) * r, W / 2 + Math.sin(a) * r, H / 2 - Math.cos(a) * r);
      g.addColorStop(0, p.background === 'transparent' ? '#ffffff' : p.background);
      g.addColorStop(1, p.background2);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    };
  }
  const img = p.backdrop === 'image' && p.backAsset ? assets.get(p.backAsset) : undefined;
  if (img) {
    return (ctx, W, H) => {
      const k = Math.max(W / img.width, H / img.height);
      ctx.drawImage(img.bitmap, (W - img.width * k) / 2, (H - img.height * k) / 2, img.width * k, img.height * k);
    };
  }
  return p.background;
};

/* ---------- measuring ---------- */

let measurer: OffscreenCanvasRenderingContext2D | null = null;
const mctx = () => (measurer ??= new OffscreenCanvas(1, 1).getContext('2d')!);
const fontOf = (l: TextLayer) => `${l.weight} ${l.size}px ${fontStack(l.font)}`;
export const EMOJI_FONT = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';

const textMetrics = (ctx: Ctx, l: TextLayer) => {
  ctx.font = fontOf(l);
  const lines = l.text.split('\n');
  const widths = lines.map((s) => ctx.measureText(s).width + l.letter * Math.max(0, Array.from(s).length - 1));
  const lh = l.size * l.line;
  return { lines, widths, w: Math.max(1, ...widths), h: lines.length * lh, lh, pad: l.box !== 'none' ? l.size * 0.35 : 0 };
};

/** Size of a layer in canvas pixels at scale 1 (before its own scale and turn). */
export const measureLayer = (l: Layer) => {
  switch (l.kind) {
    case 'text': {
      const m = textMetrics(mctx(), l);
      return { w: m.w + m.pad * 2 + l.strokeWidth * 2, h: m.h + m.pad * 1.2 + l.strokeWidth * 2 };
    }
    case 'emoji':
      return { w: l.size * 1.2, h: l.size * 1.2 };
    default:
      return { w: l.w, h: l.h };
  }
};

/* ---------- drawing layers ---------- */

const shapePath = (ctx: Ctx, l: ShapeLayer) => {
  const { w, h } = l;
  ctx.beginPath();
  switch (l.shape) {
    case 'rect':
    case 'line':
      ctx.roundRect(-w / 2, -h / 2, w, h, Math.min(l.shape === 'line' ? h / 2 : l.radius, w / 2, h / 2));
      break;
    case 'ellipse':
      ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
      break;
    case 'triangle':
      ctx.moveTo(0, -h / 2);
      ctx.lineTo(w / 2, h / 2);
      ctx.lineTo(-w / 2, h / 2);
      ctx.closePath();
      break;
    case 'star':
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? 0.45 : 1;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        ctx.lineTo(Math.cos(a) * r * (w / 2), Math.sin(a) * r * (h / 2) + h * 0.05);
      }
      ctx.closePath();
      break;
    case 'heart':
      ctx.moveTo(0, h / 2);
      ctx.bezierCurveTo(-w * 0.55, h * 0.05, -w * 0.5, -h * 0.5, -w * 0.25, -h * 0.5);
      ctx.bezierCurveTo(-w * 0.08, -h * 0.5, 0, -h * 0.35, 0, -h * 0.25);
      ctx.bezierCurveTo(0, -h * 0.35, w * 0.08, -h * 0.5, w * 0.25, -h * 0.5);
      ctx.bezierCurveTo(w * 0.5, -h * 0.5, w * 0.55, h * 0.05, 0, h / 2);
      ctx.closePath();
      break;
    case 'arrow': {
      const s = h * 0.3;
      ctx.moveTo(-w / 2, -s / 2);
      ctx.lineTo(w / 2 - h / 2, -s / 2);
      ctx.lineTo(w / 2 - h / 2, -h / 2);
      ctx.lineTo(w / 2, 0);
      ctx.lineTo(w / 2 - h / 2, h / 2);
      ctx.lineTo(w / 2 - h / 2, s / 2);
      ctx.lineTo(-w / 2, s / 2);
      ctx.closePath();
      break;
    }
    case 'ring':
      ctx.ellipse(0, 0, w / 2 - Math.min(w, h) * 0.07, h / 2 - Math.min(w, h) * 0.07, 0, -Math.PI / 2, Math.PI * 1.25);
      break;
  }
};

const drawText = (ctx: Ctx, l: TextLayer, st: LayerState, px: number) => {
  const m = textMetrics(ctx, l);
  if (l.box !== 'none') {
    ctx.fillStyle = l.box;
    ctx.beginPath();
    ctx.roundRect(-m.w / 2 - m.pad, -m.h / 2 - m.pad * 0.6, m.w + m.pad * 2, m.h + m.pad * 1.2, l.size * 0.3);
    ctx.fill();
  }
  if (l.shadow) {
    ctx.shadowColor = 'rgba(0,0,0,0.35)';
    ctx.shadowBlur = l.size * 0.12 * px;
    ctx.shadowOffsetY = l.size * 0.05 * px;
  }
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = l.stroke;
  ctx.lineWidth = l.strokeWidth * 2;
  const each = perLetter(l) || l.letter !== 0;
  const chars = Array.from(l.text.replace(/\n/g, ''));
  const count = chars.length;
  // word number of every letter (for word-by-word reveals)
  const wordOf: number[] = [];
  let words = 0;
  let gap = true;
  for (const ch of Array.from(l.text)) {
    if (ch === '\n') {
      gap = true;
      continue;
    }
    const blank = !ch.trim();
    if (!blank && gap) words++;
    gap = blank;
    wordOf.push(Math.max(0, words - 1));
  }
  let gi = 0;
  m.lines.forEach((line, li) => {
    const lw = m.widths[li];
    const x0 = l.align === 'center' ? -lw / 2 : l.align === 'left' ? -m.w / 2 : m.w / 2 - lw;
    const y = -m.h / 2 + li * m.lh + m.lh / 2;
    if (!each) {
      ctx.textAlign = 'left';
      if (l.strokeWidth > 0) ctx.strokeText(line, x0, y);
      ctx.fillStyle = l.color;
      ctx.fillText(line, x0, y);
      return;
    }
    ctx.textAlign = 'center';
    let prefix = '';
    Array.from(line).forEach((ch, ci) => {
      const blank = !ch.trim();
      const left = ctx.measureText(prefix).width + l.letter * ci;
      const cw = ctx.measureText(ch).width;
      prefix += ch;
      const fx = charFx(l, st, ch, gi, count, wordOf[gi] ?? 0, words, li, m.lines.length);
      gi++;
      if (blank || fx.alpha <= 0) return;
      ctx.save();
      ctx.globalAlpha *= fx.alpha;
      ctx.translate(x0 + left + cw / 2 + fx.dx * l.size, y + fx.dy * l.size);
      if (fx.scale !== 1) ctx.scale(fx.scale, fx.scale);
      if (l.strokeWidth > 0) ctx.strokeText(fx.ch, 0, 0);
      ctx.fillStyle = fx.hue === null ? l.color : `hsl(${fx.hue} 90% 60%)`;
      ctx.fillText(fx.ch, 0, 0);
      ctx.restore();
    });
  });
};

/** Draws one layer. k = render width ÷ canvas width. */
export const drawLayer = (ctx: Ctx, l: Layer, st: LayerState, W: number, H: number, k: number, assets: Map<string, Asset>) => {
  if (st.opacity <= 0 || st.scale <= 0) return;
  ctx.save();
  ctx.globalAlpha = st.opacity;
  ctx.translate((st.x + st.dx) * W, (st.y + st.dy) * H);
  ctx.rotate((st.rotation * Math.PI) / 180);
  const s = st.scale * k;
  ctx.scale(s, s);
  if (st.blur > 0.3 && 'filter' in ctx) ctx.filter = `blur(${(st.blur * k).toFixed(1)}px)`;
  if (st.wipe < 1) {
    const { w, h } = measureLayer(l);
    ctx.beginPath();
    ctx.rect(-w / 2 - 4, -h / 2 - 4, (w + 8) * st.wipe, h + 8);
    ctx.clip();
  }
  switch (l.kind) {
    case 'image': {
      const a = assets.get(l.asset);
      if (a) ctx.drawImage(a.bitmap, -l.w / 2, -l.h / 2, l.w, l.h);
      break;
    }
    case 'emoji':
      ctx.font = `${l.size}px ${EMOJI_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#000';
      ctx.fillText(l.char, 0, l.size * 0.06);
      break;
    case 'shape':
      shapePath(ctx, l);
      if (l.shape === 'ring') {
        ctx.lineCap = 'round';
        ctx.lineWidth = Math.min(l.w, l.h) * 0.14;
        ctx.strokeStyle = l.fill === 'none' ? l.stroke : l.fill;
        ctx.stroke();
        break;
      }
      if (l.fill !== 'none') {
        ctx.fillStyle = l.fill;
        ctx.fill();
      }
      if (l.strokeWidth > 0) {
        ctx.lineJoin = 'round';
        ctx.lineWidth = l.strokeWidth;
        ctx.strokeStyle = l.stroke;
        ctx.stroke();
      }
      break;
    case 'text':
      drawText(ctx, l, st, s);
      break;
  }
  ctx.restore();
};

/* ---------- the compositor ---------- */

export class Compositor {
  private cache = new Map<string, OffscreenCanvas>();
  private paint: Paint;
  constructor(
    private assets: Map<string, Asset>,
    private look: Look,
    readonly W: number,
    readonly H: number,
    private max = 40,
  ) {
    this.paint = paintFor(look, assets);
  }

  /** A frame drawn at this size with fit and background (kept in a small cache). */
  base(asset: string) {
    const hit = this.cache.get(asset);
    if (hit) {
      this.cache.delete(asset);
      this.cache.set(asset, hit);
      return hit;
    }
    const c = new OffscreenCanvas(this.W, this.H);
    const ctx = c.getContext('2d')!;
    const a = this.assets.get(asset);
    if (a) drawFrame(ctx, a, this.W, this.H, this.look.fit, this.paint);
    this.cache.set(asset, c);
    if (this.cache.size > this.max) this.cache.delete(this.cache.keys().next().value!);
    return c;
  }

  render(ctx: Ctx, step: PlanStep, frames: { asset: string }[], layers: Layer[], total: number, onion?: number) {
    const { W, H } = this;
    if (step.b !== undefined && step.kind && frames[step.b]) drawTransition(ctx, step.kind, this.base(frames[step.a].asset), this.base(frames[step.b].asset), step.t ?? 0.5, W, H);
    else {
      ctx.clearRect(0, 0, W, H);
      if (frames[step.a]) ctx.drawImage(this.base(frames[step.a].asset), 0, 0);
    }
    if (onion !== undefined && frames[onion]) {
      ctx.save();
      ctx.globalAlpha = 0.32;
      ctx.drawImage(this.base(frames[onion].asset), 0, 0);
      ctx.restore();
    }
    const k = W / this.look.width;
    for (const l of layers) {
      const st = evaluate(l, step.time, total);
      if (st) drawLayer(ctx, l, st, W, H, k, this.assets);
    }
  }

  dispose() {
    this.cache.clear();
  }
}
