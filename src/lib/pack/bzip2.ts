/*
 * bzip2, written for this tool from the published format (no GPL code; compressjs is GPL and the
 * WebAssembly builds need the output size in advance). Compatible with the reference `bzip2`
 * command both ways: tests round-trip through it.
 *
 * Compress: initial run-length coding, Burrows–Wheeler transform (cyclic prefix doubling),
 * move-to-front with zero-run coding, 2–6 Huffman tables refined over four passes, big-endian
 * CRC-32 per block and for the stream. Decompress: the same in reverse, every length and table
 * checked, CRCs verified, output capped by the caller's limit. Concatenated streams are read.
 * Old "randomised" blocks (bzip2 0.9.0 and earlier) are refused with a clear message.
 */
import { PackError, PackLimitError } from './limits';

/* ---------------- CRC (big-endian, poly 0x04c11db7) ---------------- */

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i << 24;
    for (let k = 0; k < 8; k++) c = c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1;
    t[i] = c >>> 0;
  }
  return t;
})();
const crcUpdate = (crc: number, b: number) => ((crc << 8) ^ CRC[((crc >>> 24) ^ b) & 0xff]) >>> 0;

/* ---------------- bit IO ---------------- */

class BitWriter {
  buf: Uint8Array;
  pos = 0;
  acc = 0;
  n = 0;
  constructor(size: number) {
    this.buf = new Uint8Array(Math.max(1024, size));
  }
  private grow() {
    const b = new Uint8Array(this.buf.length * 2);
    b.set(this.buf);
    this.buf = b;
  }
  bits(count: number, value: number) {
    // count ≤ 24 per call
    this.acc = (this.acc << count) | (value & ((1 << count) - 1));
    this.n += count;
    while (this.n >= 8) {
      if (this.pos >= this.buf.length) this.grow();
      this.n -= 8;
      this.buf[this.pos++] = (this.acc >>> this.n) & 0xff;
    }
    this.acc &= (1 << this.n) - 1;
  }
  u32(v: number) {
    this.bits(16, (v >>> 16) & 0xffff);
    this.bits(16, v & 0xffff);
  }
  finish(): Uint8Array {
    if (this.n > 0) this.bits(8 - this.n, 0);
    return this.buf.subarray(0, this.pos);
  }
}

class BitReader {
  pos = 0;
  acc = 0;
  n = 0;
  constructor(private buf: Uint8Array) {}
  bits(count: number): number {
    while (this.n < count) {
      if (this.pos >= this.buf.length) throw new PackError('The bzip2 data ends too early (it may be cut off).');
      this.acc = ((this.acc << 8) | this.buf[this.pos++]) >>> 0;
      this.n += 8;
    }
    this.n -= count;
    return (this.acc >>> this.n) & ((1 << count) - 1);
  }
  bit() {
    return this.bits(1);
  }
  u32() {
    return ((this.bits(16) << 16) | this.bits(16)) >>> 0;
  }
  atEnd() {
    return this.pos >= this.buf.length;
  }
  alignToByte() {
    this.n -= this.n % 8;
  }
}

/* ---------------- Huffman ---------------- */

/** Code lengths for `freq`, none longer than `maxLen` (frequencies are flattened until they fit, as bzip2 does). */
const huffLengths = (freq: number[], maxLen: number): number[] => {
  const n = freq.length;
  const w = freq.map((f) => Math.max(1, f));
  for (;;) {
    // simple O(n²) merge is fine for ≤ 258 symbols
    type Node = { w: number; d: number; kids?: [Node, Node]; sym?: number };
    let nodes: Node[] = w.map((x, i) => ({ w: x, d: 0, sym: i }));
    while (nodes.length > 1) {
      nodes.sort((a, b) => a.w - b.w || a.d - b.d);
      const [a, b] = nodes;
      nodes = [{ w: a.w + b.w, d: Math.max(a.d, b.d) + 1, kids: [a, b] }, ...nodes.slice(2)];
    }
    const len = new Array<number>(n).fill(0);
    const walk = (x: Node, depth: number) => {
      if (x.kids) {
        walk(x.kids[0], depth + 1);
        walk(x.kids[1], depth + 1);
      } else len[x.sym!] = Math.max(1, depth);
    };
    walk(nodes[0], 0);
    if (Math.max(...len) <= maxLen) return len;
    for (let i = 0; i < n; i++) w[i] = 1 + (w[i] >> 1);
  }
};

/** Canonical codes in bzip2's order: by length, then symbol. */
const huffCodes = (len: number[]): number[] => {
  const codes = new Array<number>(len.length).fill(0);
  let code = 0;
  const maxL = Math.max(...len);
  for (let l = 1; l <= maxL; l++) {
    for (let s = 0; s < len.length; s++) if (len[s] === l) codes[s] = code++;
    code <<= 1;
  }
  return codes;
};

interface Decoder {
  limit: Int32Array;
  base: Int32Array;
  perm: Int32Array;
  minLen: number;
  maxLen: number;
}

const makeDecoder = (len: number[]): Decoder => {
  const minLen = Math.min(...len);
  const maxLen = Math.max(...len);
  const perm = new Int32Array(len.length);
  let pp = 0;
  for (let l = minLen; l <= maxLen; l++) for (let s = 0; s < len.length; s++) if (len[s] === l) perm[pp++] = s;
  const count = new Int32Array(maxLen + 2);
  for (const l of len) count[l]++;
  const limit = new Int32Array(maxLen + 2);
  const base = new Int32Array(maxLen + 2);
  let code = 0;
  let idx = 0;
  for (let l = minLen; l <= maxLen; l++) {
    base[l] = idx - code; // perm index = code + base[l]
    code += count[l];
    idx += count[l];
    limit[l] = code - 1;
    code <<= 1;
  }
  return { limit, base, perm, minLen, maxLen };
};

const decodeSym = (r: BitReader, d: Decoder): number => {
  let l = d.minLen;
  let code = r.bits(l);
  while (l <= d.maxLen) {
    if (code <= d.limit[l]) return d.perm[code + d.base[l]];
    code = (code << 1) | r.bit();
    l++;
  }
  throw new PackError('The bzip2 data is damaged (an impossible Huffman code).');
};

/* ---------------- Burrows–Wheeler ---------------- */

/** Sorted order of the cyclic rotations of `s` (prefix doubling with counting sorts). */
const sortRotations = (s: Uint8Array): Int32Array => {
  const n = s.length;
  const sa = new Int32Array(n);
  let rank = new Int32Array(n);
  let tmp = new Int32Array(n);
  // first pass: by byte
  const cnt = new Int32Array(Math.max(256, n) + 1);
  for (let i = 0; i < n; i++) cnt[s[i]]++;
  for (let i = 1; i < 256; i++) cnt[i] += cnt[i - 1];
  for (let i = n - 1; i >= 0; i--) sa[--cnt[s[i]]] = i;
  rank[sa[0]] = 0;
  let classes = 1;
  for (let i = 1; i < n; i++) {
    if (s[sa[i]] !== s[sa[i - 1]]) classes++;
    rank[sa[i]] = classes - 1;
  }
  let sa2 = new Int32Array(n);
  for (let k = 1; k < n && classes < n; k <<= 1) {
    // order by second key: rotation starting k earlier
    for (let i = 0; i < n; i++) {
      let p = sa[i] - k;
      if (p < 0) p += n;
      sa2[i] = p;
    }
    cnt.fill(0, 0, classes + 1);
    for (let i = 0; i < n; i++) cnt[rank[sa2[i]]]++;
    for (let i = 1; i < classes; i++) cnt[i] += cnt[i - 1];
    for (let i = n - 1; i >= 0; i--) sa[--cnt[rank[sa2[i]]]] = sa2[i];
    tmp[sa[0]] = 0;
    classes = 1;
    for (let i = 1; i < n; i++) {
      const a = sa[i];
      const b = sa[i - 1];
      let a2 = a + k;
      if (a2 >= n) a2 -= n;
      let b2 = b + k;
      if (b2 >= n) b2 -= n;
      if (rank[a] !== rank[b] || rank[a2] !== rank[b2]) classes++;
      tmp[a] = classes - 1;
    }
    [rank, tmp] = [tmp, rank];
  }
  sa2 = sa;
  return sa2;
};

/* ---------------- compress ---------------- */

const GROUP = 50;

const writeBlock = (w: BitWriter, block: Uint8Array, crc: number) => {
  const n = block.length;
  const sa = sortRotations(block);
  let origPtr = 0;
  const bwt = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const p = sa[i];
    if (p === 0) origPtr = i;
    bwt[i] = block[p === 0 ? n - 1 : p - 1];
  }

  // symbols in use
  const inUse = new Array<boolean>(256).fill(false);
  for (let i = 0; i < n; i++) inUse[bwt[i]] = true;
  const unseqToSeq = new Int32Array(256);
  let nInUse = 0;
  for (let i = 0; i < 256; i++) if (inUse[i]) unseqToSeq[i] = nInUse++;
  const alpha = nInUse + 2;
  const EOB = alpha - 1;

  // MTF + zero runs (RUNA = 0, RUNB = 1)
  const mtf = new Int32Array(nInUse);
  for (let i = 0; i < nInUse; i++) mtf[i] = i;
  const syms: number[] = [];
  let zeros = 0;
  const flushZeros = () => {
    // bijective base-2: digits RUNA (1) and RUNB (2)
    let z = zeros;
    while (z > 0) {
      if (z & 1) {
        syms.push(0);
        z = (z - 1) >> 1;
      } else {
        syms.push(1);
        z = (z - 2) >> 1;
      }
    }
    zeros = 0;
  };
  for (let i = 0; i < n; i++) {
    const v = unseqToSeq[bwt[i]];
    let j = 0;
    while (mtf[j] !== v) j++;
    if (j === 0) {
      zeros++;
      continue;
    }
    if (zeros) flushZeros();
    for (let k = j; k > 0; k--) mtf[k] = mtf[k - 1];
    mtf[0] = v;
    syms.push(j + 1);
  }
  if (zeros) flushZeros();
  syms.push(EOB);

  // Huffman tables
  const nGroups = syms.length < 200 ? 2 : syms.length < 600 ? 3 : syms.length < 1200 ? 4 : syms.length < 2400 ? 5 : 6;
  const nSel = Math.ceil(syms.length / GROUP);
  const total = new Array<number>(alpha).fill(0);
  for (const s of syms) total[s]++;
  // initial tables: split the alphabet into ranges of similar total frequency
  let lens: number[][] = [];
  {
    let remaining = syms.length;
    let start = 0;
    for (let g = nGroups; g > 0; g--) {
      const target = remaining / g;
      let end = start;
      let acc = 0;
      while (end < alpha && (acc < target || end === start)) acc += total[end++];
      if (g === 1) end = alpha;
      lens.push(Array.from({ length: alpha }, (_, s) => (s >= start && s < end ? 0 : 15)));
      remaining -= acc;
      start = end;
    }
  }
  const selectors = new Uint8Array(nSel);
  for (let iter = 0; iter < 4; iter++) {
    const freqs = Array.from({ length: nGroups }, () => new Array<number>(alpha).fill(0));
    for (let sel = 0; sel < nSel; sel++) {
      const from = sel * GROUP;
      const to = Math.min(from + GROUP, syms.length);
      let best = 0;
      let bestCost = Infinity;
      for (let g = 0; g < nGroups; g++) {
        let cost = 0;
        const L = lens[g];
        for (let i = from; i < to; i++) cost += L[syms[i]];
        if (cost < bestCost) {
          bestCost = cost;
          best = g;
        }
      }
      selectors[sel] = best;
      for (let i = from; i < to; i++) freqs[best][syms[i]]++;
    }
    lens = freqs.map((f) => huffLengths(f, 17));
  }
  const codes = lens.map(huffCodes);

  // header
  w.bits(24, 0x314159);
  w.bits(24, 0x265359);
  w.u32(crc);
  w.bits(1, 0); // not randomised
  w.bits(24, origPtr);
  // symbol map
  let used16 = 0;
  for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) if (inUse[i * 16 + j]) used16 |= 1 << (15 - i);
  w.bits(16, used16);
  for (let i = 0; i < 16; i++) {
    if (!(used16 & (1 << (15 - i)))) continue;
    let m = 0;
    for (let j = 0; j < 16; j++) if (inUse[i * 16 + j]) m |= 1 << (15 - j);
    w.bits(16, m);
  }
  w.bits(3, nGroups);
  w.bits(15, nSel);
  // selectors, MTF + unary
  const selMtf = Array.from({ length: nGroups }, (_, i) => i);
  for (let i = 0; i < nSel; i++) {
    const v = selectors[i];
    let j = 0;
    while (selMtf[j] !== v) j++;
    for (let k = j; k > 0; k--) selMtf[k] = selMtf[k - 1];
    selMtf[0] = v;
    for (let k = 0; k < j; k++) w.bits(1, 1);
    w.bits(1, 0);
  }
  // code lengths, delta coded
  for (let g = 0; g < nGroups; g++) {
    let cur = lens[g][0];
    w.bits(5, cur);
    for (let s = 0; s < alpha; s++) {
      const target = lens[g][s];
      while (cur < target) {
        w.bits(2, 2); // 10 = +1
        cur++;
      }
      while (cur > target) {
        w.bits(2, 3); // 11 = -1
        cur--;
      }
      w.bits(1, 0);
    }
  }
  // data
  for (let sel = 0; sel < nSel; sel++) {
    const g = selectors[sel];
    const L = lens[g];
    const C = codes[g];
    const to = Math.min((sel + 1) * GROUP, syms.length);
    for (let i = sel * GROUP; i < to; i++) w.bits(L[syms[i]], C[syms[i]]);
  }
};

/** bzip2-compresses `data`. `level` 1–9 sets the block size (×100 000 bytes). */
export const bzip2Compress = (data: Uint8Array, level = 9): Uint8Array => {
  const lv = Math.min(9, Math.max(1, Math.round(level)));
  const maxBlock = lv * 100_000 - 19;
  const w = new BitWriter(Math.floor(data.length / 3) + 64);
  w.bits(8, 0x42);
  w.bits(8, 0x5a);
  w.bits(8, 0x68);
  w.bits(8, 0x30 + lv);
  let combined = 0;
  let i = 0;
  const block = new Uint8Array(maxBlock + 300);
  while (i < data.length) {
    // initial RLE: runs of 4–255 equal bytes become 4 bytes + (count - 4)
    let len = 0;
    let crc = 0xffffffff;
    while (i < data.length && len < maxBlock) {
      const b = data[i];
      let run = 1;
      while (run < 255 && i + run < data.length && data[i + run] === b) run++;
      if (run >= 4) {
        if (len + 5 > maxBlock) break;
        block[len++] = b;
        block[len++] = b;
        block[len++] = b;
        block[len++] = b;
        block[len++] = run - 4;
      } else {
        if (len + run > maxBlock) break;
        for (let k = 0; k < run; k++) block[len++] = b;
      }
      for (let k = 0; k < run; k++) crc = crcUpdate(crc, b);
      i += run;
    }
    crc = ~crc >>> 0;
    combined = (((combined << 1) | (combined >>> 31)) ^ crc) >>> 0;
    writeBlock(w, block.slice(0, len), crc);
  }
  w.bits(24, 0x177245);
  w.bits(24, 0x385090);
  w.u32(combined);
  return w.finish();
};

/* ---------------- decompress ---------------- */

/** Decompresses bzip2 data (one or more concatenated streams), at most `maxOut` bytes. */
export const bzip2Decompress = (data: Uint8Array, maxOut = 512 * 1024 * 1024): Uint8Array => {
  let out = new Uint8Array(Math.min(maxOut, Math.max(1024, data.length * 4)));
  let outLen = 0;
  const push = (b: number) => {
    if (outLen >= out.length) {
      if (out.length >= maxOut) throw new PackLimitError('The unpacked data is larger than the limit on this device.');
      const nb = new Uint8Array(Math.min(maxOut, out.length * 2));
      nb.set(out);
      out = nb;
    }
    out[outLen++] = b;
  };
  const r = new BitReader(data);
  let streams = 0;
  while (!r.atEnd()) {
    if (r.bits(8) !== 0x42 || r.bits(8) !== 0x5a || r.bits(8) !== 0x68) {
      if (streams > 0) break; // trailing garbage after a complete stream
      throw new PackError('This is not bzip2 data (it should start with "BZh").');
    }
    const lv = r.bits(8) - 0x30;
    if (lv < 1 || lv > 9) throw new PackError('This bzip2 header has an invalid block size.');
    const maxBlock = lv * 100_000;
    let combined = 0;
    const tt = new Int32Array(maxBlock);
    for (;;) {
      const m1 = r.bits(24);
      const m2 = r.bits(24);
      if (m1 === 0x177245 && m2 === 0x385090) {
        const want = r.u32();
        if (want !== combined) throw new PackError('The bzip2 stream checksum does not match: the data is damaged.');
        break;
      }
      if (m1 !== 0x314159 || m2 !== 0x265359) throw new PackError('The bzip2 data is damaged (a block marker is missing).');
      const blockCrc = r.u32();
      if (r.bit()) throw new PackError('This bzip2 file uses "randomised" blocks from bzip2 0.9.0 or earlier, which are not supported.');
      const origPtr = r.bits(24);
      const used16 = r.bits(16);
      const seqToUnseq: number[] = [];
      for (let i = 0; i < 16; i++) {
        if (!(used16 & (1 << (15 - i)))) continue;
        const m = r.bits(16);
        for (let j = 0; j < 16; j++) if (m & (1 << (15 - j))) seqToUnseq.push(i * 16 + j);
      }
      if (!seqToUnseq.length) throw new PackError('The bzip2 data is damaged (an empty symbol map).');
      const alpha = seqToUnseq.length + 2;
      const nGroups = r.bits(3);
      const nSel = r.bits(15);
      if (nGroups < 2 || nGroups > 6 || nSel < 1) throw new PackError('The bzip2 data is damaged (bad table counts).');
      const selMtf = Array.from({ length: nGroups }, (_, i) => i);
      const selectors = new Uint8Array(nSel);
      for (let i = 0; i < nSel; i++) {
        let j = 0;
        while (r.bit()) if (++j >= nGroups) throw new PackError('The bzip2 data is damaged (a bad table selector).');
        const v = selMtf[j];
        for (let k = j; k > 0; k--) selMtf[k] = selMtf[k - 1];
        selMtf[0] = v;
        selectors[i] = v;
      }
      const decoders: Decoder[] = [];
      for (let g = 0; g < nGroups; g++) {
        const len = new Array<number>(alpha);
        let cur = r.bits(5);
        for (let s = 0; s < alpha; s++) {
          for (;;) {
            if (cur < 1 || cur > 20) throw new PackError('The bzip2 data is damaged (a bad code length).');
            if (!r.bit()) break;
            cur += r.bit() ? -1 : 1;
          }
          len[s] = cur;
        }
        decoders.push(makeDecoder(len));
      }
      // symbols → block
      const EOB = alpha - 1;
      const mtf = seqToUnseq.slice();
      const count = new Int32Array(256);
      let n = 0;
      let sel = 0;
      let left = 0;
      let dec = decoders[0];
      let run = 0;
      let runBit = 1;
      for (;;) {
        if (left === 0) {
          if (sel >= nSel) throw new PackError('The bzip2 data is damaged (out of table selectors).');
          dec = decoders[selectors[sel++]];
          left = GROUP;
        }
        left--;
        const sym = decodeSym(r, dec);
        if (sym <= 1) {
          run += sym === 0 ? runBit : 2 * runBit;
          runBit <<= 1;
          if (run > maxBlock) throw new PackError('The bzip2 data is damaged (a run is longer than the block).');
          continue;
        }
        if (run) {
          const b = mtf[0];
          if (n + run > maxBlock) throw new PackError('The bzip2 data is damaged (the block is too long).');
          count[b] += run;
          for (let k = 0; k < run; k++) tt[n++] = b;
          run = 0;
          runBit = 1;
        }
        if (sym === EOB) break;
        const j = sym - 1;
        if (j >= mtf.length) throw new PackError('The bzip2 data is damaged (a bad symbol).');
        const b = mtf[j];
        for (let k = j; k > 0; k--) mtf[k] = mtf[k - 1];
        mtf[0] = b;
        if (n >= maxBlock) throw new PackError('The bzip2 data is damaged (the block is too long).');
        count[b]++;
        tt[n++] = b;
      }
      if (origPtr >= n && n > 0) throw new PackError('The bzip2 data is damaged (a bad start pointer).');
      // inverse BWT: tt[i] low byte = symbol, high bits = next index
      const start = new Int32Array(256);
      for (let i = 0, s = 0; i < 256; i++) {
        start[i] = s;
        s += count[i];
      }
      for (let i = 0; i < n; i++) {
        const b = tt[i] & 0xff;
        tt[start[b]] |= i << 8;
        start[b]++;
      }
      // walk and undo the initial RLE
      let crc = 0xffffffff;
      let p = n ? tt[origPtr] >>> 8 : 0;
      let last = -1;
      let same = 0;
      for (let k = 0; k < n; k++) {
        const v = tt[p];
        const b = v & 0xff;
        p = v >>> 8;
        if (same === 4) {
          for (let x = 0; x < b; x++) {
            push(last);
            crc = crcUpdate(crc, last);
          }
          same = 0;
          last = -1;
          continue;
        }
        if (b === last) same++;
        else {
          last = b;
          same = 1;
        }
        push(b);
        crc = crcUpdate(crc, b);
      }
      crc = ~crc >>> 0;
      if (crc !== blockCrc) throw new PackError('A bzip2 block checksum does not match: the data is damaged.');
      combined = (((combined << 1) | (combined >>> 31)) ^ crc) >>> 0;
    }
    streams++;
    r.alignToByte();
  }
  return out.slice(0, outLen);
};
