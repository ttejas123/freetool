/* The data worker: one Workspace; each request answers once. Never logs data. */
import type { SqlBindings } from '@/lib/data/sql';
import type { FromWorker, ToWorker } from './protocol';
import { Workspace, errorText } from './workspace';

/** DuckDB in this worker (single-thread build), loaded on the first query from this site. */
const openSql = async (): Promise<SqlBindings> => {
  const duck = await import('duckdb-wasm-blocking');
  const base = `${self.location.origin}/wasm/duckdb/`;
  const db = await duck.createDuckDB({ mvp: { mainModule: `${base}duckdb-mvp.wasm`, mainWorker: '' }, eh: { mainModule: `${base}duckdb-eh.wasm`, mainWorker: '' } }, new duck.VoidLogger(), duck.BROWSER_RUNTIME);
  await db.instantiate();
  const c = db.connect();
  return {
    query: (sql) => c.useUnsafe((b, id) => b.runQuery(id, sql)),
    insertArrow: (name, bytes) => c.insertArrowFromIPCStream(bytes, { name }),
  };
};

const workspace = new Workspace(openSql);
const post = (m: FromWorker, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

// one request at a time, in order: a file being opened is never changed half-way
let queue: Promise<void> = Promise.resolve();

self.onmessage = (e: MessageEvent<ToWorker>) => {
  const { id, ...req } = e.data;
  queue = queue.then(async () => {
    try {
      const reply = await workspace.handle(req);
      post({ id, ok: true, reply }, reply.type === 'exported' || reply.type === 'converted' ? [reply.out.bytes.buffer as ArrayBuffer] : reply.type === 'sqlResult' ? [reply.bytes.buffer as ArrayBuffer] : reply.type === 'unpacked' ? [...new Set(reply.files.map((f) => f.bytes.buffer as ArrayBuffer))] : []);
    } catch (err) {
      post({ id, ok: false, ...errorText(err) });
    }
  });
};

post({ id: 0, ready: true });
