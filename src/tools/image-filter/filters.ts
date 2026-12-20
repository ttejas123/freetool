/*
 * Photo filters and adjustments on canvas pixels (our own code, no dependencies).
 * The same functions draw the live preview and the full-size download, so they always match.
 */

export type FilterId =
  | 'none' | 'noir' | 'grayscale' | 'sepia' | 'vintage' | 'duotone' | 'invert'
  | 'halftone' | 'dither' | 'pixelate' | 'posterize' | 'neon' | 'sketch';

export interface Look {
  filter: FilterId;
  strength: number; // 0–100
  duoDark: string;
  duoLight: string;
  brightness: number; // −100…100
  contrast: number;
  saturation: number;
  warmth: number;
}

export const FILTERS: { id: FilterId; label: string; uses: 'amount' | 'size' | 'levels' | null }[] = [
  { id: 'none', label: 'Original', uses: null },
  { id: 'noir', label: 'Noir', uses: 'amount' },
  { id: 'grayscale', label: 'Grey', uses: 'amount' },
  { id: 'sepia', label: 'Sepia', uses: 'amount' },
  { id: 'vintage', label: 'Vintage', uses: 'amount' },
  { id: 'duotone', label: 'Duotone', uses: 'amount' },
  { id: 'invert', label: 'Invert', uses: 'amount' },
  { id: 'neon', label: 'Neon', uses: 'amount' },
  { id: 'sketch', label: 'Sketch', uses: 'amount' },
  { id: 'halftone', label: 'Halftone', uses: 'size' },
  { id: 'pixelate', label: 'Pixel', uses: 'size' },
  { id: 'dither', label: 'Dither', uses: 'levels' },
  { id: 'posterize', label: 'Poster', uses: 'levels' },
];

const hexRgb = (h: string) => {
  const n = parseInt(h.replace('#', ''), 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const lum = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;

/** Brightness, contrast, saturation and warmth, in place. */
const adjust = (d: Uint8ClampedArray, o: Look) => {
  if (!o.brightness && !o.contrast && !o.saturation && !o.warmth) return;
  const bright = o.brightness * 1.28;
  const c = o.contrast * 1.28;
  const k = (259 * (c + 255)) / (255 * (259 - c));
  const sat = 1 + o.saturation / 100;
  const warm = o.warmth * 0.4;
  for (let i = 0; i < d.length; i += 4) {
    let r = k * (d[i] + bright - 128) + 128 + warm;
    let g = k * (d[i + 1] + bright - 128) + 128;
    let b = k * (d[i + 2] + bright - 128) + 128 - warm;
    const l = lum(r, g, b);
    r = l + (r - l) * sat;
    g = l + (g - l) * sat;
    b = l + (b - l) * sat;
    d[i] = r;
    d[i + 1] = g;
    d[i + 2] = b;
  }
};

/** Mix the filtered pixels back with the originals by `amount` (0–1). */
const mix = (d: Uint8ClampedArray, orig: Uint8ClampedArray, amount: number) => {
  if (amount >= 1) return;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = orig[i] + (d[i] - orig[i]) * amount;
    d[i + 1] = orig[i + 1] + (d[i + 1] - orig[i + 1]) * amount;
    d[i + 2] = orig[i + 2] + (d[i + 2] - orig[i + 2]) * amount;
  }
};

/** Draw `img` onto `target` at w×h with the look applied. */
export const render = (img: CanvasImageSource, target: HTMLCanvasElement, w: number, h: number, o: Look) => {
  target.width = w;
  target.height = h;
  const ctx = target.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h);
  const d = data.data;
  adjust(d, o);
  const s = o.strength / 100;
  const orig = new Uint8ClampedArray(d);

  switch (o.filter) {
    case 'grayscale':
      for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = lum(d[i], d[i + 1], d[i + 2]);
      mix(d, orig, s);
      break;
    case 'noir':
      for (let i = 0; i < d.length; i += 4) {
        const l = lum(d[i], d[i + 1], d[i + 2]);
        const v = Math.min(255, Math.max(0, (l - 128) * 1.6 + 118));
        d[i] = d[i + 1] = d[i + 2] = v;
      }
      mix(d, orig, s);
      break;
    case 'sepia':
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i];
        const g = d[i + 1];
        const b = d[i + 2];
        d[i] = r * 0.393 + g * 0.769 + b * 0.189;
        d[i + 1] = r * 0.349 + g * 0.686 + b * 0.168;
        d[i + 2] = r * 0.272 + g * 0.534 + b * 0.131;
      }
      mix(d, orig, s);
      break;
    case 'vintage': {
      const cx = w / 2;
      const cy = h / 2;
      const maxD = Math.hypot(cx, cy);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          const r = d[i];
          const g = d[i + 1];
          const b = d[i + 2];
          // faded film: lifted blacks, warm mids, soft vignette
          const v = 1 - 0.45 * Math.pow(Math.hypot(x - cx, y - cy) / maxD, 2);
          d[i] = (r * 0.8 + g * 0.25 + 30) * v;
          d[i + 1] = (g * 0.75 + r * 0.1 + 24) * v;
          d[i + 2] = (b * 0.6 + 40) * v;
        }
      }
      mix(d, orig, s);
      break;
    }
    case 'duotone': {
      const a = hexRgb(o.duoDark);
      const b = hexRgb(o.duoLight);
      for (let i = 0; i < d.length; i += 4) {
        const t = lum(d[i], d[i + 1], d[i + 2]) / 255;
        d[i] = a[0] + (b[0] - a[0]) * t;
        d[i + 1] = a[1] + (b[1] - a[1]) * t;
        d[i + 2] = a[2] + (b[2] - a[2]) * t;
      }
      mix(d, orig, s);
      break;
    }
    case 'invert':
      for (let i = 0; i < d.length; i += 4) {
        d[i] = 255 - d[i];
        d[i + 1] = 255 - d[i + 1];
        d[i + 2] = 255 - d[i + 2];
      }
      mix(d, orig, s);
      break;
    case 'neon':
      for (let i = 0; i < d.length; i += 4) {
        const l = lum(d[i], d[i + 1], d[i + 2]);
        d[i] = l > 128 ? 255 : l * 0.4;
        d[i + 1] = l > 64 ? Math.min(255, d[i + 1] * 2) : 0;
        d[i + 2] = l > 96 ? 255 : l;
      }
      mix(d, orig, s);
      break;
    case 'sketch': {
      // pencil look: dark where the picture changes fast (edges), paper white elsewhere
      const g = new Float32Array(w * h);
      for (let i = 0; i < w * h; i++) g[i] = lum(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const at = (xx: number, yy: number) => g[Math.min(h - 1, Math.max(0, yy)) * w + Math.min(w - 1, Math.max(0, xx))];
          const gx = at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1);
          const gy = at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1);
          const v = 255 - Math.min(255, Math.hypot(gx, gy) * 0.9);
          const i = (y * w + x) * 4;
          d[i] = d[i + 1] = d[i + 2] = v;
        }
      }
      mix(d, orig, s);
      break;
    }
    case 'pixelate': {
      const block = Math.max(2, Math.round((Math.max(w, h) / 120) * (0.3 + s * 2.2)));
      for (let y = 0; y < h; y += block) {
        for (let x = 0; x < w; x += block) {
          const cx = Math.min(w - 1, x + (block >> 1));
          const cy = Math.min(h - 1, y + (block >> 1));
          const j = (cy * w + cx) * 4;
          for (let yy = y; yy < Math.min(h, y + block); yy++) {
            for (let xx = x; xx < Math.min(w, x + block); xx++) {
              const i = (yy * w + xx) * 4;
              d[i] = orig[j];
              d[i + 1] = orig[j + 1];
              d[i + 2] = orig[j + 2];
            }
          }
        }
      }
      break;
    }
    case 'posterize': {
      const levels = Math.round(8 - s * 6); // strong = fewer steps
      const step = 255 / (levels - 1);
      for (let i = 0; i < d.length; i += 4) {
        d[i] = Math.round(d[i] / step) * step;
        d[i + 1] = Math.round(d[i + 1] / step) * step;
        d[i + 2] = Math.round(d[i + 2] / step) * step;
      }
      break;
    }
    case 'dither': {
      const levels = Math.round(6 - s * 4); // strong = fewer steps, more grain
      const step = 255 / (levels - 1);
      const buf = new Float32Array(w * h * 3);
      for (let i = 0, j = 0; i < d.length; i += 4, j += 3) {
        buf[j] = d[i];
        buf[j + 1] = d[i + 1];
        buf[j + 2] = d[i + 2];
      }
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const j = (y * w + x) * 3;
          for (let c = 0; c < 3; c++) {
            const old = buf[j + c];
            const nv = Math.min(255, Math.max(0, Math.round(old / step) * step));
            const e = old - nv;
            d[(y * w + x) * 4 + c] = nv;
            if (x + 1 < w) buf[j + 3 + c] += (e * 7) / 16;
            if (y + 1 < h) {
              if (x > 0) buf[j + (w - 1) * 3 + c] += (e * 3) / 16;
              buf[j + w * 3 + c] += (e * 5) / 16;
              if (x + 1 < w) buf[j + (w + 1) * 3 + c] += e / 16;
            }
          }
        }
      }
      break;
    }
    case 'halftone': {
      ctx.putImageData(data, 0, 0);
      const cell = Math.max(3, Math.round((Math.max(w, h) / 140) * (0.4 + s * 2)));
      const src = ctx.getImageData(0, 0, w, h).data;
      ctx.fillStyle = '#fffdf7';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#17161c';
      ctx.beginPath();
      for (let y = 0; y < h; y += cell) {
        for (let x = (y / cell) % 2 ? cell / 2 : 0; x < w; x += cell) {
          const i = (Math.min(h - 1, Math.round(y)) * w + Math.min(w - 1, Math.round(x))) * 4;
          const r = (cell / 2) * Math.sqrt(1 - lum(src[i], src[i + 1], src[i + 2]) / 255) * 1.15;
          if (r < 0.3) continue;
          ctx.moveTo(x + r, y);
          ctx.arc(x, y, r, 0, Math.PI * 2);
        }
      }
      ctx.fill();
      return;
    }
  }
  ctx.putImageData(data, 0, 0);
};
