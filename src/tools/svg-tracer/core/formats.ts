/*
 * File checks before anything is decoded: the real format from the file's first bytes (not its name),
 * and the pixel size from the header, so huge "decompression bomb" images are refused up front.
 */

export type ImageFormat = 'png' | 'jpeg' | 'gif' | 'webp' | 'bmp' | 'tiff' | 'svg';

export const FORMAT_LABEL: Record<ImageFormat, string> = { png: 'PNG', jpeg: 'JPEG', gif: 'GIF', webp: 'WebP', bmp: 'BMP', tiff: 'TIFF', svg: 'SVG' };

export const MAX_FILE_BYTES = 40 * 1024 * 1024;
/** Decoded pixels allowed (about 50 megapixels). */
export const MAX_PIXELS = 50_000_000;
/** The working copy is scaled down to this longest side; tracing never needs more. */
export const WORK_MAX_SIDE = 4096;

export const ACCEPT = 'image/png,image/jpeg,image/gif,image/webp,image/bmp,image/tiff,image/svg+xml,.png,.jpg,.jpeg,.gif,.webp,.bmp,.tif,.tiff,.svg';

const starts = (b: Uint8Array, sig: number[], at = 0) => sig.every((v, i) => b[at + i] === v);

export const sniffFormat = (b: Uint8Array): ImageFormat | null => {
  if (starts(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (starts(b, [0xff, 0xd8, 0xff])) return 'jpeg';
  if (starts(b, [0x47, 0x49, 0x46, 0x38])) return 'gif';
  if (starts(b, [0x52, 0x49, 0x46, 0x46]) && starts(b, [0x57, 0x45, 0x42, 0x50], 8)) return 'webp';
  if (starts(b, [0x42, 0x4d])) return 'bmp';
  if (starts(b, [0x49, 0x49, 0x2a, 0x00]) || starts(b, [0x4d, 0x4d, 0x00, 0x2a])) return 'tiff';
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
      const chunk = String.fromCharCode(b[12], b[13], b[14], b[15]);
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
  } catch {
    return null;
  }
  return null;
};

export type FileCheck = { ok: true; format: ImageFormat; width: number | null; height: number | null } | { ok: false; error: string };

/** Everything that can be said about a file from its bytes, before decoding. */
export const checkFile = (b: Uint8Array, bytes: number): FileCheck => {
  if (bytes === 0) return { ok: false, error: 'The file is empty.' };
  if (bytes > MAX_FILE_BYTES) return { ok: false, error: `The file is ${(bytes / 1024 / 1024).toFixed(1)} MB; the limit is ${MAX_FILE_BYTES / 1024 / 1024} MB.` };
  const format = sniffFormat(b);
  if (!format) return { ok: false, error: 'This isn’t a supported image. Use PNG, JPG, WebP, GIF, BMP, TIFF or SVG.' };
  const size = format === 'svg' ? null : headerSize(b, format);
  if (size) {
    if (!size.width || !size.height) return { ok: false, error: 'The image header says it has no pixels; the file may be damaged.' };
    if (size.width * size.height > MAX_PIXELS) {
      return { ok: false, error: `The image is ${size.width}×${size.height} (${Math.round((size.width * size.height) / 1e6)} megapixels); the limit is ${MAX_PIXELS / 1e6} megapixels.` };
    }
  }
  return { ok: true, format, width: size?.width ?? null, height: size?.height ?? null };
};
