/*
 * Runs GIF encode/decode jobs in a fresh worker (so a job can be cancelled by terminating it), or
 * on the main thread when workers are unavailable.
 */
import { decodeGif, encodeGif, type DecodedGif, type EncodeStats } from '../core/gif';
import type { GifOptions, TimedFrame } from '../core/types';

export class Cancelled extends Error {
  constructor() {
    super('Cancelled');
  }
}

const start = () => {
  try {
    return new Worker(new URL('./codec.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return null;
  }
};

const run = <T>(msg: unknown, transfer: Transferable[], signal: AbortSignal | undefined, onProgress: ((p: number) => void) | undefined, fallback: () => T, pick: (m: { type: string } & Record<string, unknown>) => T | undefined): Promise<T> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Cancelled());
    const w = start();
    if (!w) {
      // main thread: give the page a frame to paint first
      setTimeout(() => {
        try {
          resolve(fallback());
        } catch (e) {
          reject(e);
        }
      }, 30);
      return;
    }
    const stop = () => {
      w.terminate();
      reject(new Cancelled());
    };
    signal?.addEventListener('abort', stop, { once: true });
    w.onerror = (e) => {
      signal?.removeEventListener('abort', stop);
      w.terminate();
      // pixels already handed to the worker cannot be reused: most often the device ran out of memory
      if (transfer.length) return reject(new Error('The encoder stopped. The animation may be too large for this device: try a smaller size or fewer frames.'));
      // worker failed to load: do it here instead
      try {
        resolve(fallback());
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(e.message)));
      }
    };
    w.onmessage = (e: MessageEvent<{ type: string } & Record<string, unknown>>) => {
      const m = e.data;
      if (m.type === 'progress') {
        onProgress?.((m.done as number) / (m.total as number));
        return;
      }
      signal?.removeEventListener('abort', stop);
      w.terminate();
      if (m.type === 'error') reject(new Error(m.message as string));
      else {
        const r = pick(m);
        if (r === undefined) reject(new Error('Unexpected reply from the encoder.'));
        else resolve(r);
      }
    };
    w.postMessage(msg, transfer);
  });

/** Encodes frames to GIF. The frames' pixel buffers are transferred (do not reuse them). */
export const encodeGifAsync = (frames: TimedFrame[], options: Partial<GifOptions>, onProgress?: (p: number) => void, signal?: AbortSignal) =>
  run<{ bytes: Uint8Array; stats: EncodeStats }>(
    { type: 'encode', frames, options },
    frames.map((f) => f.data.buffer),
    signal,
    onProgress,
    () => encodeGif(frames, options, (d, t) => onProgress?.(d / t)),
    (m) => (m.type === 'encoded' ? { bytes: m.bytes as Uint8Array, stats: m.stats as EncodeStats } : undefined),
  );

export const decodeGifAsync = (bytes: Uint8Array, maxFrames: number, signal?: AbortSignal) =>
  run<DecodedGif>(
    { type: 'decode', bytes, maxFrames },
    [],
    signal,
    undefined,
    () => decodeGif(bytes, maxFrames),
    (m) => (m.type === 'decoded' ? (m.gif as DecodedGif) : undefined),
  );
