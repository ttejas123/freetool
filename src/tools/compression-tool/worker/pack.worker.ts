/// <reference lib="webworker" />
/* The compression studio's worker: packing, unpacking, benchmarks and archives run here, off the page's thread. Nothing is sent anywhere. */
import { OPS, type OpName } from '@/lib/pack/ops';
import { PackLimitError } from '@/lib/pack/limits';

type Msg = { id: number; op: OpName; args: unknown[]; progress?: boolean };

const post = (m: unknown, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

/** Output buffers are handed over instead of copied. */
const buffers = (v: unknown, out: Transferable[] = [], depth = 0): Transferable[] => {
  if (depth > 3 || !v || typeof v !== 'object') return out;
  if (v instanceof Uint8Array) {
    if (v.byteOffset === 0 && v.byteLength === v.buffer.byteLength && v.buffer instanceof ArrayBuffer && !out.includes(v.buffer)) out.push(v.buffer);
    return out;
  }
  if (Array.isArray(v)) v.slice(0, 20000).forEach((x) => buffers(x, out, depth + 1));
  else for (const x of Object.values(v)) buffers(x, out, depth + 1);
  return out;
};

self.onmessage = async (e: MessageEvent<Msg>) => {
  const { id, op, args, progress } = e.data;
  try {
    const fn = OPS[op] as (...a: unknown[]) => unknown;
    if (!fn) throw new Error(`Unknown job ${op}`);
    const a = progress ? [...args, (done: number, total: number, label?: string) => post({ id, progress: [done, total, label ?? ''] })] : args;
    const result = await fn(...a);
    post({ id, ok: true, result }, buffers(result));
  } catch (err) {
    post({ id, ok: false, error: (err as Error)?.message ?? String(err), limit: err instanceof PackLimitError });
  }
};

post({ ready: true });
