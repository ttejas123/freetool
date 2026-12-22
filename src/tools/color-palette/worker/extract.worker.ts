/// <reference lib="webworker" />
/* Runs colour extraction off the main thread. */
import { extractPalette, type ExtractOptions } from '../engine/extract';

self.onmessage = (e: MessageEvent<{ id: number; data: Uint8ClampedArray; width: number; height: number; options: ExtractOptions; keep?: Uint8Array | null }>) => {
  const { id, data, width, height, options, keep } = e.data;
  try {
    const result = extractPalette(data, width, height, options, keep);
    (self as unknown as Worker).postMessage({ id, result });
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: (err as Error).message || 'Could not read the colours.' });
  }
};
