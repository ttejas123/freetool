/* Encodes and decodes GIFs off the main thread. One job at a time; the page cancels by terminating. */
import { decodeGif, encodeGif } from '../core/gif';
import type { GifOptions, TimedFrame } from '../core/types';

type In = { type: 'encode'; frames: TimedFrame[]; options: Partial<GifOptions> } | { type: 'decode'; bytes: Uint8Array; maxFrames: number };

const post = (m: unknown, t: Transferable[] = []) => (self as unknown as Worker).postMessage(m, t);

self.onmessage = (e: MessageEvent<In>) => {
  const m = e.data;
  try {
    if (m.type === 'encode') {
      const { bytes, stats } = encodeGif(m.frames, m.options, (done, total) => post({ type: 'progress', done, total }));
      post({ type: 'encoded', bytes, stats }, [bytes.buffer]);
    } else {
      const gif = decodeGif(m.bytes, m.maxFrames);
      post({ type: 'decoded', gif }, gif.frames.map((f) => f.data.buffer));
    }
  } catch (err) {
    post({ type: 'error', message: (err as Error).message });
  }
};
