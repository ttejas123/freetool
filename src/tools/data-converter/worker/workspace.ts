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
import type { ColumnInfo, Reply, Request, ResultInfo, SourceInfo, TreeNode } from './protocol';

interface Entry {
  source: Dataset;
  info: SourceInfo;
  steps: Steps;
  edits: Edits;
  result: Result;
  view: View;
  /** Output rows in table order. */
  order: Int32Array;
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

export class Workspace {
  private entries = new Map<string, Entry>();

  private get(key: string): Entry {
    const e = this.entries.get(key);
    if (!e) throw new DataError('This file is no longer open. Add it again.');
    return e;
  }

  private resultInfo(e: Entry): ResultInfo {
    let edits = 0;
    for (const m of e.edits.values()) edits += m.size;
    return {
      rows: e.result.dataset.rows,
      columns: columnsOf(e.result.dataset),
      removed: e.result.removed,
      available: e.result.available.map((a) => ({ name: a.name, type: typeLabel(a.type) })),
      shown: e.order.length,
      edits,
    };
  }

  private recompute(e: Entry) {
    e.result = applySteps(e.source, e.steps, e.edits);
    this.reorder(e);
  }

  private reorder(e: Entry) {
    // sorting and filters refer to columns by name; drop those that are gone
    const names = new Set(e.result.dataset.columns.map((c) => c.name));
    const view: View = { search: e.view.search, filters: e.view.filters.filter((f) => names.has(f.column)), sort: e.view.sort && names.has(e.view.sort.column) ? e.view.sort : undefined };
    e.view = view;
    e.order = viewRows(e.result.dataset, view);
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
        const e: Entry = { source: ds, info, steps: old?.steps ?? defaultSteps(), edits: new Map(), result: null as unknown as Result, view: old?.view ?? { filters: [], search: '' }, order: new Int32Array() };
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
      case 'view': {
        const e = this.get(r.key);
        e.view = r.view;
        this.reorder(e);
        return { type: 'result', result: this.resultInfo(e) };
      }
      case 'rows': {
        const e = this.get(r.key);
        const ds = e.result.dataset;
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
        const c = e.result.dataset.columns.find((x) => x.name === r.column);
        if (!c) throw new DataError('That column is gone.');
        const v = c.values[r.row] ?? null;
        const editable = !isNested(c.type) && c.type.t !== 'binary' && this.sourceColumn(e, r.column) !== null;
        return { type: 'cell', text: show(v), edit: v === null ? '' : show(v), editable, type_: typeLabel(c.type) };
      }
      case 'edit': {
        const e = this.get(r.key);
        const col = this.sourceColumn(e, r.column);
        const out = e.result.dataset.columns.find((x) => x.name === r.column);
        if (col === null || !out) return { type: 'edited', result: this.resultInfo(e), error: 'This column cannot be edited.' };
        const v = parseForType(r.text, out.type);
        if (v === undefined) return { type: 'edited', result: this.resultInfo(e), error: `“${r.text.slice(0, 40)}” is not a ${typeWord(out.type)}. Leave it empty for no value.` };
        const src = e.result.ids[r.row];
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
        const ds = e.result.dataset;
        const fields: [string, Value][] = ds.columns.map((c) => [c.name, c.values[r.row] ?? null]);
        const n: TreeNode = { key: `Row ${r.row + 1}`, text: `${fields.length} fields`, kind: 'struct', size: fields.length, children: fields.map(([k, v]) => node(k, v, 1)) };
        return { type: 'tree', node: n };
      }
      case 'export': {
        const e = this.get(r.key);
        // the table's filters and sort apply only when asked
        const ds = r.all ? e.result.dataset : { ...e.result.dataset, rows: e.order.length, columns: e.result.dataset.columns.map((c) => ({ ...c, values: Array.from(e.order, (i) => c.values[i]) })) };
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
      case 'close':
        this.entries.delete(r.key);
        return { type: 'closed' };
    }
  }

  /** Column name before renaming (edits are kept by source name), or null for a column made by flattening that no longer exists. */
  private sourceColumn(e: Entry, output: string): string | null {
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
