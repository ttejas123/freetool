/*
 * Image file checks shared by the image tools, run before anything is decoded:
 *   - the real format from the file's first bytes (not its name or MIME type),
 *   - the pixel size from the header, so huge "decompression bomb" images are refused up front,
 *   - the EXIF orientation of photos (browsers turn the picture upright when decoding).
 * Pure functions on bytes: they run in the page, in workers and in Node tests.
 */

export type ImageFormat = 'png' | 'jpeg' | 'gif' | 'webp' | 'bmp' | 'tiff' | 'svg' | 'avif' | 'heic';

export const FORMAT_LABEL: Record<ImageFormat, string> = {
  png: 'PNG',
  jpeg: 'JPEG',
  gif: 'GIF',
  webp: 'WebP',
  bmp: 'BMP',
  tiff: 'TIFF',
  svg: 'SVG',
  avif: 'AVIF',
  heic: 'HEIC',
};

export const MAX_FILE_BYTES = 40 * 1024 * 1024;
/** Decoded pixels allowed (about 50 megapixels). */
export const MAX_PIXELS = 50_000_000;

const starts = (b: Uint8Array, sig: number[], at = 0) => sig.every((v, i) => b[at + i] === v);
const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));

/** ISO-BMFF "ftyp" brands (AVIF and HEIC). */
const ftypBrands = (b: Uint8Array): string[] => {
  if (b.length < 16 || ascii(b, 4, 4) !== 'ftyp') return [];
  const size = Math.min(b.length, ((b[0] << 24) >>> 0) + (b[1] << 16) + (b[2] << 8) + b[3] || 32);
  const brands = [ascii(b, 8, 4)];
  for (let i = 16; i + 4 <= size; i += 4) brands.push(ascii(b, i, 4));
  return brands;
};

export const sniffFormat = (b: Uint8Array): ImageFormat | null => {
  if (starts(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (starts(b, [0xff, 0xd8, 0xff])) return 'jpeg';
  if (starts(b, [0x47, 0x49, 0x46, 0x38])) return 'gif';
  if (starts(b, [0x52, 0x49, 0x46, 0x46]) && starts(b, [0x57, 0x45, 0x42, 0x50], 8)) return 'webp';
  if (starts(b, [0x42, 0x4d])) return 'bmp';
  if (starts(b, [0x49, 0x49, 0x2a, 0x00]) || starts(b, [0x4d, 0x4d, 0x00, 0x2a])) return 'tiff';
  const brands = ftypBrands(b);
  if (brands.some((x) => x === 'avif' || x === 'avis')) return 'avif';
  if (brands.some((x) => ['heic', 'heix', 'hevc', 'heim', 'heis', 'mif1', 'msf1'].includes(x))) return 'heic';
  // SVG: text whose first tag (after an optional BOM, XML declaration and comments) is <svg
  const head = new TextDecoder('utf-8', { fatal: false }).decode(b.subarray(0, 4096)).replace(/^\uFEFF/, '');
  const text = head.replace(/<\?xml[\s\S]*?\?>/, '').replace(/<!--[\s\S]*?-->/g, '').trimStart();
  if (/^<svg[\s>]/i.test(text)) return 'svg';
  return null;
};

const u16be = (b: Uint8Array, i: number) => (b[i] << 8) | b[i + 1];
const u16le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8);
const u32be = (b: Uint8Array, i: number) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
const i32le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24);

/** Pixel size from the file header, or null when it can't be read (the decoder then has the final say). */
export const headerSize = (b: Uint8Array, f: ImageFormat): { width: number; height: number } | null => {
  try {
    if (f === 'png' && b.length >= 24) return { width: u32be(b, 16), height: u32be(b, 20) };
    if (f === 'gif' && b.length >= 10) return { width: u16le(b, 6), height: u16le(b, 8) };
    if (f === 'bmp' && b.length >= 26) return { width: Math.abs(i32le(b, 18)), height: Math.abs(i32le(b, 22)) };
    if (f === 'webp' && b.length >= 30) {
      const chunk = ascii(b, 12, 4);
      if (chunk === 'VP8X') return { width: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), height: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
      if (chunk === 'VP8L') {
        const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
        return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
      }
      if (chunk === 'VP8 ') return { width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff };
    }
    if (f === 'jpeg') {
      let i = 2;
      while (i + 9 < b.length) {
        if (b[i] !== 0xff) return null;
        const marker = b[i + 1];
        if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
          i += 2;
          continue;
        }
        const len = u16be(b, i + 2);
        // start-of-frame markers (not DHT C4, JPG C8, DAC CC)
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { width: u16be(b, i + 7), height: u16be(b, i + 5) };
        i += 2 + len;
      }
    }
    if (f === 'avif' || f === 'heic') {
      // the largest "ispe" (image spatial extents) box: the main image, not a thumbnail
      let best: { width: number; height: number } | null = null;
      for (let i = 4; i + 16 <= b.length; i++) {
        if (b[i] === 0x69 && b[i + 1] === 0x73 && b[i + 2] === 0x70 && b[i + 3] === 0x65) {
          const width = u32be(b, i + 8);
          const height = u32be(b, i + 12);
          if (width && height && (!best || width * height > best.width * best.height)) best = { width, height };
        }
      }
      return best;
    }
  } catch {
    return null;
  }
  return null;
};

/**
 * EXIF orientation (1–8) of a JPEG, or 1 when there is none. 1 is upright; 3 is turned 180°;
 * 6 and 8 are turned 90° (portrait photos from phones); 2, 4, 5, 7 are mirrored.
 */
export const exifOrientation = (b: Uint8Array): number => {
  if (!starts(b, [0xff, 0xd8])) return 1;
  let i = 2;
  while (i + 4 < b.length) {
    if (b[i] !== 0xff) return 1;
    const marker = b[i + 1];
    const len = u16be(b, i + 2);
    if (marker === 0xda) return 1; // image data starts: no EXIF before it
    if (marker === 0xe1 && ascii(b, i + 4, 4) === 'Exif') {
      const t = i + 10; // TIFF header
      if (t + 8 > b.length) return 1;
      const le = b[t] === 0x49;
      const r16 = (o: number) => (le ? u16le(b, o) : u16be(b, o));
      const r32 = (o: number) => (le ? (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0 : u32be(b, o));
      const ifd = t + r32(t + 4);
      if (ifd + 2 > b.length) return 1;
      const n = r16(ifd);
      for (let k = 0; k < n; k++) {
        const e = ifd + 2 + k * 12;
        if (e + 10 > b.length) return 1;
        if (r16(e) === 0x0112) {
          const v = r16(e + 8);
          return v >= 1 && v <= 8 ? v : 1;
        }
      }
      return 1;
    }
    i += 2 + len;
  }
  return 1;
};

export const ORIENTATION_LABEL: Record<number, string> = {
  1: 'upright',
  2: 'mirrored',
  3: 'rotated 180°',
  4: 'flipped vertically',
  5: 'mirrored and rotated 90°',
  6: 'rotated 90°',
  7: 'mirrored and rotated 270°',
  8: 'rotated 270°',
};

export type FileCheck = { ok: true; format: ImageFormat; width: number | null; height: number | null } | { ok: false; error: string };

export interface CheckOptions {
  /** Formats this tool accepts (default: every raster format plus SVG, but not HEIC). */
  allow?: ImageFormat[];
  maxBytes?: number;
  maxPixels?: number;
}

const DEFAULT_ALLOW: ImageFormat[] = ['png', 'jpeg', 'gif', 'webp', 'bmp', 'tiff', 'svg', 'avif'];

const listFormats = (allow: ImageFormat[]) => {
  const names = allow.map((f) => FORMAT_LABEL[f].replace('JPEG', 'JPG'));
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}` : names[0];
};

/** Everything that can be said about a file from its bytes, before decoding. */
export const checkFile = (b: Uint8Array, bytes: number, opts: CheckOptions = {}): FileCheck => {
  const allow = opts.allow ?? DEFAULT_ALLOW;
  const maxBytes = opts.maxBytes ?? MAX_FILE_BYTES;
  const maxPixels = opts.maxPixels ?? MAX_PIXELS;
  if (bytes === 0) return { ok: false, error: 'The file is empty.' };
  if (bytes > maxBytes) return { ok: false, error: `The file is ${(bytes / 1024 / 1024).toFixed(1)} MB; the limit is ${maxBytes / 1024 / 1024} MB.` };
  const format = sniffFormat(b);
  if (!format || !allow.includes(format)) {
    if (format === 'svg') return { ok: false, error: 'SVG files are vector drawings. Open them in SVG Tracer, or save them as PNG first.' };
    return { ok: false, error: `This isn’t a supported image. Use ${listFormats(allow)}.` };
  }
  const size = format === 'svg' ? null : headerSize(b, format);
  if (size) {
    if (!size.width || !size.height) return { ok: false, error: 'The image header says it has no pixels; the file may be damaged.' };
    if (size.width * size.height > maxPixels) {
      return { ok: false, error: `The image is ${size.width}×${size.height} (${Math.round((size.width * size.height) / 1e6)} megapixels); the limit is ${Math.round(maxPixels / 1e6)} megapixels.` };
    }
  }
  return { ok: true, format, width: size?.width ?? null, height: size?.height ?? null };
};
