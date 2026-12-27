/* Messages between the editor and the render worker. */
import type { EditState } from '../engine/pipeline';
import type { Adjustments } from '../engine/adjust';
import type { Img } from '../engine/types';

/** Separate sources and queues: the live preview, the full-size picture (zoom and export), and thumbnails. */
export type Channel = 'preview' | 'full';

/** A 0–255 subject mask from the Background Remover's AI, any size. */
export type SubjectMask = { data: Uint8Array; width: number; height: number };

/** Thumbnail lanes: one per filter, or one per preset ("look"). Each lane cancels its own older batch. */
export type ThumbLane = 'filter' | 'look';

export type ToWorker =
  | { type: 'source'; channel: Channel | 'thumb'; img: Img }
  | { type: 'subject'; mask: SubjectMask | null }
  | { type: 'render'; channel: Channel; id: number; state: EditState }
  | { type: 'thumbs'; batch: number; adjust: Adjustments; ids: string[]; seed: number }
  | { type: 'looks'; batch: number; items: { id: string; state: EditState }[] };

export type FromWorker =
  | { type: 'rendered'; channel: Channel; id: number; img: Img; ms: number }
  | { type: 'thumb'; lane: ThumbLane; batch: number; filterId: string; img: Img }
  | { type: 'error'; channel: Channel | 'thumb'; id: number; message: string };
