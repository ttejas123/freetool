/*
 * Image recompression. Only images this code can decode exactly are touched:
 *   - JPEG (DCTDecode) in RGB or grey;
 *   - 8-bit RGB or grey images compressed with Flate (with or without PNG predictors).
 * Anything else (CMYK, indexed colours, 1-bit masks, JPEG 2000, JBIG2, images used as soft masks,
 * images with Decode arrays or colour-key masks) is left exactly as it was. An image is only
 * replaced when the new one is smaller. The pixel codec is passed in: the browser uses
 * OffscreenCanvas, tests use a stand-in.
 */
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef, type PDFObject } from 'pdf-lib';

const N = (s: string) => PDFName.of(s);

export interface Codec {
  /** Decodes a JPEG into RGBA pixels. */
  decodeJpeg: (bytes: Uint8Array) => Promise<{ width: number; height: number; data: Uint8ClampedArray }>;
  /** Encodes RGBA pixels as a JPEG at quality 0–1, scaled to `width`×`height`. */
  encodeJpeg: (img: { width: number; height: number; data: Uint8ClampedArray }, width: number, height: number, quality: number) => Promise<Uint8Array>;
}

export interface CompressOptions {
  quality: number; // 0–1
  maxSide: number; // px
  /** Leave small images alone: they gain little and suffer most. */
  minPixels?: number;
}

const inflate = async (bytes: Uint8Array) => {
  const ds = new DecompressionStream('deflate');
  const out = new Response(new Blob([new Uint8Array(bytes)]).stream().pipeThrough(ds));
  return new Uint8Array(await out.arrayBuffer());
};

/** Undoes PNG row predictors (Predictor ≥ 10). */
export const unpredict = (data: Uint8Array, width: number, colors: number, rows: number) => {
  const bpp = colors;
  const stride = width * colors;
  const out = new Uint8Array(stride * rows);
  let prev = new Uint8Array(stride);
  for (let y = 0; y < rows; y++) {
    const type = data[y * (stride + 1)];
    const row = data.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const cur = out.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0;
      const b = prev[x];
      const c = x >= bpp ? prev[x - bpp] : 0;
      let v = row[x];
      if (type === 1) v += a;
      else if (type === 2) v += b;
      else if (type === 3) v += (a + b) >> 1;
      else if (type === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      cur[x] = v & 255;
    }
    prev = cur;
  }
  return out;
};

const colorCount = (doc: PDFDocument, cs: PDFObject | undefined): 1 | 3 | 0 => {
  const c = cs instanceof PDFRef ? doc.context.lookup(cs) : cs;
  if (c === N('DeviceRGB') || c === N('CalRGB')) return 3;
  if (c === N('DeviceGray') || c === N('CalGray')) return 1;
  if (c instanceof PDFArray) {
    const kind = c.get(0);
    if (kind === N('ICCBased')) {
      const stream = doc.context.lookup(c.get(1));
      const n = stream && 'dict' in stream ? (stream as { dict: PDFDict }).dict.get(N('N')) : undefined;
      if (n instanceof PDFNumber) return n.asNumber() === 3 ? 3 : n.asNumber() === 1 ? 1 : 0;
    }
    if (kind === N('CalRGB')) return 3;
    if (kind === N('CalGray')) return 1;
  }
  return 0;
};

export const compressImages = async (doc: PDFDocument, o: CompressOptions, codec: Codec, onProgress?: (done: number, total: number) => void) => {
  const ctx = doc.context;
  const minPixels = o.minPixels ?? 40000;
  // images used as soft masks or masks of other images must keep their exact pixels
  const masks = new Set<string>();
  const images: [PDFRef, PDFRawStream][] = [];
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream) || obj.dict.get(N('Subtype')) !== N('Image')) continue;
    images.push([ref, obj]);
    for (const k of ['SMask', 'Mask']) {
      const m = obj.dict.get(N(k));
      if (m instanceof PDFRef) masks.add(m.toString());
    }
  }
  let recompressed = 0;
  let saved = 0;
  let done = 0;
  for (const [ref, img] of images) {
    onProgress?.(done++, images.length);
    const d = img.dict;
    if (masks.has(ref.toString())) continue;
    if (d.get(N('ImageMask')) || d.get(N('Decode')) || d.get(N('Mask')) instanceof PDFArray) continue;
    const w = (d.get(N('Width')) as PDFNumber | undefined)?.asNumber() ?? 0;
    const h = (d.get(N('Height')) as PDFNumber | undefined)?.asNumber() ?? 0;
    const bpc = (d.get(N('BitsPerComponent')) as PDFNumber | undefined)?.asNumber() ?? 0;
    if (!w || !h || bpc !== 8 || w * h < minPixels) continue;
    const colors = colorCount(doc, d.get(N('ColorSpace')));
    if (!colors) continue;
    let filter = d.get(N('Filter'));
    if (filter instanceof PDFArray) filter = filter.size() === 1 ? filter.get(0) : undefined;
    const before = img.contents.length;
    let pixels: { width: number; height: number; data: Uint8ClampedArray } | null = null;
    try {
      if (filter === N('DCTDecode')) {
        pixels = await codec.decodeJpeg(img.contents);
        if (pixels.width !== w || pixels.height !== h) continue;
      } else if (filter === N('FlateDecode')) {
        let raw = await inflate(img.contents);
        const parms = d.get(N('DecodeParms'));
        const pd = parms instanceof PDFRef ? ctx.lookup(parms) : parms;
        const pred = pd instanceof PDFDict ? ((pd.get(N('Predictor')) as PDFNumber | undefined)?.asNumber() ?? 1) : 1;
        if (pred >= 10) raw = unpredict(raw, w, colors, h);
        else if (pred !== 1) continue; // TIFF predictor: rare, leave it
        if (raw.length < w * h * colors) continue;
        const data = new Uint8ClampedArray(w * h * 4);
        for (let i = 0, j = 0; i < w * h; i++, j += colors) {
          data[i * 4] = raw[j];
          data[i * 4 + 1] = raw[colors === 3 ? j + 1 : j];
          data[i * 4 + 2] = raw[colors === 3 ? j + 2 : j];
          data[i * 4 + 3] = 255;
        }
        pixels = { width: w, height: h, data };
      } else continue;
    } catch {
      continue; // undecodable: keep it
    }
    const k = Math.min(1, o.maxSide / Math.max(w, h));
    const nw = Math.max(1, Math.round(w * k));
    const nh = Math.max(1, Math.round(h * k));
    let jpeg: Uint8Array;
    try {
      jpeg = await codec.encodeJpeg(pixels, nw, nh, o.quality);
    } catch {
      continue;
    }
    if (!jpeg.length || jpeg.length >= before * 0.95) continue;
    const nd = ctx.obj({
      Type: 'XObject',
      Subtype: 'Image',
      Width: nw,
      Height: nh,
      BitsPerComponent: 8,
      // canvas always writes three-channel JPEGs, grey photos included
      ColorSpace: 'DeviceRGB',
      Filter: 'DCTDecode',
    }) as PDFDict;
    for (const key of ['SMask', 'Intent', 'Interpolate', 'Metadata', 'Alternates', 'OC', 'StructParent']) {
      const v = d.get(N(key));
      if (v) nd.set(N(key), v);
    }
    ctx.assign(ref, PDFRawStream.of(nd, jpeg));
    recompressed++;
    saved += before - jpeg.length;
  }
  onProgress?.(images.length, images.length);
  return { checked: images.length, recompressed, saved };
};
