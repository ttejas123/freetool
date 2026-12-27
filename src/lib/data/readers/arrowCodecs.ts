/*
 * Decoders for compressed Arrow IPC buffers (LZ4 frame and Zstandard, what pyarrow, pandas and
 * Polars write for Feather by default). Output is capped so a small file cannot expand without end.
 */
import { CompressionType, compressionRegistry } from 'apache-arrow';
import { Decompress } from 'fzstd';
import { LimitError } from '../limits';

let budget = Infinity;
const spend = (n: number) => {
  budget -= n;
  if (budget < 0) throw new LimitError('This file expands to more data than this device can safely hold. Save it uncompressed, or split it.');
};

/** Growable byte buffer. */
class Out {
  buf = new Uint8Array(1 << 16);
  len = 0;
  need(n: number) {
    spend(n);
    if (this.len + n <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.len + n) size *= 2;
    const next = new Uint8Array(size);
    next.set(this.buf.subarray(0, this.len));
    this.buf = next;
  }
  done = () => this.buf.slice(0, this.len);
}

const bad = () => new Error('the compressed data is damaged');

/** One LZ4 block; matches may reach back into earlier blocks (linked blocks). */
const lz4Block = (src: Uint8Array, out: Out) => {
  let i = 0;
  while (i < src.length) {
    const token = src[i++];
    let lit = token >> 4;
    if (lit === 15) {
      let b;
      do {
        if (i >= src.length) throw bad();
        lit += b = src[i++];
      } while (b === 255);
    }
    if (i + lit > src.length) throw bad();
    out.need(lit);
    out.buf.set(src.subarray(i, i + lit), out.len);
    out.len += lit;
    i += lit;
    if (i >= src.length) return; // the last sequence has no match
    if (i + 2 > src.length) throw bad();
    const offset = src[i++] | (src[i++] << 8);
    if (!offset || offset > out.len) throw bad();
    let m = (token & 15) + 4;
    if ((token & 15) === 15) {
      let b;
      do {
        if (i >= src.length) throw bad();
        m += b = src[i++];
      } while (b === 255);
    }
    out.need(m);
    const buf = out.buf;
    let from = out.len - offset;
    for (let k = 0; k < m; k++) buf[out.len++] = buf[from++];
  }
};

/** LZ4 frame format (magic 0x184D2204); several frames may follow each other. */
export const lz4Frame = (src: Uint8Array): Uint8Array => {
  const out = new Out();
  let i = 0;
  const u32 = (at: number) => {
    if (at + 4 > src.length) throw bad();
    return (src[at] | (src[at + 1] << 8) | (src[at + 2] << 16) | (src[at + 3] << 24)) >>> 0;
  };
  while (i < src.length) {
    const magic = u32(i);
    if (magic >= 0x184d2a50 && magic <= 0x184d2a5f) {
      i += 8 + u32(i + 4); // skippable frame
      continue;
    }
    if (magic !== 0x184d2204) throw bad();
    const flg = src[i + 4];
    if (flg >> 6 !== 1) throw bad();
    i += 6 + (flg & 8 ? 8 : 0) + (flg & 1 ? 4 : 0) + 1; // FLG, BD, content size, dictionary id, header checksum
    if (flg & 1) throw new Error('LZ4 dictionaries are not supported');
    for (;;) {
      const size = u32(i);
      i += 4;
      if (size === 0) break;
      const n = size & 0x7fffffff;
      if (i + n > src.length) throw bad();
      const block = src.subarray(i, i + n);
      if (size & 0x80000000) {
        out.need(n);
        out.buf.set(block, out.len);
        out.len += n;
      } else lz4Block(block, out);
      i += n + (flg & 16 ? 4 : 0);
    }
    if (flg & 4) i += 4;
  }
  return out.done();
};

const zstd = (src: Uint8Array): Uint8Array => {
  const parts: Uint8Array[] = [];
  let total = 0;
  const d = new Decompress((chunk) => {
    spend(chunk.length);
    parts.push(chunk);
    total += chunk.length;
  });
  d.push(src, true);
  if (parts.length === 1) return parts[0];
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};

let registered = false;

/** Runs `fn` with the Arrow codecs available and at most `maxBytes` of decompressed output. */
export const withArrowCodecs = <R>(maxBytes: number, fn: () => R): R => {
  if (!registered) {
    compressionRegistry.set(CompressionType.LZ4_FRAME, { decode: lz4Frame });
    compressionRegistry.set(CompressionType.ZSTD, { decode: zstd });
    registered = true;
  }
  budget = maxBytes;
  try {
    return fn();
  } finally {
    budget = Infinity;
  }
};
