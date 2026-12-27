/* Types the Data Converter needs: the parts of sql.js 1.17 it uses (the package ships none), and pdf.js minified builds. */
declare module 'sql.js' {
  type SqlValue = number | bigint | string | Uint8Array | null;
  interface QueryExecResult {
    columns: string[];
    values: SqlValue[][];
  }
  interface Statement {
    step(): boolean;
    get(params?: null, config?: { useBigInt?: boolean }): SqlValue[];
    getColumnNames(): string[];
    run(values?: SqlValue[]): void;
    free(): boolean;
  }
  interface Database {
    exec(sql: string): QueryExecResult[];
    run(sql: string): Database;
    prepare(sql: string): Statement;
    export(): Uint8Array;
    close(): void;
  }
  interface SqlJsStatic {
    Database: new (data?: Uint8Array) => Database;
  }
  export default function initSqlJs(config?: { locateFile?: (file: string) => string }): Promise<SqlJsStatic>;
}

declare module 'pdfjs-dist/legacy/build/pdf.worker.min.mjs' {
  export const WorkerMessageHandler: unknown;
}

declare module 'pdfjs-dist/legacy/build/pdf.min.mjs';
