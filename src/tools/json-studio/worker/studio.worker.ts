/// <reference lib="webworker" />
/* The studio's worker: parses, formats, queries, converts and compares off the page's thread. */
import { OPS, type OpName } from '@/lib/devdata/ops';
import { packDeep, unpackDeep } from '@/lib/devdata/wire';

type Msg = { id: number; op: OpName; args: unknown };

self.onmessage = async (e: MessageEvent<Msg>) => {
  const { id, op, args } = e.data;
  try {
    const fn = OPS[op] as (...a: unknown[]) => unknown;
    if (!fn) throw new Error(`Unknown job ${op}`);
    const result = await fn(...(unpackDeep(args) as unknown[]));
    (self as unknown as Worker).postMessage({ id, ok: true, result: packDeep(result) });
  } catch (err) {
    const e2 = err as Error & { line?: number; column?: number };
    (self as unknown as Worker).postMessage({ id, ok: false, error: e2?.message ?? String(err), line: e2?.line, column: e2?.column });
  }
};

(self as unknown as Worker).postMessage({ ready: true });
