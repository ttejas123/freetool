/*
 * Getting pictures in (browser only): images, GIFs, animated WebP/APNG, video frames, sprite
 * sheets and a sample animation. Every picture becomes an ImageBitmap "asset"; frames point at
 * assets, so editing the timeline never copies pixels.
 */
import { decodeGifAsync } from '../worker/client';

export interface Asset {
  id: string;
  bitmap: ImageBitmap;
  width: number;
  height: number;
}
export interface Imported {
  assets: Asset[];
  /** Frame durations in ms (same order as assets). */
  durations: number[];
  /** Loop count from an animated file, if it had one. */
  loop?: number;
  note?: string;
}

export const LIMITS = {
  imageBytes: 60 * 1024 * 1024,
  videoBytes: 1024 * 1024 * 1024,
  maxFrames: 1500,
  /** Total pixels kept in memory for frames (≈ 4 bytes each). */
  maxPixels: 400e6,
};

let counter = 0;
export const newId = (p = 'a') => `${p}${Date.now().toString(36)}${(counter++).toString(36)}`;

const asset = (bitmap: ImageBitmap): Asset => ({ id: newId(), bitmap, width: bitmap.width, height: bitmap.height });

export type Kind = 'gif' | 'png' | 'apng' | 'webp' | 'webp-anim' | 'jpeg' | 'image' | 'video' | 'unknown';

/** Looks at the first bytes, not just the name, to tell what a file really is. */
export const sniff = async (file: File): Promise<Kind> => {
  if (file.type.startsWith('video/')) return 'video';
  const head = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
  const str = (a: number, b: number) => String.fromCharCode(...head.subarray(a, b));
  if (str(0, 4) === 'GIF8') return 'gif';
  if (head[0] === 0x89 && str(1, 4) === 'PNG') {
    // APNG has an acTL chunk before the first IDAT
    for (let i = 8; i < head.length - 8; i++) if (str(i, i + 4) === 'acTL') return 'apng';
    return 'png';
  }
  if (str(0, 4) === 'RIFF' && str(8, 12) === 'WEBP') {
    for (let i = 12; i < head.length - 4; i++) if (str(i, i + 4) === 'ANIM') return 'webp-anim';
    return 'webp';
  }
  if (head[0] === 0xff && head[1] === 0xd8) return 'jpeg';
  if (str(4, 8) === 'ftyp' || (head[0] === 0x1a && head[1] === 0x45)) return 'video'; // MP4/MOV, WebM/MKV
  if (file.type.startsWith('image/')) return 'image';
  return 'unknown';
};

export const imageFromFile = async (file: File): Promise<Asset> => {
  if (file.size > LIMITS.imageBytes) throw new Error(`${file.name} is larger than ${LIMITS.imageBytes / 1048576} MB.`);
  try {
    return asset(await createImageBitmap(file));
  } catch {
    throw new Error(`${file.name} could not be opened as an image.`);
  }
};

/** Decodes an animated image with WebCodecs' ImageDecoder (gives fully composited frames). */
const decodeAnimated = async (file: File, type: string): Promise<Imported | null> => {
  const ID = (globalThis as unknown as { ImageDecoder?: { new (init: { data: ArrayBuffer; type: string }): ImageDecoderLike; isTypeSupported?: (t: string) => Promise<boolean> } }).ImageDecoder;
  if (!ID || (ID.isTypeSupported && !(await ID.isTypeSupported(type)))) return null;
  const dec = new ID({ data: await file.arrayBuffer(), type });
  await dec.tracks.ready;
  const track = dec.tracks.selectedTrack;
  const n = Math.min(track?.frameCount ?? 1, LIMITS.maxFrames);
  const assets: Asset[] = [];
  const durations: number[] = [];
  for (let i = 0; i < n; i++) {
    const { image } = await dec.decode({ frameIndex: i });
    assets.push(asset(await createImageBitmap(image)));
    durations.push(image.duration ? Math.max(20, image.duration / 1000) : 100);
    image.close();
  }
  const reps = track?.repetitionCount;
  dec.close();
  return { assets, durations, loop: reps === Infinity || reps === undefined ? 0 : reps + 1 };
};
interface ImageDecoderLike {
  tracks: { ready: Promise<void>; selectedTrack?: { frameCount: number; repetitionCount: number } };
  decode: (o: { frameIndex: number }) => Promise<{ image: VideoFrame & { duration: number | null } }>;
  close: () => void;
}

export const gifFromFile = async (file: File, signal?: AbortSignal): Promise<Imported> => {
  const gif = await decodeGifAsync(new Uint8Array(await file.arrayBuffer()), LIMITS.maxFrames, signal);
  const assets: Asset[] = [];
  for (const f of gif.frames) assets.push(asset(await createImageBitmap(new ImageData(new Uint8ClampedArray(f.data.buffer as ArrayBuffer), f.width, f.height))));
  return { assets, durations: gif.frames.map((f) => f.duration), loop: gif.loop };
};

/** Any supported file → frames. Videos are handled separately (they need trimming first). */
export const importFile = async (file: File, signal?: AbortSignal): Promise<Imported> => {
  const kind = await sniff(file);
  if (kind === 'gif') return gifFromFile(file, signal);
  if (kind === 'apng' || kind === 'webp-anim') {
    const anim = await decodeAnimated(file, kind === 'apng' ? 'image/png' : 'image/webp').catch(() => null);
    if (anim) return anim;
    return { assets: [await imageFromFile(file)], durations: [100], note: `This browser cannot read the frames of animated ${kind === 'apng' ? 'PNG' : 'WebP'} files, so only the first frame was added.` };
  }
  if (kind === 'video') throw new Error('Use “Video” to add a video, so you can choose the part you want.');
  if (kind === 'unknown') throw new Error(`${file.name} is not an image this tool can read.`);
  return { assets: [await imageFromFile(file)], durations: [100] };
};

/* ---------- video ---------- */

export const loadVideo = (file: File) =>
  new Promise<{ video: HTMLVideoElement; url: string }>((resolve, reject) => {
    if (file.size > LIMITS.videoBytes) return reject(new Error('This video is larger than 1 GB.'));
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.onloadeddata = () => resolve({ video, url });
    video.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('This browser cannot play that video format. MP4 (H.264) and WebM work almost everywhere.'));
    };
    video.src = url;
  });

const seek = (v: HTMLVideoElement, t: number) =>
  new Promise<void>((resolve) => {
    if (Math.abs(v.currentTime - t) < 0.001) return resolve();
    const done = () => {
      v.removeEventListener('seeked', done);
      resolve();
    };
    v.addEventListener('seeked', done);
    v.currentTime = t;
  });

/** Grabs frames between start and end (seconds) at `fps`, scaled so the long edge is at most maxSize. */
export const videoFrames = async (v: HTMLVideoElement, start: number, end: number, fps: number, maxSize: number, onProgress?: (p: number) => void, signal?: AbortSignal): Promise<Imported> => {
  const k = Math.min(1, maxSize / Math.max(v.videoWidth, v.videoHeight));
  const w = Math.max(1, Math.round(v.videoWidth * k));
  const h = Math.max(1, Math.round(v.videoHeight * k));
  const count = Math.min(LIMITS.maxFrames, Math.max(1, Math.floor((end - start) * fps)));
  if (count * w * h > LIMITS.maxPixels) throw new Error('That is too many frames at this size for your browser’s memory. Shorten the clip, lower the frame rate or the size.');
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const assets: Asset[] = [];
  for (let i = 0; i < count; i++) {
    if (signal?.aborted) {
      assets.forEach((a) => a.bitmap.close());
      throw new DOMException('Cancelled', 'AbortError');
    }
    await seek(v, Math.min(end, start + i / fps));
    ctx.drawImage(v, 0, 0, w, h);
    assets.push(asset(await createImageBitmap(c)));
    onProgress?.((i + 1) / count);
  }
  return { assets, durations: assets.map(() => 1000 / fps) };
};

/* ---------- sprite sheets ---------- */

export const sliceSheet = async (sheet: ImageBitmap, rects: { x: number; y: number; w: number; h: number }[]) =>
  Promise.all(rects.map(async (r) => asset(await createImageBitmap(sheet, r.x, r.y, r.w, r.h))));

/** Pixels of a bitmap (for grid detection). */
export const pixelsOf = (bmp: ImageBitmap, max = Infinity) => {
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k));
  c.height = Math.max(1, Math.round(bmp.height * k));
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  return ctx.getImageData(0, 0, c.width, c.height);
};

/* ---------- sample ---------- */

/** A 16-frame bouncing ball with a squash on landing, in FreeTool colours. */
export const sampleAnimation = async (): Promise<Imported> => {
  const W = 480;
  const H = 360;
  const n = 16;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  const assets: Asset[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / n;
    const bounce = Math.abs(Math.sin(t * Math.PI));
    const y = H - 70 - bounce * 210;
    const squash = bounce < 0.15 ? 1 + (0.15 - bounce) * 2.4 : 1;
    ctx.fillStyle = '#eee9ff';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#dff7a8';
    ctx.fillRect(0, H - 40, W, 40);
    // shadow
    ctx.fillStyle = 'rgba(20,16,40,0.18)';
    ctx.beginPath();
    ctx.ellipse(W / 2, H - 40, 46 * (1.2 - bounce * 0.6), 9, 0, 0, Math.PI * 2);
    ctx.fill();
    // ball
    ctx.save();
    ctx.translate(W / 2, y + 30);
    ctx.scale(squash, 1 / squash);
    ctx.fillStyle = '#5b2be0';
    ctx.beginPath();
    ctx.arc(0, -30, 44, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff55';
    ctx.beginPath();
    ctx.arc(-14, -46, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    assets.push(asset(await createImageBitmap(c)));
  }
  return { assets, durations: assets.map(() => 60), loop: 0 };
};

/* ---------- drawing frames ---------- */

export type Fit = 'contain' | 'cover' | 'stretch';

/** A background: 'transparent', a colour, or a function that paints one (gradient, picture). */
export type Paint = string | ((ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, W: number, H: number) => void);

/** Draws an asset into a W×H context using the fit mode and background. */
export const drawFrame = (ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, a: Asset, W: number, H: number, fit: Fit, background: Paint) => {
  ctx.clearRect(0, 0, W, H);
  if (typeof background === 'function') background(ctx, W, H);
  else if (background !== 'transparent') {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, W, H);
  }
  let dw = W;
  let dh = H;
  if (fit !== 'stretch') {
    const k = fit === 'contain' ? Math.min(W / a.width, H / a.height) : Math.max(W / a.width, H / a.height);
    dw = a.width * k;
    dh = a.height * k;
  }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(a.bitmap, (W - dw) / 2, (H - dh) / 2, dw, dh);
};
