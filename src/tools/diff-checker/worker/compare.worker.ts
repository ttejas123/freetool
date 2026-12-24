/// <reference lib="webworker" />
/* The Diff Checker's worker: every comparison runs here, off the page's thread. Nothing is sent anywhere. */
import { OPS, type OpName } from '@/lib/compare/ops';

type Msg = { id: number; op: OpName; args: unknown[] };

const post = (m: unknown, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

/** Large pixel buffers are handed over instead of copied. */
const transferables = (v: unknown): Transferable[] => {
  if (v && typeof v === 'object' && 'image' in v && (v as { image: unknown }).image instanceof Uint8ClampedArray) return [((v as { image: Uint8ClampedArray }).image.buffer as ArrayBuffer)];
  return [];
};

self.onmessage = async (e: MessageEvent<Msg>) => {
  const { id, op, args } = e.data;
  try {
    const fn = OPS[op] as (...a: unknown[]) => unknown;
    if (!fn) throw new Error(`Unknown job ${op}`);
    const result = await fn(...args);
    post({ id, ok: true, result }, transferables(result));
  } catch (err) {
    const x = err as Error & { line?: number; column?: number; side?: string };
    post({ id, ok: false, error: x?.message ?? String(err), line: x?.line, column: x?.column, side: x?.side });
  }
};

post({ ready: true });
