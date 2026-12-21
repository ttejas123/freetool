/*
 * Compression helpers. Everything runs in the browser with pako (loaded on demand),
 * so pasted text and files never leave the device.
 *
 * Defaults (zlib + Base64) match what the old tool and the pipeline's compute
 * service produce, so earlier outputs still unpack here.
 */

export type Algo = 'gzip' | 'zlib' | 'raw';
export type Encoding = 'base64' | 'base64url' | 'hex';

export const ALGOS: { id: Algo; label: string; hint: string }[] = [
  { id: 'gzip', label: 'Gzip', hint: '.gz files, web servers' },
  { id: 'zlib', label: 'Zlib', hint: 'Deflate with a header' },
  { id: 'raw', label: 'Raw deflate', hint: 'Smallest, no header' },
];

export const ENCODINGS: { id: Encoding; label: string; hint: string }[] = [
  { id: 'base64', label: 'Base64', hint: 'Safe for JSON and email' },
  { id: 'base64url', label: 'URL-safe', hint: 'Fits in links' },
  { id: 'hex', label: 'Hex', hint: 'Easy to read byte by byte' },
];

const pako = () => import('pako');

/* ---------- encodings ---------- */

export const bytesToBase64 = (b: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};

export const encode = (b: Uint8Array, e: Encoding): string => {
  if (e === 'hex') return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  const s = bytesToBase64(b);
  return e === 'base64url' ? s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : s;
};

/** Reads Base64, URL-safe Base64 or hex (spaces and line breaks are ignored). */
export const decodeText = (text: string): { bytes: Uint8Array; encoding: Encoding } => {
  const t = text.replace(/\s+/g, '').replace(/^data:[^,]*,/, '');
  if (!t) throw new Error('Paste the packed text first.');
  if (/^([0-9a-f]{2})+$/i.test(t) && !/^[0-9]+$/.test(t)) {
    const out = new Uint8Array(t.length / 2);
    for (let i = 0; i < out.length; i++) out[i] = parseInt(t.slice(i * 2, i * 2 + 2), 16);
    return { bytes: out, encoding: 'hex' };
  }
  if (!/^[A-Za-z0-9+/_-]+=*$/.test(t)) throw new Error('This isn’t Base64 or hex. Packed text only uses letters, numbers, + / - _ and =.');
  const url = /[-_]/.test(t);
  let s = t.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  try {
    const bin = atob(s);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return { bytes: out, encoding: url ? 'base64url' : 'base64' };
  } catch {
    throw new Error('This Base64 looks cut off or broken.');
  }
};

/* ---------- compress / decompress ---------- */

export const detectAlgo = (b: Uint8Array): Algo => {
  if (b[0] === 0x1f && b[1] === 0x8b) return 'gzip';
  if (b.length > 1 && (b[0] & 0x0f) === 8 && ((b[0] << 8) | b[1]) % 31 === 0) return 'zlib';
  return 'raw';
};

export const compressBytes = async (data: Uint8Array, algo: Algo, level: number): Promise<Uint8Array> => {
  const p = await pako();
  const opts = { level: level as 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 };
  if (algo === 'gzip') return p.gzip(data, opts);
  if (algo === 'raw') return p.deflateRaw(data, opts);
  return p.deflate(data, opts);
};

export const decompressBytes = async (data: Uint8Array, algo: Algo | 'auto'): Promise<{ bytes: Uint8Array; algo: Algo }> => {
  const p = await pako();
  const a = algo === 'auto' ? detectAlgo(data) : algo;
  try {
    const out = a === 'gzip' ? p.ungzip(data) : a === 'zlib' ? p.inflate(data) : p.inflateRaw(data);
    if (!out || (out.length === 0 && data.length > 8)) throw new Error('empty');
    return { bytes: out, algo: a };
  } catch {
    // auto mode: try the others before giving up
    if (algo === 'auto') {
      for (const alt of ['gzip', 'zlib', 'raw'] as Algo[]) {
        if (alt === a) continue;
        try {
          const out = alt === 'gzip' ? p.ungzip(data) : alt === 'zlib' ? p.inflate(data) : p.inflateRaw(data);
          if (out?.length) return { bytes: out, algo: alt };
        } catch {
          /* next */
        }
      }
    }
    throw new Error(algo === 'auto' ? 'This isn’t packed with gzip, zlib or deflate, or part of it is missing.' : `This wasn’t packed with ${ALGOS.find((x) => x.id === a)?.label}. Try Detect.`);
  }
};

/** Sizes for every method at the chosen level, for the comparison list. */
export const compareAll = async (data: Uint8Array, level: number) => {
  const rows: { algo: Algo; bytes: number }[] = [];
  for (const a of ALGOS) rows.push({ algo: a.id, bytes: (await compressBytes(data, a.id, level)).length });
  return rows;
};

/** Is it text we can show? (valid UTF-8 without many control characters) */
export const asText = (b: Uint8Array): string | null => {
  try {
    const s = new TextDecoder('utf-8', { fatal: true }).decode(b);
    let bad = 0;
    for (let i = 0; i < Math.min(s.length, 4000); i++) {
      const c = s.charCodeAt(i);
      if (c < 9 || (c > 13 && c < 32)) bad++;
    }
    return bad > 4 ? null : s;
  } catch {
    return null;
  }
};

export const encodedSize = (bytes: number, e: Encoding) => (e === 'hex' ? bytes * 2 : e === 'base64' ? Math.ceil(bytes / 3) * 4 : Math.ceil((bytes * 4) / 3));

export const formatBytes = (n: number): string => {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
};

export const SAMPLE = JSON.stringify(
  {
    shop: 'Freetool Coffee',
    menu: [
      { name: 'Flat white', price: 180, sizes: ['small', 'regular', 'large'], available: true },
      { name: 'Cold brew', price: 220, sizes: ['small', 'regular', 'large'], available: true },
      { name: 'Masala chai', price: 90, sizes: ['small', 'regular', 'large'], available: true },
      { name: 'Iced latte', price: 210, sizes: ['small', 'regular', 'large'], available: false },
      { name: 'Espresso', price: 150, sizes: ['single', 'double'], available: true },
    ],
  },
  null,
  2,
);
