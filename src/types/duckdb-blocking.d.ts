/* The DuckDB single-thread browser build, reached through the alias in next.config.ts. Only the parts we use. */
declare module 'duckdb-wasm-blocking' {
  export interface DuckDBBundles {
    mvp: { mainModule: string; mainWorker: string };
    eh?: { mainModule: string; mainWorker: string };
  }
  export interface Bindings {
    runQuery(conn: number, text: string): Uint8Array;
  }
  export interface Connection {
    useUnsafe<R>(callback: (bindings: Bindings, conn: number) => R): R;
    insertArrowFromIPCStream(buffer: Uint8Array, options: { name: string }): void;
  }
  export interface DuckDB {
    instantiate(): Promise<unknown>;
    connect(): Connection;
  }
  export class VoidLogger {}
  export const BROWSER_RUNTIME: unknown;
  export function createDuckDB(bundles: DuckDBBundles, logger: VoidLogger, runtime: unknown): Promise<DuckDB>;
}
