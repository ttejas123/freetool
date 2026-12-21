/*
 * The tracing job, shared by the worker and the main-thread fallback. Keeps the source image and
 * the last prepared (preprocessed) image, so changing only trace settings skips preprocessing.
 */
import type { Preprocess, Raster, SwatchInfo, TraceSettings } from '../core/types';
import { preprocess } from '../core/preprocess';
import { extractPalette } from '../core/quantize';
import { traceRaster } from '../core/trace';
import { analyzeImage } from '../core/analyze';
import { toHex } from '../core/color';
import type { FromWorker } from './protocol';

/** Pixels traced at most (keeps memory and time bounded whatever the detail setting). */
export const MAX_TRACE_PIXELS = 4_000_000;

export const createRunner = (post: (m: FromWorker, transfer?: Transferable[]) => void) => {
  let source: Raster | null = null;
  let cache: { key: string; raster: Raster; palette: SwatchInfo[] } | null = null;

  const setSource = (r: Raster) => {
    source = r;
    cache = null;
    post({ type: 'analysis', analysis: analyzeImage(r) });
  };

  const trace = (id: number, pre: Preprocess, s: TraceSettings) => {
    if (!source) {
      post({ type: 'error', id, message: 'No image loaded' });
      return;
    }
    try {
      const nearest = s.engine === 'pixel';
      const aspect = source.width / source.height;
      // longest side, capped so width × height stays under the pixel budget
      const byBudget = Math.floor(Math.sqrt(MAX_TRACE_PIXELS * Math.max(aspect, 1 / aspect)));
      const side = Math.max(16, Math.min(s.detail, byBudget));
      const key = JSON.stringify([pre, side, nearest]);
      if (!cache || cache.key !== key) {
        post({ type: 'progress', id, stage: 'Preparing image', done: 0 });
        const raster = preprocess(source, pre, side, nearest);
        const palette = extractPalette(raster, 10).map((p) => ({ color: toHex(p.c), share: p.share }));
        cache = { key, raster, palette };
      }
      const copy = new Uint8ClampedArray(cache.raster.data);
      post({ type: 'prepared', id, raster: { width: cache.raster.width, height: cache.raster.height, data: copy }, palette: cache.palette }, [copy.buffer]);
      let last = 0;
      const result = traceRaster(cache.raster, s, (stage, done) => {
        const t = Date.now();
        if (t - last > 60 || done >= 1) {
          last = t;
          post({ type: 'progress', id, stage, done });
        }
      });
      post({ type: 'result', id, result });
    } catch (e) {
      post({ type: 'error', id, message: e instanceof Error ? e.message : 'Tracing failed' });
    }
  };

  return { setSource, trace };
};
