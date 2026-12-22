/*
 * GIF89a encoder and decoder written for this tool (no third-party code).
 *
 * Encoder: global or per-frame palettes, dithering, binary transparency, loop count, and
 * optimisation that stores only the changed rectangle of each frame (unchanged pixels inside it
 * become transparent). Frames that change nothing are folded into the previous frame's duration,
 * so timing is kept exactly. Delays are rounded to GIF's 1/100 s against a running total, so the
 * overall length does not drift.
 *
 * Decoder: all disposal methods, interlacing, local palettes and transparency, producing full
 * RGBA frames with their durations, the way browsers play them.
 */
import { Bytes, lzwDecode, lzwEncode } from './lzw';
import { Histogram, buildPalette, mapPixels, type Palette } from './quantize';
import { DEFAULT_GIF, type GifOptions, type Rgba, type TimedFrame } from './types';

export interface EncodeStats {
  bytes: number;
  framesIn: number;
  framesOut: number;
  /** Frames folded into the previous one because nothing changed. */
  merged: number;
  colours: number;
  transparent: boolean;
  durationMs: number;
}

const bitsFor = (n: number) => Math.max(1, Math.ceil(Math.log2(Math.max(2, n))));

/** Smallest frame size browsers respect; anything shorter is played at 100 ms. */
export const MIN_DELAY_MS = 20;

/** Rounds durations to centiseconds without drift (and never below 2 cs). */
export const centiseconds = (durations: number[]) => {
  const out: number[] = [];
  let t = 0;
  let prev = 0;
  for (const d of durations) {
    t += Math.max(MIN_DELAY_MS, d);
    const end = Math.round(t / 10);
    out.push(Math.max(2, end - prev));
    prev = prev + out[out.length - 1];
  }
  return out;
};

interface Planned {
  x: number;
  y: number;
  w: number;
  h: number;
  indices: Uint8Array;
  palette: Palette | null; // null = global
  transparent: number; // -1 = none
  duration: number;
}

export const encodeGif = (frames: TimedFrame[], options: Partial<GifOptions> = {}, onProgress?: (done: number, total: number) => void): { bytes: Uint8Array; stats: EncodeStats } => {
  const o = { ...DEFAULT_GIF, ...options };
  if (!frames.length) throw new Error('No frames to encode.');
  const W = frames[0].width;
  const H = frames[0].height;
  for (const f of frames) if (f.width !== W || f.height !== H) throw new Error('All frames must be the same size.');
  const colours = Math.max(2, Math.min(256, Math.round(o.colors)));

  // does any frame use transparency?
  let hasAlpha = false;
  for (const f of frames) {
    for (let i = 3; i < f.data.length; i += 4)
      if (f.data[i] < o.alphaThreshold) {
        hasAlpha = true;
        break;
      }
    if (hasAlpha) break;
  }
  // a transparent slot is needed for real transparency, or for the "unchanged pixel" trick
  const optimize = o.optimize && !hasAlpha;
  const reserve = hasAlpha || optimize ? 1 : 0;

  let globalPal: Palette | null = null;
  if (o.palette === 'global') {
    const hist = new Histogram();
    const total = W * H * frames.length;
    const step = Math.max(1, Math.floor(total / 4e6));
    for (const f of frames) hist.add(f, o.alphaThreshold, step);
    globalPal = buildPalette(hist, colours - reserve);
  }

  // pass 1: map, find changed regions, fold unchanged frames
  const planned: Planned[] = [];
  const shown = new Uint8Array(W * H * 3); // what the screen shows after the last planned frame
  let merged = 0;
  for (let fi = 0; fi < frames.length; fi++) {
    const f = frames[fi];
    const pal = globalPal ?? buildPalette(new Histogram().add(f, o.alphaThreshold), colours - reserve);
    const nColours = pal.length / 3;
    const tIdx = reserve ? nColours : -1;
    const idx = mapPixels(f, pal, o.dither, o.ditherStrength, o.alphaThreshold, hasAlpha ? tIdx : -1);

    if (optimize && planned.length) {
      // changed rectangle, comparing the colours that will be shown
      let x0 = W;
      let y0 = H;
      let x1 = -1;
      let y1 = -1;
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const j = y * W + x;
          const p = idx[j] * 3;
          if (pal[p] !== shown[j * 3] || pal[p + 1] !== shown[j * 3 + 1] || pal[p + 2] !== shown[j * 3 + 2]) {
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          }
        }
      if (x1 < 0) {
        planned[planned.length - 1].duration += f.duration;
        merged++;
        onProgress?.(fi + 1, frames.length);
        continue;
      }
      const w = x1 - x0 + 1;
      const h = y1 - y0 + 1;
      const crop = new Uint8Array(w * h);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const j = (y + y0) * W + (x + x0);
          const p = idx[j] * 3;
          const same = pal[p] === shown[j * 3] && pal[p + 1] === shown[j * 3 + 1] && pal[p + 2] === shown[j * 3 + 2];
          crop[y * w + x] = same ? tIdx : idx[j];
          if (!same) {
            shown[j * 3] = pal[p];
            shown[j * 3 + 1] = pal[p + 1];
            shown[j * 3 + 2] = pal[p + 2];
          }
        }
      planned.push({ x: x0, y: y0, w, h, indices: crop, palette: globalPal ? null : pal, transparent: tIdx, duration: f.duration });
    } else {
      if (optimize)
        for (let j = 0; j < W * H; j++) {
          const p = idx[j] * 3;
          shown[j * 3] = pal[p];
          shown[j * 3 + 1] = pal[p + 1];
          shown[j * 3 + 2] = pal[p + 2];
        }
      planned.push({ x: 0, y: 0, w: W, h: H, indices: idx, palette: globalPal ? null : pal, transparent: hasAlpha ? tIdx : -1, duration: f.duration });
    }
    onProgress?.(fi + 1, frames.length);
  }

  // pass 2: write the file
  const out = new Bytes();
  out.ascii('GIF89a');
  out.u16(W);
  out.u16(H);
  const writeTable = (pal: Palette, bits: number) => {
    const table = new Uint8Array((1 << bits) * 3);
    table.set(pal);
    out.bytes(table);
  };
  if (globalPal) {
    const bits = bitsFor(globalPal.length / 3 + reserve);
    out.byte(0x80 | (7 << 4) | (bits - 1));
    out.byte(0);
    out.byte(0);
    writeTable(globalPal, bits);
  } else {
    out.byte(0);
    out.byte(0);
    out.byte(0);
  }
  if (o.loop !== 1) {
    out.bytes([0x21, 0xff, 0x0b]);
    out.ascii('NETSCAPE2.0');
    out.bytes([0x03, 0x01]);
    out.u16(o.loop === 0 ? 0 : Math.min(65535, o.loop - 1));
    out.byte(0);
  }
  const delays = centiseconds(planned.map((p) => p.duration));
  planned.forEach((p, i) => {
    const pal = p.palette ?? globalPal!;
    const bits = bitsFor(pal.length / 3 + reserve);
    // graphic control: disposal 1 (keep) when optimising, 2 (clear) for transparent animations
    out.bytes([0x21, 0xf9, 0x04, ((hasAlpha ? 2 : 1) << 2) | (p.transparent >= 0 ? 1 : 0)]);
    out.u16(delays[i]);
    out.byte(p.transparent >= 0 ? p.transparent : 0);
    out.byte(0);
    out.byte(0x2c);
    out.u16(p.x);
    out.u16(p.y);
    out.u16(p.w);
    out.u16(p.h);
    if (p.palette) {
      out.byte(0x80 | (bits - 1));
      writeTable(p.palette, bits);
    } else out.byte(0);
    lzwEncode(p.indices, Math.max(2, bits), out);
  });
  out.byte(0x3b);
  const bytes = out.result();
  return {
    bytes,
    stats: {
      bytes: bytes.length,
      framesIn: frames.length,
      framesOut: planned.length,
      merged,
      colours: globalPal ? globalPal.length / 3 : Math.max(...planned.map((p) => (p.palette?.length ?? 0) / 3)),
      transparent: hasAlpha,
      durationMs: delays.reduce((a, b) => a + b, 0) * 10,
    },
  };
};

/* ---------- decoder ---------- */

export interface DecodedGif {
  width: number;
  height: number;
  loop: number; // 0 = forever, n = plays n times
  frames: TimedFrame[];
}

export const decodeGif = (buf: Uint8Array, maxFrames = 2000): DecodedGif => {
  let p = 0;
  const u8 = () => buf[p++];
  const u16 = () => {
    const v = buf[p] | (buf[p + 1] << 8);
    p += 2;
    return v;
  };
  const sig = String.fromCharCode(...buf.subarray(0, 6));
  if (sig !== 'GIF89a' && sig !== 'GIF87a') throw new Error('This is not a GIF file.');
  p = 6;
  const W = u16();
  const H = u16();
  if (!W || !H || W * H > 64e6) throw new Error('This GIF has an unsupported size.');
  const flags = u8();
  p += 2; // background colour index, pixel aspect
  let gct: Uint8Array | null = null;
  if (flags & 0x80) {
    const n = 1 << ((flags & 7) + 1);
    gct = buf.subarray(p, p + n * 3);
    p += n * 3;
  }
  const canvas = new Uint8ClampedArray(W * H * 4); // starts transparent
  const frames: TimedFrame[] = [];
  let loop = 1;
  let delay = 0;
  let transparent = -1;
  let disposal = 0;
  const subBlocks = () => {
    const parts: Uint8Array[] = [];
    let total = 0;
    while (p < buf.length) {
      const n = buf[p++];
      if (!n) break;
      parts.push(buf.subarray(p, p + n));
      total += n;
      p += n;
    }
    const all = new Uint8Array(total);
    let o = 0;
    for (const q of parts) {
      all.set(q, o);
      o += q.length;
    }
    return all;
  };
  while (p < buf.length && frames.length < maxFrames) {
    const b = u8();
    if (b === 0x3b) break;
    if (b === 0x21) {
      const label = u8();
      if (label === 0xf9) {
        u8(); // size 4
        const pk = u8();
        disposal = (pk >> 2) & 7;
        delay = u16();
        const ti = u8();
        transparent = pk & 1 ? ti : -1;
        u8();
      } else if (label === 0xff) {
        // identifier (11 bytes) followed by data; NETSCAPE2.0 data is [1, count lo, count hi]
        const ext = subBlocks();
        const name = String.fromCharCode(...ext.subarray(0, 11));
        if ((name === 'NETSCAPE2.0' || name === 'ANIMEXTS1.0') && ext[11] === 1) {
          const n = ext[12] | (ext[13] << 8);
          loop = n === 0 ? 0 : n + 1;
        }
      } else subBlocks();
      continue;
    }
    if (b !== 0x2c) break; // unknown block: stop with what we have
    const fx = u16();
    const fy = u16();
    const fw = u16();
    const fh = u16();
    const ff = u8();
    let table = gct;
    if (ff & 0x80) {
      const n = 1 << ((ff & 7) + 1);
      table = buf.subarray(p, p + n * 3);
      p += n * 3;
    }
    const minCode = u8();
    const data = subBlocks();
    const idx = lzwDecode(data, minCode, fw * fh);
    const saved = disposal === 3 ? canvas.slice() : null;
    // interlaced rows come in four passes
    const rows: number[] = [];
    if (ff & 0x40) {
      for (const [start, stepY] of [[0, 8], [4, 8], [2, 4], [1, 2]]) for (let y = start; y < fh; y += stepY) rows.push(y);
    } else for (let y = 0; y < fh; y++) rows.push(y);
    if (table)
      for (let r = 0; r < fh; r++) {
        const y = rows[r] + fy;
        if (y >= H) continue;
        for (let x = 0; x < fw; x++) {
          const cx = x + fx;
          if (cx >= W) continue;
          const c = idx[r * fw + x];
          if (c === transparent || c * 3 >= table.length) continue;
          const o = (y * W + cx) * 4;
          canvas[o] = table[c * 3];
          canvas[o + 1] = table[c * 3 + 1];
          canvas[o + 2] = table[c * 3 + 2];
          canvas[o + 3] = 255;
        }
      }
    // browsers play 0–1 cs delays at 100 ms
    frames.push({ width: W, height: H, data: canvas.slice(), duration: delay <= 1 ? 100 : delay * 10 });
    if (disposal === 2) {
      for (let y = fy; y < Math.min(H, fy + fh); y++) canvas.fill(0, (y * W + fx) * 4, (y * W + Math.min(W, fx + fw)) * 4);
    } else if (disposal === 3 && saved) canvas.set(saved);
    delay = 0;
    transparent = -1;
    disposal = 0;
  }
  if (!frames.length) throw new Error('This GIF has no frames.');
  return { width: W, height: H, loop, frames };
};

/** Same as encodeGif but for one still image (used for sizes in tests and previews). */
export const encodeStill = (img: Rgba, options: Partial<GifOptions> = {}) => encodeGif([{ ...img, duration: 100 }], { ...options, loop: 1 }).bytes;
