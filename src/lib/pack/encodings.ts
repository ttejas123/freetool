/*
 * Binary-to-text encodings (bytes ⇄ printable text) and character encodings (text ⇄ bytes).
 *
 *   character encoding   text → bytes        UTF-8, UTF-16 LE/BE, Latin-1, ASCII
 *   binary-to-text       bytes → safe text   Base64, Base64URL, Base32, hex, binary, Base58, Base85, percent
 *   compression          bytes → fewer bytes (codecs.ts)
 *   encryption           needs a key         (not part of this tool: none of the above hides anything)
 *
 * Every decoder validates its input and says where the first problem is.
 */
import { PackError } from './limits';

export type ByteEncoding = 'base64' | 'base64url' | 'base32' | 'base32hex' | 'hex' | 'binary' | 'base58' | 'ascii85' | 'z85' | 'percent' | 'decimal' | 'c-escape';
export type Charset = 'utf-8' | 'utf-16le' | 'utf-16be' | 'latin1' | 'ascii';

export interface EncodingInfo {
  id: ByteEncoding;
  name: string;
  /** Output size for n input bytes. */
  size: (n: number) => number;
  note: string;
}

export const ENCODINGS: EncodingInfo[] = [
  { id: 'base64', name: 'Base64', size: (n) => Math.ceil(n / 3) * 4, note: 'RFC 4648, + and /, = padding. +33% size.' },
  { id: 'base64url', name: 'Base64URL', size: (n) => Math.ceil((n * 4) / 3), note: 'RFC 4648 URL-safe alphabet (- and _), usually without padding. +33%.' },
  { id: 'base32', name: 'Base32', size: (n) => Math.ceil(n / 5) * 8, note: 'RFC 4648, A–Z and 2–7, case-insensitive. +60%.' },
  { id: 'base32hex', name: 'Base32hex', size: (n) => Math.ceil(n / 5) * 8, note: 'RFC 4648 "extended hex" alphabet 0–9 A–V; sorts like the bytes. +60%.' },
  { id: 'hex', name: 'Hexadecimal', size: (n) => n * 2, note: 'Two characters per byte. +100%.' },
  { id: 'binary', name: 'Binary', size: (n) => n * 8, note: 'Eight 0/1 characters per byte. +700%.' },
  { id: 'base58', name: 'Base58', size: (n) => Math.ceil(n * 1.366) + 1, note: 'Bitcoin alphabet (no 0, O, I, l). About +37%; slow for large data.' },
  { id: 'ascii85', name: 'Ascii85', size: (n) => Math.ceil(n / 4) * 5 + 4, note: 'Adobe Ascii85 with <~ ~> and z for zero groups. +25%.' },
  { id: 'z85', name: 'Z85', size: (n) => Math.ceil(n / 4) * 5, note: 'ZeroMQ Base85: safe in source code and XML. Input length must be a multiple of 4 bytes. +25%.' },
  { id: 'percent', name: 'URL (percent)', size: (n) => n * 3, note: 'Percent-encoding: unreserved characters stay, other bytes become %XX.' },
  { id: 'decimal', name: 'Decimal bytes', size: (n) => n * 4, note: 'Byte values as numbers, e.g. 72 101 108.' },
  { id: 'c-escape', name: 'C/JS escapes', size: (n) => n * 4, note: 'Printable ASCII stays; other bytes become \\xNN.' },
];

export const encodingInfo = (id: ByteEncoding) => ENCODINGS.find((e) => e.id === id)!;

export interface EncodeOptions {
  /** Base64/Base32 padding (default: on for base64/base32, off for base64url). */
  pad?: boolean;
  /** Hex/Base32 letter case. */
  upper?: boolean;
  /** Between bytes (hex, binary, decimal): '', ' ', ':', '-', ',', '0x', '\\x'. */
  separator?: string;
  /** Insert a line break every N characters (0 = none). */
  wrap?: number;
}

export class EncodingError extends PackError {
  constructor(
    message: string,
    public at?: number,
  ) {
    super(at !== undefined ? `${message} (at character ${at + 1})` : message);
  }
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const B32H = '0123456789ABCDEFGHIJKLMNOPQRSTUV';
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const Z85 = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ.-:+=^!/*?&<>()[]{}@%$#';

const wrapLines = (s: string, n?: number) => (n && n > 0 ? s.replace(new RegExp(`(.{${n}})`, 'g'), '$1\n').replace(/\n$/, '') : s);

const toBase64 = (b: Uint8Array): string => {
  let s = '';
  let i = 0;
  for (; i + 2 < b.length; i += 3) {
    const v = (b[i] << 16) | (b[i + 1] << 8) | b[i + 2];
    s += B64[v >> 18] + B64[(v >> 12) & 63] + B64[(v >> 6) & 63] + B64[v & 63];
  }
  if (i < b.length) {
    const v = (b[i] << 16) | ((b[i + 1] ?? 0) << 8);
    s += B64[v >> 18] + B64[(v >> 12) & 63] + (i + 1 < b.length ? B64[(v >> 6) & 63] : '=') + '=';
  }
  return s;
};

const fromBase64 = (text: string, url: boolean): Uint8Array => {
  const clean = text.replace(/^data:[^,]*;base64,/i, '');
  const idx = new Int16Array(128).fill(-1);
  for (let i = 0; i < 64; i++) idx[B64.charCodeAt(i)] = i;
  // accept both alphabets, but report the wrong one when mixed with the expected alphabet only
  idx['-'.charCodeAt(0)] = 62;
  idx['_'.charCodeAt(0)] = 63;
  const out: number[] = [];
  let acc = 0;
  let bits = 0;
  let pad = 0;
  for (let i = 0; i < clean.length; i++) {
    const c = clean.charCodeAt(i);
    if (c === 32 || c === 10 || c === 13 || c === 9) continue;
    if (c === 61) {
      pad++;
      continue;
    }
    if (pad) throw new EncodingError('Base64 padding (=) can only come at the end', i);
    const v = c < 128 ? idx[c] : -1;
    if (v < 0) throw new EncodingError(`"${clean[i]}" is not a ${url ? 'Base64URL' : 'Base64'} character`, i);
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((acc >> bits) & 0xff);
    }
  }
  if (bits >= 6) throw new EncodingError('This Base64 is one character short: its length does not fit any number of bytes');
  if (pad > 2) throw new EncodingError('Too much = padding');
  return Uint8Array.from(out);
};

const toBase32 = (b: Uint8Array, alpha: string, pad: boolean): string => {
  let s = '';
  let acc = 0;
  let bits = 0;
  for (const x of b) {
    acc = (acc << 8) | x;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      s += alpha[(acc >> bits) & 31];
    }
    acc &= (1 << bits) - 1;
  }
  if (bits) s += alpha[(acc << (5 - bits)) & 31];
  if (pad) while (s.length % 8) s += '=';
  return s;
};

const fromBase32 = (text: string, alpha: string, name: string): Uint8Array => {
  const out: number[] = [];
  let acc = 0;
  let bits = 0;
  let pad = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i].toUpperCase();
    if (/\s/.test(ch)) continue;
    if (ch === '=') {
      pad = true;
      continue;
    }
    if (pad) throw new EncodingError(`${name} padding (=) can only come at the end`, i);
    const v = alpha.indexOf(ch);
    if (v < 0) throw new EncodingError(`"${text[i]}" is not a ${name} character`, i);
    acc = (acc << 5) | v;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((acc >> bits) & 0xff);
    }
    acc &= (1 << bits) - 1;
  }
  if (bits >= 5) throw new EncodingError(`This ${name} has a length that does not fit any number of bytes`);
  return Uint8Array.from(out);
};

const toBase58 = (b: Uint8Array): string => {
  if (b.length > 64 * 1024) throw new EncodingError('Base58 is slow for large data (it is quadratic); it is limited to 64 KB here.');
  let zeros = 0;
  while (zeros < b.length && b[zeros] === 0) zeros++;
  const digits: number[] = [];
  for (let i = zeros; i < b.length; i++) {
    let carry = b[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  return '1'.repeat(zeros) + digits.reverse().map((d) => B58[d]).join('');
};

const fromBase58 = (text: string): Uint8Array => {
  const t = text.trim();
  if (t.length > 90_000) throw new EncodingError('Base58 is slow for large data; it is limited to about 64 KB here.');
  let zeros = 0;
  while (zeros < t.length && t[zeros] === '1') zeros++;
  const bytes: number[] = [];
  for (let i = zeros; i < t.length; i++) {
    const v = B58.indexOf(t[i]);
    if (v < 0) throw new EncodingError(`"${t[i]}" is not a Base58 character (0, O, I and l are not used)`, i);
    let carry = v;
    for (let j = 0; j < bytes.length; j++) {
      carry += bytes[j] * 58;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  return Uint8Array.from([...new Array(zeros).fill(0), ...bytes.reverse()]);
};

const toAscii85 = (b: Uint8Array): string => {
  let s = '<~';
  for (let i = 0; i < b.length; i += 4) {
    const n = Math.min(4, b.length - i);
    let v = 0;
    for (let k = 0; k < 4; k++) v = v * 256 + (k < n ? b[i + k] : 0);
    if (n === 4 && v === 0) {
      s += 'z';
      continue;
    }
    const d: string[] = [];
    for (let k = 0; k < 5; k++) {
      d.unshift(String.fromCharCode(33 + (v % 85)));
      v = Math.floor(v / 85);
    }
    s += d.slice(0, n + 1).join('');
  }
  return s + '~>';
};

const fromAscii85 = (text: string): Uint8Array => {
  let t = text.trim();
  if (t.startsWith('<~')) t = t.slice(2);
  if (t.endsWith('~>')) t = t.slice(0, -2);
  const out: number[] = [];
  let group: number[] = [];
  const flush = (len: number) => {
    let v = 0;
    for (let k = 0; k < 5; k++) v = v * 85 + (k < group.length ? group[k] : 84);
    if (v > 0xffffffff) throw new EncodingError('An Ascii85 group is out of range');
    for (let k = 0; k < len; k++) out.push((v >>> (24 - 8 * k)) & 0xff);
    group = [];
  };
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    if (/\s/.test(t[i])) continue;
    if (t[i] === 'z') {
      if (group.length) throw new EncodingError('"z" can only stand for a whole group of four zero bytes', i);
      out.push(0, 0, 0, 0);
      continue;
    }
    if (c < 33 || c > 117) throw new EncodingError(`"${t[i]}" is not an Ascii85 character`, i);
    group.push(c - 33);
    if (group.length === 5) flush(4);
  }
  if (group.length === 1) throw new EncodingError('Ascii85 ends with a lone character');
  if (group.length) flush(group.length - 1);
  return Uint8Array.from(out);
};

const toZ85 = (b: Uint8Array): string => {
  if (b.length % 4) throw new EncodingError('Z85 needs a length that is a multiple of 4 bytes (this is ' + b.length + ')');
  let s = '';
  for (let i = 0; i < b.length; i += 4) {
    let v = ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
    const d: string[] = [];
    for (let k = 0; k < 5; k++) {
      d.unshift(Z85[v % 85]);
      v = Math.floor(v / 85);
    }
    s += d.join('');
  }
  return s;
};

const fromZ85 = (text: string): Uint8Array => {
  const t = text.replace(/\s+/g, '');
  if (t.length % 5) throw new EncodingError('Z85 text must be a multiple of 5 characters');
  const out = new Uint8Array((t.length / 5) * 4);
  for (let i = 0; i < t.length; i += 5) {
    let v = 0;
    for (let k = 0; k < 5; k++) {
      const d = Z85.indexOf(t[i + k]);
      if (d < 0) throw new EncodingError(`"${t[i + k]}" is not a Z85 character`, i + k);
      v = v * 85 + d;
    }
    if (v > 0xffffffff) throw new EncodingError('A Z85 group is out of range', i);
    const o = (i / 5) * 4;
    out[o] = v >>> 24;
    out[o + 1] = (v >>> 16) & 0xff;
    out[o + 2] = (v >>> 8) & 0xff;
    out[o + 3] = v & 0xff;
  }
  return out;
};

const UNRESERVED = /[A-Za-z0-9\-._~]/;

const sepBytes = (b: Uint8Array, f: (x: number) => string, sep: string) => {
  if (sep === '0x' || sep === '\\x') return Array.from(b, (x) => sep + f(x)).join(sep === '0x' ? ' ' : '');
  return Array.from(b, f).join(sep);
};

/** bytes → text */
export const encodeBytes = (b: Uint8Array, e: ByteEncoding, o: EncodeOptions = {}): string => {
  let s: string;
  switch (e) {
    case 'base64':
      s = toBase64(b);
      if (o.pad === false) s = s.replace(/=+$/, '');
      break;
    case 'base64url':
      s = toBase64(b).replace(/\+/g, '-').replace(/\//g, '_');
      if (!o.pad) s = s.replace(/=+$/, '');
      break;
    case 'base32':
    case 'base32hex':
      s = toBase32(b, e === 'base32' ? B32 : B32H, o.pad !== false);
      if (o.upper === false) s = s.toLowerCase();
      break;
    case 'hex':
      s = sepBytes(b, (x) => x.toString(16).padStart(2, '0'), o.separator ?? '');
      if (o.upper) s = s.replace(/[a-f]/g, (c) => c.toUpperCase());
      break;
    case 'binary':
      s = sepBytes(b, (x) => x.toString(2).padStart(8, '0'), o.separator ?? ' ');
      break;
    case 'decimal':
      s = Array.from(b).join(o.separator || ' ');
      break;
    case 'base58':
      s = toBase58(b);
      break;
    case 'ascii85':
      s = toAscii85(b);
      break;
    case 'z85':
      s = toZ85(b);
      break;
    case 'percent':
      s = Array.from(b, (x) => (x < 128 && UNRESERVED.test(String.fromCharCode(x)) ? String.fromCharCode(x) : '%' + x.toString(16).toUpperCase().padStart(2, '0'))).join('');
      break;
    case 'c-escape':
      s = Array.from(b, (x) => (x === 0x5c ? '\\\\' : x === 0x22 ? '\\"' : x >= 32 && x < 127 ? String.fromCharCode(x) : x === 10 ? '\\n' : x === 9 ? '\\t' : x === 13 ? '\\r' : '\\x' + x.toString(16).padStart(2, '0'))).join('');
      break;
  }
  return wrapLines(s, o.wrap);
};

/** text → bytes, validating as it goes. */
export const decodeToBytes = (text: string, e: ByteEncoding): Uint8Array => {
  switch (e) {
    case 'base64':
    case 'base64url':
      return fromBase64(text, e === 'base64url');
    case 'base32':
      return fromBase32(text, B32, 'Base32');
    case 'base32hex':
      return fromBase32(text, B32H, 'Base32hex');
    case 'hex': {
      const t = text.replace(/0x|\\x/gi, '').replace(/[\s:,-]/g, '');
      const bad = t.search(/[^0-9a-f]/i);
      if (bad >= 0) throw new EncodingError(`"${t[bad]}" is not a hex digit`, bad);
      if (t.length % 2) throw new EncodingError('Hex needs two digits per byte; one digit is left over');
      const out = new Uint8Array(t.length / 2);
      for (let i = 0; i < out.length; i++) out[i] = parseInt(t.slice(i * 2, i * 2 + 2), 16);
      return out;
    }
    case 'binary': {
      const t = text.replace(/[\s,]/g, '');
      const bad = t.search(/[^01]/);
      if (bad >= 0) throw new EncodingError(`"${t[bad]}" is not a binary digit`, bad);
      if (t.length % 8) throw new EncodingError(`Binary needs 8 digits per byte; ${t.length % 8} are left over`);
      const out = new Uint8Array(t.length / 8);
      for (let i = 0; i < out.length; i++) out[i] = parseInt(t.slice(i * 8, i * 8 + 8), 2);
      return out;
    }
    case 'decimal': {
      const parts = text.trim().split(/[\s,]+/).filter(Boolean);
      return Uint8Array.from(parts, (p, i) => {
        if (!/^\d{1,3}$/.test(p) || Number(p) > 255) throw new EncodingError(`"${p}" (item ${i + 1}) is not a byte value 0–255`);
        return Number(p);
      });
    }
    case 'base58':
      return fromBase58(text);
    case 'ascii85':
      return fromAscii85(text);
    case 'z85':
      return fromZ85(text);
    case 'percent': {
      const out: number[] = [];
      const enc = new TextEncoder();
      for (let i = 0; i < text.length; i++) {
        if (text[i] === '%') {
          const h = text.slice(i + 1, i + 3);
          if (!/^[0-9a-f]{2}$/i.test(h)) throw new EncodingError('"%" must be followed by two hex digits', i);
          out.push(parseInt(h, 16));
          i += 2;
        } else if (text[i] === '+') out.push(0x20);
        else out.push(...enc.encode(text[i]));
      }
      return Uint8Array.from(out);
    }
    case 'c-escape': {
      const out: number[] = [];
      const enc = new TextEncoder();
      const simple: Record<string, number> = { n: 10, t: 9, r: 13, '0': 0, '\\': 92, '"': 34, "'": 39, a: 7, b: 8, f: 12, v: 11 };
      for (let i = 0; i < text.length; i++) {
        if (text[i] !== '\\') {
          out.push(...enc.encode(text[i]));
          continue;
        }
        const n = text[i + 1];
        if (n === 'x') {
          const h = text.slice(i + 2, i + 4);
          if (!/^[0-9a-f]{2}$/i.test(h)) throw new EncodingError('\\x must be followed by two hex digits', i);
          out.push(parseInt(h, 16));
          i += 3;
        } else if (n !== undefined && n in simple) {
          out.push(simple[n]);
          i++;
        } else throw new EncodingError(`Unknown escape "\\${n ?? ''}"`, i);
      }
      return Uint8Array.from(out);
    }
  }
};

/* ---------------- character encodings ---------------- */

/** Offset of the first invalid UTF-8 sequence, or -1. */
export const firstInvalidUtf8 = (b: Uint8Array): number => {
  for (let i = 0; i < b.length; ) {
    const c = b[i];
    let n = 0;
    if (c < 0x80) n = 0;
    else if (c >= 0xc2 && c <= 0xdf) n = 1;
    else if (c >= 0xe0 && c <= 0xef) n = 2;
    else if (c >= 0xf0 && c <= 0xf4) n = 3;
    else return i;
    if (i + n >= b.length && n) return i;
    for (let k = 1; k <= n; k++) if ((b[i + k] & 0xc0) !== 0x80) return i;
    if (n === 2 && ((c === 0xe0 && b[i + 1] < 0xa0) || (c === 0xed && b[i + 1] > 0x9f))) return i;
    if (n === 3 && ((c === 0xf0 && b[i + 1] < 0x90) || (c === 0xf4 && b[i + 1] > 0x8f))) return i;
    i += n + 1;
  }
  return -1;
};

export const textToBytes = (text: string, cs: Charset, bom = false): Uint8Array => {
  switch (cs) {
    case 'utf-8': {
      const b = new TextEncoder().encode(text);
      return bom ? Uint8Array.from([0xef, 0xbb, 0xbf, ...b]) : b;
    }
    case 'utf-16le':
    case 'utf-16be': {
      const out = new Uint8Array(text.length * 2 + (bom ? 2 : 0));
      const le = cs === 'utf-16le';
      let o = 0;
      if (bom) {
        out[0] = le ? 0xff : 0xfe;
        out[1] = le ? 0xfe : 0xff;
        o = 2;
      }
      for (let i = 0; i < text.length; i++, o += 2) {
        const c = text.charCodeAt(i);
        out[o + (le ? 0 : 1)] = c & 0xff;
        out[o + (le ? 1 : 0)] = c >> 8;
      }
      return out;
    }
    case 'latin1':
    case 'ascii': {
      const max = cs === 'ascii' ? 127 : 255;
      const out = new Uint8Array(text.length);
      for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i);
        if (c > max) throw new EncodingError(`"${text[i]}" cannot be written in ${cs === 'ascii' ? 'ASCII' : 'Latin-1'}`, i);
        out[i] = c;
      }
      return out;
    }
  }
};

export const bytesToText = (b: Uint8Array, cs: Charset): string => {
  switch (cs) {
    case 'utf-8': {
      const bad = firstInvalidUtf8(b);
      if (bad >= 0) throw new EncodingError(`These bytes are not valid UTF-8 (byte ${b[bad].toString(16).toUpperCase().padStart(2, '0')} at offset ${bad})`);
      return new TextDecoder('utf-8').decode(b);
    }
    case 'utf-16le':
    case 'utf-16be':
      if (b.length % 2) throw new EncodingError('UTF-16 needs an even number of bytes');
      return new TextDecoder(cs).decode(b);
    case 'latin1':
      return Array.from(b, (x) => String.fromCharCode(x)).join('');
    case 'ascii': {
      const bad = b.findIndex((x) => x > 127);
      if (bad >= 0) throw new EncodingError(`Byte ${b[bad]} at offset ${bad} is not ASCII (0–127)`);
      return Array.from(b, (x) => String.fromCharCode(x)).join('');
    }
  }
};

/** Which encodings could this text be? Strictest first, for decoding pasted strings. */
export const guessEncoding = (text: string): ByteEncoding[] => {
  const t = text.trim();
  const out: ByteEncoding[] = [];
  if (!t) return out;
  if (/^<~[\s\S]*~>$/.test(t)) out.push('ascii85');
  const compact = t.replace(/\s+/g, '');
  if (/^(0x|\\x)?[0-9a-f]{2}([\s:,-]?(0x|\\x)?[0-9a-f]{2})*$/i.test(t) && compact.length % 2 === 0) out.push('hex');
  if (/^[01]{8}([\s,]?[01]{8})*$/.test(t)) out.push('binary');
  if (/^[A-Za-z0-9+/]+={0,2}$/.test(compact) && compact.length % 4 === 0) out.push('base64');
  if (/^[A-Za-z0-9_-]+={0,2}$/.test(compact) && /[-_]/.test(compact)) out.push('base64url');
  if (/^[A-Za-z0-9+/]+$/.test(compact) && compact.length % 4 !== 1 && !out.includes('base64')) out.push('base64');
  if (/^[A-Z2-7]+=*$/.test(compact) && compact.length % 8 === 0) out.push('base32');
  if (/%[0-9a-f]{2}/i.test(t)) out.push('percent');
  if (/\\x[0-9a-f]{2}/i.test(t)) out.push('c-escape');
  if (/^[1-9A-HJ-NP-Za-km-z]+$/.test(compact) && !out.length) out.push('base58');
  return out;
};
