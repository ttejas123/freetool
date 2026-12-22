/* The data worker: one Workspace; each request answers once. Never logs data. */
import type { FromWorker, ToWorker } from './protocol';
import { Workspace, errorText } from './workspace';

const workspace = new Workspace();
const post = (m: FromWorker, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

// one request at a time, in order: a file being opened is never changed half-way
let queue: Promise<void> = Promise.resolve();

self.onmessage = (e: MessageEvent<ToWorker>) => {
  const { id, ...req } = e.data;
  queue = queue.then(async () => {
    try {
      const reply = await workspace.handle(req);
      post({ id, ok: true, reply }, reply.type === 'exported' ? [reply.out.bytes.buffer as ArrayBuffer] : []);
    } catch (err) {
      post({ id, ok: false, ...errorText(err) });
    }
  });
};

post({ id: 0, ready: true });
