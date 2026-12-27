/*
 * Encoding and decoding. Base64 and JWT reading come from the Base64 tool, compression from the
 * Compression tool (pako), so all three tools agree on every byte. Text is UTF-8 throughout.
 *
 * JWT decoding only reads the header and payload: it does not check the signature, so a decoded
 * token says nothing about whether it is genuine.
 */
import { base64ToBytes, bytesToBase64, parseJwt, type Variant } from '@/tools/base64-encoder/utils';
import { compressBytes, decompressBytes, decodeText as decodePacked, encode as encodePacked, type Algo, type Encoding } from '@/tools/compression-tool/utils';

export type Codec = 'base64' | 'base64url' | 'url' | 'url-form' | 'unicode' | 'html-entities' | 'hex' | 'binary' | 'octal' | 'decimal' | 'utf8' | 'jwt' | 'gzip' | 'zlib' | 'deflate';

export interface CodecInfo {
  id: Codec;
  name: string;
  hint: string;
  /** Only decodes (JWT, UTF-8 inspection). */
  decodeOnly?: boolean;
}

export const CODECS: CodecInfo[] = [
  { id: 'base64', name: 'Base64', hint: 'Standard alphabet with = padding (RFC 4648). Text is UTF-8.' },
  { id: 'base64url', name: 'Base64URL', hint: 'URL-safe alphabet (- and _), no padding, as used in JWTs.' },
  { id: 'url', name: 'URL encode', hint: 'Percent-encoding of a URL component (spaces as %20).' },
  { id: 'url-form', name: 'Form encode', hint: 'application/x-www-form-urlencoded: spaces as +.' },
  { id: 'unicode', name: 'Unicode escapes', hint: 'Non-ASCII as \\uXXXX, or \\u{…} for characters past U+FFFF.' },
  { id: 'html-entities', name: 'HTML numeric entities', hint: 'Non-ASCII and markup characters as &#x…; entities.' },
  { id: 'hex', name: 'Hex', hint: 'UTF-8 bytes as hexadecimal (spaces, 0x and \\x are accepted when decoding).' },
  { id: 'binary', name: 'Binary', hint: 'UTF-8 bytes as 8-bit groups.' },
  { id: 'octal', name: 'Octal', hint: 'UTF-8 bytes in base 8.' },
  { id: 'decimal', name: 'Decimal bytes', hint: 'UTF-8 bytes as numbers 0–255.' },
  { id: 'utf8', name: 'UTF-8 inspector', hint: 'Every character with its code point, UTF-8 bytes and category.', decodeOnly: true },
  { id: 'jwt', name: 'JWT decoder', hint: 'Shows the header and payload. The signature is NOT verified.', decodeOnly: true },
  { id: 'gzip', name: 'Gzip + Base64', hint: 'Compress with gzip, shown as Base64 (Compression tool).' },
  { id: 'zlib', name: 'Zlib + Base64', hint: 'Compress with zlib (deflate with header), shown as Base64.' },
  { id: 'deflate', name: 'Raw deflate + Base64', hint: 'Raw deflate without header, shown as Base64.' },
];

const utf8 = new TextEncoder();
const strictDecode = (b: Uint8Array) => {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(b);
  } catch {
    throw new Error('The bytes are not valid UTF-8 text');
  }
};

const parseBytes = (s: string, base: 2 | 8 | 10 | 16): Uint8Array => {
  let t = s.trim();
  if (base === 16) {
    t = t.replace(/0x|\\x|[\s,:-]/gi, '');
    if (t.length % 2) throw new Error('Hex needs an even number of digits');
    if (/[^0-9a-f]/i.test(t)) throw new Error('Hex uses only 0–9 and a–f');
    return Uint8Array.from(t.match(/../g) ?? [], (h) => parseInt(h, 16));
  }
  const parts = t.split(/[\s,]+/).filter(Boolean);
  const re = base === 2 ? /^[01]{1,8}$/ : base === 8 ? /^[0-7]{1,3}$/ : /^\d{1,3}$/;
  return Uint8Array.from(parts, (p) => {
    if (!re.test(p)) throw new Error(`“${p}” is not a byte in base ${base}`);
    const n = parseInt(p, base);
    if (n > 255) throw new Error(`“${p}” is larger than one byte`);
    return n;
  });
};

const packedOf = (c: Codec): Algo => (c === 'gzip' ? 'gzip' : c === 'zlib' ? 'zlib' : 'raw');

export const encodeWith = async (text: string, c: Codec, o: { variant?: Variant; level?: number } = {}): Promise<string> => {
  const b = utf8.encode(text);
  switch (c) {
    case 'base64':
      return bytesToBase64(b, o.variant ?? 'standard');
    case 'base64url':
      return bytesToBase64(b, 'url');
    case 'url':
      return encodeURIComponent(text);
    case 'url-form':
      return encodeURIComponent(text).replace(/%20/g, '+');
    case 'unicode':
      return [...text].map((ch) => {
        const cp = ch.codePointAt(0)!;
        return cp < 0x7f && cp >= 0x20 ? ch : cp > 0xffff ? `\\u{${cp.toString(16).toUpperCase()}}` : `\\u${cp.toString(16).toUpperCase().padStart(4, '0')}`;
      }).join('');
    case 'html-entities':
      return [...text].map((ch) => {
        const cp = ch.codePointAt(0)!;
        return cp > 0x7e || '&<>"\''.includes(ch) ? `&#x${cp.toString(16).toUpperCase()};` : ch;
      }).join('');
    case 'hex':
      return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(' ');
    case 'binary':
      return Array.from(b, (x) => x.toString(2).padStart(8, '0')).join(' ');
    case 'octal':
      return Array.from(b, (x) => x.toString(8).padStart(3, '0')).join(' ');
    case 'decimal':
      return Array.from(b).join(' ');
    case 'gzip':
    case 'zlib':
    case 'deflate':
      return encodePacked(await compressBytes(b, packedOf(c), o.level ?? 6), 'base64' as Encoding);
    case 'utf8':
    case 'jwt':
      throw new Error(`${c === 'jwt' ? 'JWT' : 'UTF-8 inspection'} only decodes`);
  }
};

export const decodeWith = async (text: string, c: Codec): Promise<string> => {
  const t = text.trim();
  switch (c) {
    case 'base64':
    case 'base64url':
      try {
        return strictDecode(base64ToBytes(t));
      } catch (e) {
        if ((e as Error).message.includes('UTF-8')) throw new Error('This Base64 holds binary data, not text. Open it in the Base64 tool to download the file.');
        throw new Error('This is not valid Base64');
      }
    case 'url':
    case 'url-form':
      try {
        return decodeURIComponent(c === 'url-form' ? t.replace(/\+/g, ' ') : t);
      } catch {
        throw new Error('This has a % not followed by two hex digits, or bytes that are not UTF-8');
      }
    case 'unicode':
      return t.replace(/\\u\{([0-9a-f]+)\}|\\u([0-9a-f]{4})|\\x([0-9a-f]{2})|U\+([0-9a-f]{4,6})/gi, (_, a, b, x, u) => String.fromCodePoint(parseInt(a ?? b ?? x ?? u, 16)));
    case 'html-entities':
      return t.replace(/&#x([0-9a-f]+);|&#(\d+);/gi, (_, h, d) => String.fromCodePoint(h ? parseInt(h, 16) : parseInt(d, 10)));
    case 'hex':
      return strictDecode(parseBytes(t, 16));
    case 'binary':
      return strictDecode(parseBytes(t, 2));
    case 'octal':
      return strictDecode(parseBytes(t, 8));
    case 'decimal':
      return strictDecode(parseBytes(t, 10));
    case 'gzip':
    case 'zlib':
    case 'deflate': {
      const { bytes } = decodePacked(t);
      const r = await decompressBytes(bytes, packedOf(c));
      return strictDecode(r.bytes);
    }
    case 'jwt': {
      const j = parseJwt(t);
      if (!j) throw new Error('This is not a JWT (three Base64URL parts separated by dots, with a JSON header).');
      const lines = [
        '// Header',
        JSON.stringify(j.header, null, 2),
        '',
        '// Payload',
        JSON.stringify(j.payload, null, 2),
        '',
        `// Signature (${j.header.alg ?? 'unknown'}): NOT verified. Decoding does not prove the token is genuine.`,
        j.signature || '(none: an unsigned token)',
      ];
      if (j.issued) lines.push('', `// Issued:  ${j.issued.toISOString()}`);
      if (j.expires) lines.push(`// Expires: ${j.expires.toISOString()}${j.expired ? '  (expired)' : ''}`);
      if (String(j.header.alg).toLowerCase() === 'none') lines.push('', '// Warning: alg "none" means the token is not signed at all.');
      return lines.join('\n');
    }
    case 'utf8':
      return inspectUtf8(text)
        .map((r) => `${r.char.padEnd(3)} U+${r.codePoint.padEnd(6)} ${r.bytes.padEnd(12)} ${r.category}${r.name ? `  ${r.name}` : ''}`)
        .join('\n');
  }
};

export interface CharInfo {
  char: string;
  codePoint: string;
  bytes: string;
  category: string;
  name?: string;
}

const CAT: [RegExp, string][] = [
  [/\p{Lu}/u, 'uppercase letter'],
  [/\p{Ll}/u, 'lowercase letter'],
  [/\p{L}/u, 'letter'],
  [/\p{Nd}/u, 'digit'],
  [/\p{N}/u, 'number'],
  [/\p{Zs}/u, 'space'],
  [/\p{Cc}/u, 'control'],
  [/\p{Cf}/u, 'format (invisible)'],
  [/\p{Extended_Pictographic}/u, 'emoji / symbol'],
  [/\p{P}/u, 'punctuation'],
  [/\p{S}/u, 'symbol'],
  [/\p{M}/u, 'combining mark'],
];

const NAMES: Record<number, string> = { 0x0a: 'LINE FEED', 0x0d: 'CARRIAGE RETURN', 0x09: 'TAB', 0x20: 'SPACE', 0xa0: 'NO-BREAK SPACE', 0x200b: 'ZERO WIDTH SPACE', 0x200c: 'ZERO WIDTH NON-JOINER', 0x200d: 'ZERO WIDTH JOINER', 0xfeff: 'BYTE ORDER MARK', 0x2028: 'LINE SEPARATOR', 0x2029: 'PARAGRAPH SEPARATOR', 0x00ad: 'SOFT HYPHEN', 0x202e: 'RIGHT-TO-LEFT OVERRIDE' };

export const inspectUtf8 = (text: string, max = 5000): CharInfo[] =>
  [...text].slice(0, max).map((ch) => {
    const cp = ch.codePointAt(0)!;
    const shown = cp < 0x20 ? `␀`.replace('␀', String.fromCharCode(0x2400 + cp)) : cp === 0x7f ? '␡' : ch;
    return {
      char: shown,
      codePoint: cp.toString(16).toUpperCase().padStart(4, '0'),
      bytes: Array.from(utf8.encode(ch), (x) => x.toString(16).toUpperCase().padStart(2, '0')).join(' '),
      category: CAT.find(([re]) => re.test(ch))?.[1] ?? 'other',
      name: NAMES[cp],
    };
  });
