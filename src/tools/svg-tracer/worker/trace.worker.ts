/* Tracing worker: preprocessing and tracing run here so the page stays responsive. */
import { createRunner } from './run';
import type { FromWorker, ToWorker } from './protocol';

const ctx = self as unknown as { postMessage: (m: FromWorker, transfer?: Transferable[]) => void; onmessage: ((e: MessageEvent<ToWorker>) => void) | null };

const runner = createRunner((m, transfer) => ctx.postMessage(m, transfer ?? []));

ctx.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'source') runner.setSource(m.raster);
  else if (m.type === 'trace') runner.trace(m.id, m.pre, m.settings);
};
