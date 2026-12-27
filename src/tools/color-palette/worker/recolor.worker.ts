/// <reference lib="webworker" />
/* Recolours pictures off the main thread. */
import type { Img } from '../../image-filter/engine/types';
import type { RecolorOptions } from '../engine/recolor';
import { runRecolor, type MaskSpec } from './recolor';

self.onmessage = (e: MessageEvent<{ id: number; img: Img; options: RecolorOptions; mask: MaskSpec }>) => {
  const { id, img, options, mask } = e.data;
  try {
    const out = runRecolor(img, options, mask);
    (self as unknown as Worker).postMessage({ id, img: out }, [out.data.buffer]);
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: (err as Error).message || 'Could not recolour the picture.' });
  }
};
