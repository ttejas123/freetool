/*
 * Text encodings. Reading uses the browser's TextDecoder (BOM first, then strict UTF-8, then
 * Windows-1252). Writing supports UTF-8 (with or without BOM), UTF-16 and two single-byte
 * encodings; characters a single-byte encoding cannot hold are counted, never dropped silently.
 */

export const READ_ENCODINGS = [
  { value: 'auto', label: 'Detect' },
  { value: 'utf-8', label: 'UTF-8' },
  { value: 'utf-16le', label: 'UTF-16 LE' },
  { value: 'utf-16be', label: 'UTF-16 BE' },
  { value: 'windows-1252', label: 'Windows-1252 (Western)' },
  { value: 'iso-8859-1', label: 'ISO-8859-1 (Latin-1)' },
  { value: 'iso-8859-2', label: 'ISO-8859-2 (Central European)' },
  { value: 'iso-8859-15', label: 'ISO-8859-15 (Latin-9)' },
  { value: 'windows-1250', label: 'Windows-1250 (Central European)' },
  { value: 'windows-1251', label: 'Windows-1251 (Cyrillic)' },
  { value: 'koi8-r', label: 'KOI8-R (Russian)' },
  { value: 'shift_jis', label: 'Shift JIS (Japanese)' },
  { value: 'euc-jp', label: 'EUC-JP (Japanese)' },
  { value: 'gb18030', label: 'GB18030 (Chinese)' },
  { value: 'big5', label: 'Big5 (Traditional Chinese)' },
  { value: 'euc-kr', label: 'EUC-KR (Korean)' },
] as const;

export type WriteEncoding = 'utf-8' | 'utf-8-bom' | 'utf-16le' | 'utf-16be' | 'windows-1252' | 'iso-8859-1';
export const WRITE_ENCODINGS: { value: WriteEncoding; label: string }[] = [
  { value: 'utf-8', label: 'UTF-8' },
  { value: 'utf-8-bom', label: 'UTF-8 with BOM (Excel)' },
  { value: 'utf-16le', label: 'UTF-16 LE' },
  { value: 'utf-16be', label: 'UTF-16 BE' },
  { value: 'windows-1252', label: 'Windows-1252' },
  { value: 'iso-8859-1', label: 'ISO-8859-1' },
];

export interface Decoded {
  text: string;
  encoding: string;
  /** Characters that could not be decoded (replaced with �). */
  replaced: number;
}

export const decodeText = (bytes: Uint8Array, encoding = 'auto'): Decoded => {
  const dec = (enc: string, fatal = false) => new TextDecoder(enc, { fatal, ignoreBOM: false }).decode(bytes);
  const count = (s: string) => (s.match(/\uFFFD/g) ?? []).length;
  if (encoding !== 'auto') {
    let text: string;
    try {
      text = dec(encoding);
    } catch {
      throw new Error(`This browser cannot read the ${encoding} encoding.`);
    }
    return { text, encoding, replaced: count(text) };
  }
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return { text: dec('utf-8'), encoding: 'utf-8', replaced: 0 };
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return { text: dec('utf-16le'), encoding: 'utf-16le', replaced: 0 };
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return { text: dec('utf-16be'), encoding: 'utf-16be', replaced: 0 };
  // UTF-16 without BOM: many zero bytes in even or odd places
  if (bytes.length >= 4) {
    let evenZero = 0;
    let oddZero = 0;
    const n = Math.min(bytes.length, 4096);
    for (let i = 0; i < n; i++) if (bytes[i] === 0) {
        if (i % 2) oddZero++;
        else evenZero++;
      }
    if (oddZero > n / 4 && evenZero < n / 50) return { text: dec('utf-16le'), encoding: 'utf-16le', replaced: 0 };
    if (evenZero > n / 4 && oddZero < n / 50) return { text: dec('utf-16be'), encoding: 'utf-16be', replaced: 0 };
  }
  try {
    return { text: dec('utf-8', true), encoding: 'utf-8', replaced: 0 };
  } catch {
    const text = dec('windows-1252');
    return { text, encoding: 'windows-1252', replaced: count(text) };
  }
};

/** Windows-1252 bytes 0x80–0x9F. */
const CP1252: Record<number, number> = {
  0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e,
  0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f,
};

export interface Encoded {
  bytes: Uint8Array;
  /** Characters the encoding cannot hold (written as "?"). */
  unencodable: number;
  example?: string;
}

export const encodeText = (text: string, enc: WriteEncoding): Encoded => {
  if (enc === 'utf-8' || enc === 'utf-8-bom') {
    const body = new TextEncoder().encode(text);
    if (enc === 'utf-8') return { bytes: body, unencodable: 0 };
    const out = new Uint8Array(body.length + 3);
    out.set([0xef, 0xbb, 0xbf]);
    out.set(body, 3);
    return { bytes: out, unencodable: 0 };
  }
  if (enc === 'utf-16le' || enc === 'utf-16be') {
    const out = new Uint8Array(2 + text.length * 2);
    const le = enc === 'utf-16le';
    out[0] = le ? 0xff : 0xfe;
    out[1] = le ? 0xfe : 0xff;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      out[2 + i * 2] = le ? c & 255 : c >> 8;
      out[3 + i * 2] = le ? c >> 8 : c & 255;
    }
    return { bytes: out, unencodable: 0 };
  }
  const out = new Uint8Array(text.length);
  let n = 0;
  let bad = 0;
  let example: string | undefined;
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    let b: number | undefined;
    if (c < 0x80 || (c >= 0xa0 && c <= 0xff)) b = c;
    else if (enc === 'iso-8859-1' && c >= 0x80 && c < 0xa0) b = c;
    else if (enc === 'windows-1252') b = CP1252[c];
    if (b === undefined) {
      bad++;
      example ??= ch;
      b = 0x3f;
    }
    out[n++] = b;
  }
  return { bytes: out.subarray(0, n), unencodable: bad, example };
};
