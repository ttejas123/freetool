/*
 * GIF-flavoured LZW (variable code size, 12-bit maximum, clear and end codes), written for this
 * tool so the encoder and decoder need no third-party code.
 */

/** Growable byte buffer. */
export class Bytes {
  buf = new Uint8Array(1 << 16);
  len = 0;
  private grow(n: number) {
    if (this.len + n <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.len + n) size *= 2;
    const next = new Uint8Array(size);
    next.set(this.buf.subarray(0, this.len));
    this.buf = next;
  }
  byte(b: number) {
    this.grow(1);
    this.buf[this.len++] = b;
  }
  u16(v: number) {
    this.byte(v & 255);
    this.byte((v >> 8) & 255);
  }
  bytes(a: ArrayLike<number>) {
    this.grow(a.length);
    this.buf.set(a, this.len);
    this.len += a.length;
  }
  ascii(s: string) {
    for (let i = 0; i < s.length; i++) this.byte(s.charCodeAt(i));
  }
  result() {
    return this.buf.slice(0, this.len);
  }
}

const HSIZE = 5003; // prime, ~80 % load for 4096 codes
const MAX_CODES = 4096;

/** Writes the LZW minimum code size byte and the compressed data as 255-byte sub-blocks. */
export const lzwEncode = (pixels: Uint8Array, minCodeSize: number, out: Bytes) => {
  out.byte(minCodeSize);
  const clear = 1 << minCodeSize;
  const eoi = clear + 1;
  const htab = new Int32Array(HSIZE).fill(-1);
  const codetab = new Int32Array(HSIZE);
  let nBits = minCodeSize + 1;
  let maxcode = (1 << nBits) - 1;
  let free = clear + 2;
  let clearFlag = false;

  // bit packer + sub-block writer
  let cur = 0;
  let curBits = 0;
  const block = new Uint8Array(255);
  let blen = 0;
  const flushBlock = () => {
    if (!blen) return;
    out.byte(blen);
    out.bytes(block.subarray(0, blen));
    blen = 0;
  };
  const put = (b: number) => {
    block[blen++] = b;
    if (blen === 255) flushBlock();
  };
  const output = (code: number) => {
    cur |= code << curBits;
    curBits += nBits;
    while (curBits >= 8) {
      put(cur & 255);
      cur >>>= 8;
      curBits -= 8;
    }
    // grow the code size after the code that filled the current size has been written
    if (free > maxcode || clearFlag) {
      if (clearFlag) {
        nBits = minCodeSize + 1;
        maxcode = (1 << nBits) - 1;
        clearFlag = false;
      } else {
        nBits++;
        maxcode = nBits === 12 ? MAX_CODES : (1 << nBits) - 1;
      }
    }
    if (code === eoi) {
      while (curBits > 0) {
        put(cur & 255);
        cur >>>= 8;
        curBits -= 8;
      }
      flushBlock();
    }
  };

  output(clear);
  if (!pixels.length) {
    output(eoi);
    out.byte(0);
    return;
  }
  let ent = pixels[0];
  for (let i = 1; i < pixels.length; i++) {
    const c = pixels[i];
    const fcode = (c << 12) + ent;
    let h = ((c << 4) ^ ent) % HSIZE;
    if (htab[h] === fcode) {
      ent = codetab[h];
      continue;
    }
    let found = false;
    if (htab[h] >= 0) {
      const disp = h === 0 ? 1 : HSIZE - h;
      do {
        h -= disp;
        if (h < 0) h += HSIZE;
        if (htab[h] === fcode) {
          ent = codetab[h];
          found = true;
          break;
        }
      } while (htab[h] >= 0);
    }
    if (found) continue;
    output(ent);
    ent = c;
    if (free < MAX_CODES) {
      codetab[h] = free++;
      htab[h] = fcode;
    } else {
      htab.fill(-1);
      free = clear + 2;
      clearFlag = true;
      output(clear);
    }
  }
  output(ent);
  output(eoi);
  out.byte(0); // block terminator
};

/** Decodes LZW data (sub-blocks already joined) into `count` palette indices. */
export const lzwDecode = (data: Uint8Array, minCodeSize: number, count: number): Uint8Array => {
  const out = new Uint8Array(count);
  const clear = 1 << minCodeSize;
  const eoi = clear + 1;
  const prefix = new Int16Array(MAX_CODES);
  const suffix = new Uint8Array(MAX_CODES);
  const first = new Uint8Array(MAX_CODES);
  const len = new Uint16Array(MAX_CODES);
  for (let i = 0; i < clear; i++) {
    prefix[i] = -1;
    suffix[i] = i;
    first[i] = i;
    len[i] = 1;
  }
  let size = minCodeSize + 1;
  let mask = (1 << size) - 1;
  let next = clear + 2;
  let prev = -1;
  let bits = 0;
  let acc = 0;
  let pos = 0;
  let o = 0;
  for (let i = 0; i < data.length && o < count; ) {
    while (bits < size && i < data.length) {
      acc |= data[i++] << bits;
      bits += 8;
    }
    if (bits < size) break;
    const code = acc & mask;
    acc >>>= size;
    bits -= size;
    if (code === clear) {
      size = minCodeSize + 1;
      mask = (1 << size) - 1;
      next = clear + 2;
      prev = -1;
      continue;
    }
    if (code === eoi) break;
    let c = code;
    if (prev === -1) {
      if (c >= clear) break; // corrupt
      out[o++] = c;
      prev = c;
      continue;
    }
    let firstByte: number;
    if (c < next) firstByte = first[c];
    else if (c === next) firstByte = first[prev];
    else break; // corrupt stream: stop with what we have
    if (next < MAX_CODES) {
      prefix[next] = prev;
      suffix[next] = firstByte;
      first[next] = first[prev];
      len[next] = len[prev] + 1;
      next++;
      if (next > mask && size < 12) {
        size++;
        mask = (1 << size) - 1;
      }
    }
    // write the string for c, back to front
    const L = len[c];
    pos = o + L - 1;
    if (pos >= count) {
      // clip the tail of an over-long final string
      let k = c;
      let p = o + L - 1;
      while (k >= 0) {
        if (p < count) out[p] = suffix[k];
        p--;
        k = prefix[k];
      }
      o = count;
      break;
    }
    while (c >= 0) {
      out[pos--] = suffix[c];
      c = prefix[c];
    }
    o += L;
    prev = code;
  }
  return out;
};
