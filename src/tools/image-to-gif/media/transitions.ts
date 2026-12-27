/*
 * Transition drawing: each one paints the in-between picture from frame A to frame B at progress t
 * (0 = all A, 1 = all B) with plain Canvas 2D, so it works on any canvas and in every browser.
 * A and B must be W×H pictures (the compositor passes its cached frame canvases).
 */
import type { TransitionId } from '../core/transitions';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Src = CanvasImageSource;

const hash = (x: number) => {
  let h = Math.imul(x ^ 0x27d4eb2d, 0x165667b1);
  h ^= h >>> 15;
  return ((Math.imul(h, 0x85ebca77) ^ (h >>> 13)) >>> 0) / 4294967296;
};

let scratch: OffscreenCanvas | null = null;
const tmp = (w: number, h: number) => {
  if (!scratch) scratch = new OffscreenCanvas(w, h);
  if (scratch.width !== w || scratch.height !== h) {
    scratch.width = w;
    scratch.height = h;
  }
  return scratch;
};

/** Blocky (k < 1) or soft (smooth) copy of a picture, made by scaling down and back up. */
const scaled = (ctx: Ctx, src: Src, W: number, H: number, k: number, smooth: boolean, alpha = 1) => {
  const w = Math.max(1, Math.round(W * k));
  const h = Math.max(1, Math.round(H * k));
  const c = tmp(w, h);
  const x = c.getContext('2d')!;
  x.clearRect(0, 0, w, h);
  x.imageSmoothingEnabled = true;
  x.drawImage(src, 0, 0, w, h);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.imageSmoothingEnabled = smooth;
  ctx.drawImage(c, 0, 0, w, h, 0, 0, W, H);
  ctx.restore();
};

const withClip = (ctx: Ctx, path: (ctx: Ctx) => void, draw: () => void) => {
  ctx.save();
  ctx.beginPath();
  path(ctx);
  ctx.clip();
  draw();
  ctx.restore();
};

const centred = (ctx: Ctx, src: Src, W: number, H: number, scale: number, rot = 0, sx = 1, alpha = 1) => {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(W / 2, H / 2);
  ctx.rotate(rot);
  ctx.scale(scale * sx, scale);
  ctx.drawImage(src, -W / 2, -H / 2, W, H);
  ctx.restore();
};

const heartPath = (ctx: Ctx, cx: number, cy: number, s: number) => {
  ctx.moveTo(cx, cy + s * 0.35);
  ctx.bezierCurveTo(cx - s * 1.1, cy - s * 0.35, cx - s * 0.45, cy - s * 1.05, cx, cy - s * 0.45);
  ctx.bezierCurveTo(cx + s * 0.45, cy - s * 1.05, cx + s * 1.1, cy - s * 0.35, cx, cy + s * 0.35);
  ctx.closePath();
};

export const drawTransition = (ctx: Ctx, kind: TransitionId, A: Src, B: Src, t: number, W: number, H: number) => {
  ctx.clearRect(0, 0, W, H);
  const all = (src: Src, alpha = 1) => {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.drawImage(src, 0, 0, W, H);
    ctx.restore();
  };
  const diag = Math.hypot(W, H);
  switch (kind) {
    case 'fade':
      all(A, 1 - t);
      all(B, t);
      return;
    case 'fade-black':
    case 'fade-white': {
      const first = t < 0.5;
      all(first ? A : B);
      ctx.fillStyle = kind === 'fade-black' ? '#000' : '#fff';
      ctx.globalAlpha = first ? t * 2 : (1 - t) * 2;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
      return;
    }
    case 'blur': {
      const k = Math.max(0.03, 1 - Math.sin(Math.PI * t) * 0.97);
      scaled(ctx, A, W, H, k, true, 1 - t);
      scaled(ctx, B, W, H, k, true, t);
      return;
    }
    case 'slide-left':
    case 'slide-right':
    case 'slide-up':
    case 'slide-down': {
      all(A);
      const dx = kind === 'slide-left' ? W * (1 - t) : kind === 'slide-right' ? -W * (1 - t) : 0;
      const dy = kind === 'slide-up' ? H * (1 - t) : kind === 'slide-down' ? -H * (1 - t) : 0;
      ctx.drawImage(B, dx, dy, W, H);
      return;
    }
    case 'push-left':
      ctx.drawImage(A, -W * t, 0, W, H);
      ctx.drawImage(B, W * (1 - t), 0, W, H);
      return;
    case 'push-up':
      ctx.drawImage(A, 0, -H * t, W, H);
      ctx.drawImage(B, 0, H * (1 - t), W, H);
      return;
    case 'wipe-left':
      all(A);
      return withClip(ctx, (c) => c.rect(W * (1 - t), 0, W * t, H), () => all(B));
    case 'wipe-right':
      all(A);
      return withClip(ctx, (c) => c.rect(0, 0, W * t, H), () => all(B));
    case 'wipe-up':
      all(A);
      return withClip(ctx, (c) => c.rect(0, H * (1 - t), W, H * t), () => all(B));
    case 'wipe-down':
      all(A);
      return withClip(ctx, (c) => c.rect(0, 0, W, H * t), () => all(B));
    case 'wipe-diagonal': {
      all(A);
      const d = (W + H) * t;
      return withClip(
        ctx,
        (c) => {
          c.moveTo(0, 0);
          c.lineTo(d, 0);
          c.lineTo(0, d);
          c.closePath();
        },
        () => all(B),
      );
    }
    case 'barn-doors':
      all(A);
      return withClip(ctx, (c) => c.rect((W * (1 - t)) / 2, 0, W * t, H), () => all(B));
    case 'clock': {
      all(A);
      const a0 = -Math.PI / 2;
      return withClip(
        ctx,
        (c) => {
          c.moveTo(W / 2, H / 2);
          c.arc(W / 2, H / 2, diag, a0, a0 + t * Math.PI * 2);
          c.closePath();
        },
        () => all(B),
      );
    }
    case 'blinds-h':
    case 'blinds-v': {
      all(A);
      const n = 8;
      const horiz = kind === 'blinds-h';
      const band = (horiz ? H : W) / n;
      return withClip(
        ctx,
        (c) => {
          for (let i = 0; i < n; i++) {
            if (horiz) c.rect(0, i * band, W, band * t);
            else c.rect(i * band, 0, band * t, H);
          }
        },
        () => all(B),
      );
    }
    case 'circle-open':
      all(A);
      return withClip(ctx, (c) => c.arc(W / 2, H / 2, (diag / 2) * t, 0, Math.PI * 2), () => all(B));
    case 'circle-close':
      all(B);
      return withClip(ctx, (c) => c.arc(W / 2, H / 2, Math.max(0.01, (diag / 2) * (1 - t)), 0, Math.PI * 2), () => all(A));
    case 'diamond': {
      all(A);
      const r = (W + H) * 0.5 * t;
      return withClip(
        ctx,
        (c) => {
          c.moveTo(W / 2, H / 2 - r);
          c.lineTo(W / 2 + r, H / 2);
          c.lineTo(W / 2, H / 2 + r);
          c.lineTo(W / 2 - r, H / 2);
          c.closePath();
        },
        () => all(B),
      );
    }
    case 'heart':
      all(A);
      return withClip(ctx, (c) => heartPath(c, W / 2, H / 2 + diag * 0.08 * t, Math.max(0.01, diag * 1.1 * t)), () => all(B));
    case 'checker': {
      all(A);
      const cols = 8;
      const cell = W / cols;
      const rows = Math.ceil(H / cell);
      return withClip(
        ctx,
        (c) => {
          for (let y = 0; y < rows; y++)
            for (let x = 0; x < cols; x++) {
              const odd = (x + y) % 2;
              const p = Math.min(1, Math.max(0, odd ? t * 2 - 1 : t * 2));
              if (p <= 0) continue;
              const s = cell * p;
              c.rect(x * cell + (cell - s) / 2, y * cell + (cell - s) / 2, s, s);
            }
        },
        () => all(B),
      );
    }
    case 'zoom-in':
      all(A);
      centred(ctx, B, W, H, 0.3 + 0.7 * t, 0, 1, Math.min(1, t * 1.6));
      return;
    case 'zoom-out':
      all(B);
      centred(ctx, A, W, H, Math.max(0.001, 1 - t), 0, 1, 1 - t * 0.5);
      return;
    case 'spin':
      if (t < 0.5) centred(ctx, A, W, H, Math.max(0.001, 1 - t * 2), t * 2 * Math.PI);
      else centred(ctx, B, W, H, Math.max(0.001, t * 2 - 1), (t * 2 - 2) * Math.PI);
      return;
    case 'flip':
      if (t < 0.5) centred(ctx, A, W, H, 1, 0, Math.max(0.001, 1 - t * 2));
      else centred(ctx, B, W, H, 1, 0, Math.max(0.001, t * 2 - 1));
      return;
    case 'dissolve': {
      all(A);
      const size = Math.max(4, Math.round(Math.min(W, H) / 40));
      const cols = Math.ceil(W / size);
      const rows = Math.ceil(H / size);
      return withClip(
        ctx,
        (c) => {
          for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (hash(y * cols + x) < t) c.rect(x * size, y * size, size, size);
        },
        () => all(B),
      );
    }
    case 'pixelate': {
      const k = Math.max(1 / 48, 1 - Math.sin(Math.PI * t));
      scaled(ctx, t < 0.5 ? A : B, W, H, k, false);
      return;
    }
    case 'glitch': {
      const src = t < 0.5 ? A : B;
      const amp = Math.sin(Math.PI * t) * W * 0.12;
      const strips = 14;
      const sh = H / strips;
      const step = Math.floor(t * 10);
      for (let i = 0; i < strips; i++) {
        const off = (hash(i * 31 + step * 7) - 0.5) * 2 * amp;
        ctx.drawImage(src, 0, i * sh, W, sh, off, i * sh, W, sh);
      }
      // a thin colour-shifted copy for the "broken signal" look
      ctx.save();
      ctx.globalAlpha = 0.25 * Math.sin(Math.PI * t);
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(src, amp * 0.15, 0, W, H);
      ctx.restore();
      return;
    }
  }
};
