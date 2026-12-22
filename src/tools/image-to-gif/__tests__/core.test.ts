/*
 * GIF studio core tests: LZW, GIF encode/decode round trips, optimisation, timing and sprite sheets.
 * Run: npm run test:image-to-gif
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Bytes, lzwDecode, lzwEncode } from '../core/lzw';
import { centiseconds, decodeGif, encodeGif } from '../core/gif';
import { crop, detectGrid, easeDurations, foldDuplicates, gridRects, sequence, skipFrames, totalMs } from '../core/timeline';
import type { Dither, Rgba, TimedFrame } from '../core/types';

const rng = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};

/** Joins GIF sub-blocks (what the decoder does internally). */
const unblock = (b: Uint8Array) => {
  const out: number[] = [];
  let p = 1; // skip min code size
  while (p < b.length && b[p]) {
    const n = b[p++];
    for (let i = 0; i < n; i++) out.push(b[p + i]);
    p += n;
  }
  return new Uint8Array(out);
};

test('LZW round trip: noise, runs, every code size, and past the 4096-code table reset', () => {
  const r = rng(1);
  for (const bits of [2, 3, 4, 5, 6, 7, 8]) {
    for (const kind of ['noise', 'runs', 'mixed']) {
      const n = 60000;
      const px = new Uint8Array(n);
      for (let i = 0; i < n; i++) px[i] = kind === 'noise' ? Math.floor(r() * (1 << bits)) : kind === 'runs' ? Math.floor(i / 97) % (1 << bits) : r() < 0.7 ? (i >> 5) % (1 << bits) : Math.floor(r() * (1 << bits));
      const out = new Bytes();
      lzwEncode(px, bits, out);
      const back = lzwDecode(unblock(out.result()), bits, n);
      assert.deepEqual(back, px, `${kind} at ${bits} bits`);
    }
  }
  // single pixel and empty
  const one = new Bytes();
  lzwEncode(new Uint8Array([3]), 2, one);
  assert.deepEqual(lzwDecode(unblock(one.result()), 2, 1), new Uint8Array([3]));
});

/** Frame with flat colour blocks (few colours, so a GIF can store it exactly). */
const blocks = (w: number, h: number, shift: number, alpha = false): TimedFrame => {
  const data = new Uint8ClampedArray(w * h * 4);
  const cols = [[230, 40, 60], [30, 90, 200], [250, 220, 80], [20, 20, 20], [255, 255, 255]];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = cols[(Math.floor((x + shift) / 8) + Math.floor(y / 8)) % cols.length];
      const i = (y * w + x) * 4;
      data.set(c, i);
      data[i + 3] = alpha && (x + y + shift) % 7 === 0 ? 0 : 255;
    }
  return { width: w, height: h, data, duration: 80 };
};
const same = (a: Rgba, b: Rgba) => {
  let bad = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    if (a.data[i + 3] === 0 && b.data[i + 3] === 0) continue;
    if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2] || a.data[i + 3] !== b.data[i + 3]) bad++;
  }
  return bad;
};

test('GIF round trip is exact for few-colour frames, with and without optimisation, global and local palettes', () => {
  const frames = [0, 3, 6, 9, 12].map((s) => blocks(61, 37, s));
  for (const optimize of [false, true])
    for (const palette of ['global', 'local'] as const) {
      const { bytes, stats } = encodeGif(frames, { dither: 'none', optimize, palette, loop: 0 });
      const dec = decodeGif(bytes);
      assert.equal(dec.width, 61);
      assert.equal(dec.height, 37);
      assert.equal(dec.frames.length, 5, `${palette} ${optimize}`);
      dec.frames.forEach((f, i) => assert.equal(same(f, frames[i]), 0, `frame ${i} differs (${palette}, optimize ${optimize})`));
      assert.equal(stats.framesOut, 5);
      assert.equal(dec.loop, 0);
    }
});

test('optimisation stores only what changed and is smaller', () => {
  // a small square moving over a static detailed background
  const W = 120;
  const H = 90;
  const bg = blocks(W, H, 0);
  const frames: TimedFrame[] = [];
  for (let k = 0; k < 8; k++) {
    const f = { ...bg, data: new Uint8ClampedArray(bg.data), duration: 50 };
    for (let y = 30; y < 50; y++) for (let x = 10 + k * 10; x < 30 + k * 10; x++) f.data.set([0, 200, 120, 255], (y * W + x) * 4);
    frames.push(f);
  }
  const plain = encodeGif(frames, { dither: 'none', optimize: false }).bytes.length;
  const opt = encodeGif(frames, { dither: 'none', optimize: true });
  assert.ok(opt.bytes.length < plain * 0.5, `optimised ${opt.bytes.length} vs ${plain}`);
  decodeGif(opt.bytes).frames.forEach((f, i) => assert.equal(same(f, frames[i]), 0, `frame ${i}`));
});

test('identical frames are folded into one, keeping the total time', () => {
  const a = blocks(40, 40, 0);
  const b = blocks(40, 40, 5);
  const frames = [a, { ...a, duration: 120 }, { ...a, duration: 200 }, b];
  const { bytes, stats } = encodeGif(frames, { dither: 'none', optimize: true });
  assert.equal(stats.framesOut, 2);
  assert.equal(stats.merged, 2);
  const dec = decodeGif(bytes);
  assert.equal(dec.frames[0].duration, 400);
  assert.equal(dec.frames[1].duration, 80);
  assert.equal(stats.durationMs, 480);
});

test('transparency survives (GIF transparency is on/off)', () => {
  const frames = [0, 2, 4].map((s) => blocks(33, 21, s, true));
  const dec = decodeGif(encodeGif(frames, { dither: 'none' }).bytes);
  dec.frames.forEach((f, i) => {
    for (let j = 3; j < f.data.length; j += 4) assert.equal(f.data[j] === 0, frames[i].data[j] === 0, `alpha at ${j} frame ${i}`);
    assert.equal(same(f, frames[i]), 0);
  });
});

test('loop counts: forever, once, three times', () => {
  const f = [blocks(8, 8, 0), blocks(8, 8, 1)];
  assert.equal(decodeGif(encodeGif(f, { loop: 0 }).bytes).loop, 0);
  assert.equal(decodeGif(encodeGif(f, { loop: 1 }).bytes).loop, 1);
  assert.equal(decodeGif(encodeGif(f, { loop: 3 }).bytes).loop, 3);
});

test('timing: rounding to 1/100 s does not drift, and tiny delays are lifted to 20 ms', () => {
  const cs = centiseconds(Array(30).fill(1000 / 30));
  assert.equal(cs.reduce((a, b) => a + b, 0), 100);
  assert.ok(cs.every((c) => c === 3 || c === 4));
  assert.deepEqual(centiseconds([5, 5]), [2, 2]);
});

const photo = (w: number, h: number): TimedFrame => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      data[i] = (x / w) * 255;
      data[i + 1] = (y / h) * 255;
      data[i + 2] = 128 + 100 * Math.sin(x / 9) * Math.cos(y / 7);
      data[i + 3] = 255;
    }
  return { width: w, height: h, data, duration: 100 };
};

test('photo-like frames: every dither and palette size decodes close to the original', () => {
  const f = photo(96, 72);
  const meanErr = (a: Rgba, b: Rgba) => {
    let s = 0;
    for (let i = 0; i < a.data.length; i += 4) s += Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]);
    return s / ((a.data.length / 4) * 3);
  };
  const dithers: Dither[] = ['none', 'floyd', 'atkinson', 'sierra', 'bayer4', 'bayer8'];
  for (const d of dithers) {
    const e256 = meanErr(decodeGif(encodeGif([f], { dither: d, colors: 256 }).bytes).frames[0], f);
    const e16 = meanErr(decodeGif(encodeGif([f], { dither: d, colors: 16 }).bytes).frames[0], f);
    assert.ok(e256 < 9, `${d} 256 colours error ${e256.toFixed(1)}`);
    assert.ok(e16 < 28, `${d} 16 colours error ${e16.toFixed(1)}`);
  }
  // fewer colours → smaller file
  const big = encodeGif([f], { colors: 256, dither: 'none' }).bytes.length;
  const small = encodeGif([f], { colors: 8, dither: 'none' }).bytes.length;
  assert.ok(small < big);
});

test('decoder rejects non-GIF data', () => {
  assert.throws(() => decodeGif(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])), /not a GIF/);
});

test('playback order and timing', () => {
  const d = [100, 100, 100, 100];
  assert.deepEqual(sequence(d, { speed: 100, direction: 'forward', easing: 'linear' }).map((s) => s.index), [0, 1, 2, 3]);
  assert.deepEqual(sequence(d, { speed: 100, direction: 'reverse', easing: 'linear' }).map((s) => s.index), [3, 2, 1, 0]);
  assert.deepEqual(sequence(d, { speed: 100, direction: 'pingpong', easing: 'linear' }).map((s) => s.index), [0, 1, 2, 3, 2, 1]);
  assert.equal(totalMs(sequence(d, { speed: 200, direction: 'forward', easing: 'linear' })), 200);
  const eased = easeDurations([100, 100, 100, 100, 100], 'ease-in');
  assert.ok(Math.abs(eased.reduce((a, b) => a + b, 0) - 500) < 0.01, 'easing keeps the total');
  assert.ok(eased[0] > eased[4], 'ease-in holds the first frames longer');
  const out = easeDurations([100, 100, 100, 100, 100], 'ease-out');
  assert.ok(out[0] < out[4]);
});

test('frame skipping and duplicate folding keep the total time', () => {
  const frames = [1, 2, 3, 4, 5, 6, 7].map((k) => ({ k, duration: 10 * k }));
  const kept = skipFrames(frames, 3);
  assert.deepEqual(kept.map((f) => f.k), [1, 4, 7]);
  assert.equal(totalMs(kept), totalMs(frames));
  const a = blocks(20, 20, 0);
  const { frames: folded, removed } = foldDuplicates([a, { ...a }, blocks(20, 20, 4), { ...blocks(20, 20, 4) }], 0.5);
  assert.equal(removed, 2);
  assert.equal(totalMs(folded), 320);
});

test('sprite sheets: grid rectangles, crop and automatic grid detection', () => {
  // 4 × 2 sheet of 20 × 16 cells, sprites inset by 3 px on a transparent background
  const W = 80;
  const H = 32;
  const data = new Uint8ClampedArray(W * H * 4);
  for (let r = 0; r < 2; r++)
    for (let c = 0; c < 4; c++)
      for (let y = 3; y < 13; y++) for (let x = 3; x < 17; x++) data.set([40 * c, 100 * r, 200, 255], ((r * 16 + y) * W + c * 20 + x) * 4);
  const sheet = { width: W, height: H, data };
  const rects = gridRects(W, H, { cols: 4, rows: 2, frameW: 0, frameH: 0, margin: 0, spacing: 0, count: 0 });
  assert.equal(rects.length, 8);
  assert.deepEqual(rects[5], { x: 20, y: 16, w: 20, h: 16 });
  assert.equal(gridRects(W, H, { cols: 4, rows: 2, frameW: 0, frameH: 0, margin: 0, spacing: 0, count: 6 }).length, 6);
  const cell = crop(sheet, rects[6]);
  assert.equal(cell.width, 20);
  assert.deepEqual([...cell.data.subarray((5 * 20 + 5) * 4, (5 * 20 + 5) * 4 + 4)], [80, 100, 200, 255]);
  assert.deepEqual(detectGrid(sheet), { cols: 4, rows: 2, margin: 0, spacing: 0 });
  // margins and spacing
  const r2 = gridRects(100, 50, { cols: 3, rows: 2, frameW: 0, frameH: 0, margin: 5, spacing: 4, count: 0 });
  assert.deepEqual(r2[4], { x: 5 + 27 + 4, y: 5 + 18 + 4, w: 27, h: 18 });
});
