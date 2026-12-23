/*
 * Everything the data tool keeps per file: the read dataset, the cleaning steps and edits, the
 * table's sort and filters, and the converted output. Runs in the worker, or on the page when
 * workers are not available. Nothing here logs cell contents.
 */
import type { Dataset } from '@/lib/data/dataset';
import { readData, writeData } from '@/lib/data/io';
import { DataError, LimitError } from '@/lib/data/limits';
import type { ReadOptions } from '@/lib/data/options';
import { applySteps, defaultSteps, viewRows, type Edits, type Result, type Steps, type View } from '@/lib/data/transform';
import { isNested, isNumeric, parseForType, typeLabel, typeWord } from '@/lib/data/types';
import { Decimal, LocalDate, TimeOfDay, Timestamp, entries, isStruct, show, type Value } from '@/lib/data/value';
import { limits as deviceLimits } from '@/lib/data/limits';
import { applyOps, type Op, type OpReport } from '@/lib/data/ops';
import { profile } from '@/lib/data/profile';
import { SqlEngine, type SqlBindings } from '@/lib/data/sql';
import { writeArrow } from '@/lib/data/writers/arrow';
import { defaultWrite } from '@/lib/data/options';
import type { ColumnInfo, Reply, Request, ResultInfo, SourceInfo, TreeNode } from './protocol';

interface Entry {
  source: Dataset;
  info: SourceInfo;
  steps: Steps;
  edits: Edits;
  /** After reading and the basic clean-up. */
  result: Result;
  ops: Op[];
  stopAt?: string;
  /** After the steps: what the table shows and exports. */
  final: Dataset;
  /** Final row → source row, or null when steps made new rows. */
  finalIds: Int32Array | null;
  reports: OpReport[];
  view: View;
  /** Output rows in table order. */
  order: Int32Array;
  /** Bumped on every change (for SQL tables). */
  version: number;
}

const CELL_CHARS = 300;
const TREE_ITEMS = 500;

const columnsOf = (ds: Dataset): ColumnInfo[] =>
  ds.columns.map((c) => {
    let empty = 0;
    for (const v of c.values) if (v === null || v === '') empty++;
    return { name: c.name, type: typeLabel(c.type), word: typeWord(c.type), numeric: isNumeric(c.type), nested: isNested(c.type), empty };
  });

const cellText = (v: Value): string | null => {
  if (v === null) return null;
  const s = show(v);
  return s.length > CELL_CHARS ? `${s.slice(0, CELL_CHARS)}…` : s;
};

const node = (key: string, v: Value, depth: number): TreeNode => {
  if (v === null) return { key, text: 'empty', kind: 'null' };
  if (typeof v === 'boolean') return { key, text: String(v), kind: 'bool' };
  if (typeof v === 'number' || typeof v === 'bigint' || v instanceof Decimal) return { key, text: show(v), kind: 'number' };
  if (v instanceof LocalDate || v instanceof Timestamp || v instanceof TimeOfDay) return { key, text: show(v), kind: 'date' };
  if (v instanceof Uint8Array) return { key, text: `${v.length} bytes`, kind: 'binary' };
  if (typeof v === 'string') return { key, text: v, kind: 'text' };
  const list = Array.isArray(v);
  const items: [string, Value][] = list ? v.map((x, i) => [String(i), x]) : isStruct(v) ? entries(v) : [];
  return {
    key,
    text: list ? `${items.length} items` : `${items.length} fields`,
    kind: list ? 'list' : 'struct',
    size: items.length,
    children: depth > 40 ? [] : items.slice(0, TREE_ITEMS).map(([k, x]) => node(k, x, depth + 1)),
  };
};

const SQL_PREVIEW = 200;

/** Steps that make or rename a column: such a column cannot be edited cell by cell. */
const madeBy = (ops: Op[], name: string) =>
  ops.some((o) => !o.off && ((o.op === 'calc' && o.name === name) || (o.op === 'rename' && o.to === name) || (o.op === 'merge' && o.name === name) || (o.op === 'split' && name.startsWith(o.column)) || o.op === 'map'));

export class Workspace {
  private entries = new Map<string, Entry>();
  private sql: SqlEngine | null;
  private limits = deviceLimits();

  constructor(openSql?: () => Promise<SqlBindings>) {
    this.sql = openSql ? new SqlEngine(openSql) : null;
  }

  private get(key: string): Entry {
    const e = this.entries.get(key);
    if (!e) throw new DataError('This file is no longer open. Add it again.');
    return e;
  }

  private resultInfo(e: Entry): ResultInfo {
    let edits = 0;
    for (const m of e.edits.values()) edits += m.size;
    return {
      rows: e.final.rows,
      columns: columnsOf(e.final),
      removed: e.result.removed,
      available: e.result.available.map((a) => ({ name: a.name, type: typeLabel(a.type) })),
      shown: e.order.length,
      edits,
      baseColumns: e.result.dataset.columns.map((c) => c.name),
      reports: e.reports,
      editable: e.finalIds !== null,
      stopAt: e.stopAt,
    };
  }

  private runOps(e: Entry) {
    let ops = e.ops;
    if (e.stopAt) {
      const k = ops.findIndex((o) => o.id === e.stopAt);
      if (k >= 0) ops = ops.slice(0, k + 1);
    }
    const r = applyOps(e.result.dataset, e.result.ids, ops, { get: (key) => (key === this.keyOf(e) ? undefined : this.entries.get(key)?.final), limits: this.limits });
    e.final = r.dataset;
    e.finalIds = r.ids;
    e.reports = r.reports;
    e.version++;
  }

  private keyOf(e: Entry) {
    for (const [k, v] of this.entries) if (v === e) return k;
    return '';
  }

  private recompute(e: Entry, deps = true) {
    e.result = applySteps(e.source, e.steps, e.edits);
    this.runOps(e);
    this.reorder(e);
    if (!deps) return;
    // files that join or append this one follow its changes (one level, so loops cannot form)
    const key = this.keyOf(e);
    for (const other of this.entries.values()) {
      if (other === e) continue;
      if (other.ops.some((o) => !o.off && ((o.op === 'join' && o.with === key) || (o.op === 'union' && o.with.includes(key))))) {
        this.runOps(other);
        this.reorder(other);
      }
    }
  }

  private reorder(e: Entry) {
    // sorting and filters refer to columns by name; drop those that are gone
    const names = new Set(e.final.columns.map((c) => c.name));
    const view: View = { search: e.view.search, filters: e.view.filters.filter((f) => names.has(f.column)), sort: e.view.sort && names.has(e.view.sort.column) ? e.view.sort : undefined };
    e.view = view;
    e.order = viewRows(e.final, view);
  }

  async handle(r: Request): Promise<Reply> {
    switch (r.type) {
      case 'open': {
        const bytes = new Uint8Array(await r.file.arrayBuffer());
        const read = await readData(bytes, r.name, r.options as ReadOptions);
        const ds = read.dataset;
        const info: SourceInfo = {
          format: read.format,
          rows: ds.rows,
          columns: columnsOf(ds),
          details: ds.meta.details,
          warnings: ds.meta.warnings,
          sheets: read.sheets,
          encoding: read.encoding,
          parquet: read.parquet,
          schema: ds.meta.schema,
        };
        const old = this.entries.get(r.key);
        const e: Entry = { source: ds, info, steps: old?.steps ?? defaultSteps(), edits: new Map(), result: null as unknown as Result, ops: old?.ops ?? [], stopAt: old?.stopAt, final: ds, finalIds: null, reports: [], view: old?.view ?? { filters: [], search: '' }, order: new Int32Array(), version: (old?.version ?? 0) + 1 };
        this.entries.set(r.key, e);
        this.recompute(e);
        return { type: 'opened', source: info, result: this.resultInfo(e) };
      }
      case 'steps': {
        const e = this.get(r.key);
        e.steps = r.steps;
        this.recompute(e);
        return { type: 'result', result: this.resultInfo(e) };
      }
      case 'ops': {
        const e = this.get(r.key);
        e.ops = r.ops;
        e.stopAt = r.stopAt;
        this.recompute(e);
        return { type: 'result', result: this.resultInfo(e) };
      }
      case 'profile': {
        const e = this.get(r.key);
        return { type: 'profile', profile: profile(e.final) };
      }
      case 'sql': {
        if (!this.sql) throw new DataError('SQL is not available in this browser.');
        await this.sql.sync(
          r.tables
            .filter((t) => this.entries.has(t.key))
            .map((t) => {
              const e = this.entries.get(t.key)!;
              return { name: t.name, version: `${t.key}:${e.version}`, dataset: () => e.final };
            }),
        );
        const t0 = performance.now();
        const ds = await this.sql.run(r.sql, this.limits);
        const ms = Math.round(performance.now() - t0);
        const w = writeArrow(ds, defaultWrite(), 'stream');
        const cells: (string | null)[][] = [];
        for (let i = 0; i < Math.min(ds.rows, SQL_PREVIEW); i++) cells.push(ds.columns.map((c) => cellText(c.values[i] ?? null)));
        return { type: 'sqlResult', bytes: w.bytes, rows: ds.rows, columns: columnsOf(ds), cells, ms };
      }
      case 'view': {
        const e = this.get(r.key);
        e.view = r.view;
        this.reorder(e);
        return { type: 'result', result: this.resultInfo(e) };
      }
      case 'rows': {
        const e = this.get(r.key);
        const ds = e.final;
        const start = Math.max(0, r.start);
        const end = Math.min(e.order.length, r.end);
        const cells: (string | null)[][] = [];
        const rows: number[] = [];
        const cols = r.columns ? r.columns.map((n) => ds.columns.find((c) => c.name === n)).filter((c) => !!c) : ds.columns;
        // copying asks for whole values; the table gets them shortened
        const text = r.full ? (v: Value) => (v === null ? null : show(v)) : cellText;
        for (let i = start; i < end; i++) {
          const row = e.order[i];
          rows.push(row);
          cells.push(cols.map((c) => text(c.values[row] ?? null)));
        }
        return { type: 'rows', window: { start, cells, rows } };
      }
      case 'cell': {
        const e = this.get(r.key);
        const c = e.final.columns.find((x) => x.name === r.column);
        if (!c) throw new DataError('That column is gone.');
        const v = c.values[r.row] ?? null;
        const editable = !isNested(c.type) && c.type.t !== 'binary' && this.sourceColumn(e, r.column) !== null;
        return { type: 'cell', text: show(v), edit: v === null ? '' : show(v), editable, type_: typeLabel(c.type) };
      }
      case 'edit': {
        const e = this.get(r.key);
        const col = this.sourceColumn(e, r.column);
        // the edit is stored before the steps, so it is read with the column's type there
        const out = e.result.dataset.columns.find((x) => x.name === r.column);
        if (col === null || !out || !e.finalIds) return { type: 'edited', result: this.resultInfo(e), error: 'This column cannot be edited.' };
        const v = parseForType(r.text, out.type);
        if (v === undefined) return { type: 'edited', result: this.resultInfo(e), error: `“${r.text.slice(0, 40)}” is not a ${typeWord(out.type)}. Leave it empty for no value.` };
        // edits are kept by source row; finalIds hold positions in the cleaned table
        const src = e.finalIds[r.row];
        let m = e.edits.get(src);
        if (!m) e.edits.set(src, (m = new Map()));
        m.set(col, v);
        this.recompute(e);
        return { type: 'edited', result: this.resultInfo(e) };
      }
      case 'undoEdits': {
        const e = this.get(r.key);
        e.edits.clear();
        this.recompute(e);
        return { type: 'result', result: this.resultInfo(e) };
      }
      case 'tree': {
        const e = this.get(r.key);
        const ds = e.final;
        const fields: [string, Value][] = ds.columns.map((c) => [c.name, c.values[r.row] ?? null]);
        const n: TreeNode = { key: `Row ${r.row + 1}`, text: `${fields.length} fields`, kind: 'struct', size: fields.length, children: fields.map(([k, v]) => node(k, v, 1)) };
        return { type: 'tree', node: n };
      }
      case 'export': {
        const e = this.get(r.key);
        // the table's filters and sort apply only when asked
        const ds = r.all ? e.final : { ...e.final, rows: e.order.length, columns: e.final.columns.map((c) => ({ ...c, values: Array.from(e.order, (i) => c.values[i]) })) };
        const w = await writeData(ds, r.format, r.options);
        let preview: string | undefined;
        let previewCut = false;
        if (r.preview > 0) {
          const part = w.bytes.subarray(0, r.preview);
          const enc = r.options.encoding.startsWith('utf-16') ? r.options.encoding.replace('-bom', '') : r.options.encoding === 'windows-1252' || r.options.encoding === 'iso-8859-1' ? r.options.encoding : 'utf-8';
          preview = new TextDecoder(enc).decode(part);
          previewCut = w.bytes.length > r.preview;
        }
        return { type: 'exported', out: { bytes: w.bytes, rows: w.rows, losses: w.losses, preview, previewCut } };
      }
      case 'convert': {
        // one file through read, Clean, steps and write, kept nowhere (Quick mode, many at once)
        const read = await readData(new Uint8Array(await r.file.arrayBuffer()), r.name, r.options);
        const cleaned = applySteps(read.dataset, r.clean, new Map());
        const done = applyOps(cleaned.dataset, null, r.ops, { get: () => undefined, limits: this.limits });
        const w = await writeData(done.dataset, r.format, r.write);
        const on = r.ops.filter((o) => !o.off);
        const skipped = done.reports.flatMap((x) => (x.error ? [{ step: on.findIndex((o) => o.id === x.id) + 1, error: x.error }] : []));
        return { type: 'converted', out: { bytes: w.bytes, rows: w.rows, losses: w.losses, previewCut: false }, skipped };
      }
      case 'unpack': {
        const { unpack } = await import('@/lib/data/archive');
        const out = unpack(new Uint8Array(await r.file.arrayBuffer()), r.name, this.limits);
        return { type: 'unpacked', files: out.files, skipped: out.skipped };
      }
      case 'close':
        this.entries.delete(r.key);
        return { type: 'closed' };
    }
  }

  /** Column name before renaming (edits are kept by source name), or null for a column made by flattening that no longer exists. */
  private sourceColumn(e: Entry, output: string): string | null {
    if (!e.finalIds || madeBy(e.ops, output)) return null;
    const choice = e.steps.columns.find((c) => c.keep && c.label === output);
    const name = choice ? choice.name : output;
    return e.result.available.some((a) => a.name === name) ? name : null;
  }
}

export const errorText = (err: unknown): { error: string; limit?: boolean } => {
  if (err instanceof LimitError) return { error: err.message, limit: true };
  if (err instanceof DataError) return { error: err.message };
  // unknown errors: say what failed without echoing any data
  return { error: 'Something went wrong while working on this file. Try again, or try a different format option.' };
};
