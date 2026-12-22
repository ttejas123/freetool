/* Messages between the editor and the render worker. */
import type { EditState } from '../engine/pipeline';
import type { Adjustments } from '../engine/adjust';
import type { Img } from '../engine/types';

/** Separate sources and queues: the live preview, the full-size picture (zoom and export), and thumbnails. */
export type Channel = 'preview' | 'full';

export type ToWorker =
  | { type: 'source'; channel: Channel | 'thumb'; img: Img }
  | { type: 'render'; channel: Channel; id: number; state: EditState }
  | { type: 'thumbs'; batch: number; adjust: Adjustments; ids: string[]; seed: number };

export type FromWorker =
  | { type: 'rendered'; channel: Channel; id: number; img: Img; ms: number }
  | { type: 'thumb'; batch: number; filterId: string; img: Img }
  | { type: 'error'; channel: Channel | 'thumb'; id: number; message: string };
