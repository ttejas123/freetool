/*
 * CSV, TSV and spreadsheet comparison.
 *
 * Reading keeps cells as written: CSV cells are always text (so "007" stays "007"), spreadsheets
 * keep the cached value, the formula, the number format and the formatted text of each cell.
 * Formulas are compared as text; nothing is recalculated, so a changed formula whose cached result
 * is the same is reported as "formula changed", and a cached value that differs under the same
 * formula as "result changed".
 *
 * Rows are matched by key columns (one or several), or, without keys, by position with an
 * insert/delete alignment. Columns are matched by header name or by position.
 */
import { diffLines } from './anchored';
import { csvCell } from './structure';
import { CompareError } from './rules';

export interface Cell {
  /** Text used for comparison and display: the CSV text, or the cached value as text. */
  v: string;
  /** Formula without the leading "=". */
  f?: string;
  /** Number format, e.g. "0.00%". */
  z?: string;
  /** Text as the spreadsheet shows it (formatted). */
  w?: string;
  /** s text, n number, b boolean, d date, e error, z empty. */
  t: 's' | 'n' | 'b' | 'd' | 'e' | 'z';
}

export interface Sheet {
  name: string;
  rows: Cell[][];
}

export interface Workbook {
  sheets: Sheet[];
  format: string;
}

export const MAX_CELLS = 5_000_000;

const empty: Cell = { v: '', t: 'z' };

/* ---------------- reading ---------------- */

export const readCsv = async (text: string, name = 'data.csv', delimiter = ''): Promise<Workbook> => {
  const Papa = (await import('papaparse')).default;
  const res = Papa.parse<string[]>(text.replace(/^\uFEFF/, ''), { delimiter: delimiter || (/\.tsv$|\.tab$/i.test(name) ? '\t' : ''), skipEmptyLines: false });
  const rows = res.data;
  if (rows.length && rows[rows.length - 1].length === 1 && rows[rows.length - 1][0] === '') rows.pop();
  let cells = 0;
  for (const r of rows) cells += r.length;
  if (cells > MAX_CELLS) throw new CompareError(`This file has ${cells.toLocaleString()} cells; the browser limit here is ${MAX_CELLS.toLocaleString()}.`);
  return { format: /\t/.test(res.meta.delimiter) ? 'TSV' : 'CSV', sheets: [{ name: name.replace(/\.[^.]+$/, '') || 'Sheet1', rows: rows.map((r) => r.map((v) => (v === '' ? empty : { v, t: 's' as const }))) }] };
};

type XLSXMod = typeof import('xlsx');
let xlsxMod: Promise<XLSXMod> | null = null;
const loadXlsx = () => (xlsxMod ??= import('xlsx'));

const pad2 = (n: number) => String(n).padStart(2, '0');

export const readSpreadsheet = async (bytes: Uint8Array, name = 'book.xlsx'): Promise<Workbook> => {
  const XLSX = await loadXlsx();
  let wb: import('xlsx').WorkBook;
  try {
    wb = XLSX.read(bytes, { type: 'array', cellFormula: true, cellNF: true, cellText: true, cellDates: true, dense: true, WTF: false });
  } catch (e) {
    throw new CompareError(`This spreadsheet could not be read: ${(e as Error).message}`);
  }
  let total = 0;
  const sheets: Sheet[] = wb.SheetNames.map((sn) => {
    const ws = wb.Sheets[sn] as import('xlsx').WorkSheet & { '!data'?: (import('xlsx').CellObject | undefined)[][] };
    const data = ws['!data'] ?? [];
    const rows: Cell[][] = [];
    for (let r = 0; r < data.length; r++) {
      const src = data[r] ?? [];
      const row: Cell[] = [];
      for (let c = 0; c < src.length; c++) {
        const x = src[c];
        if (!x || (x.v === undefined && !x.f)) {
          row.push(empty);
          continue;
        }
        let v: string;
        let t: Cell['t'] = x.t === 'n' ? 'n' : x.t === 'b' ? 'b' : x.t === 'd' ? 'd' : x.t === 'e' ? 'e' : x.t === 'z' ? 'z' : 's';
        if (x.v instanceof Date) {
          const d = x.v;
          const time = d.getUTCHours() || d.getUTCMinutes() || d.getUTCSeconds();
          v = `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}${time ? `T${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}` : ''}`;
          t = 'd';
        } else if (x.t === 'e') v = x.w ?? '#ERROR';
        else v = x.v === undefined ? '' : String(x.v);
        row.push({ v, t, ...(x.f && { f: x.f }), ...(typeof x.z === 'string' && x.z !== 'General' && { z: x.z }), ...(x.w !== undefined && x.w !== v && { w: x.w }) });
      }
      while (row.length && row[row.length - 1].t === 'z' && !row[row.length - 1].f) row.pop();
      rows.push(row);
      total += row.length;
      if (total > MAX_CELLS) throw new CompareError(`This workbook has more than ${MAX_CELLS.toLocaleString()} cells, the browser limit here.`);
    }
    while (rows.length && !rows[rows.length - 1].length) rows.pop();
    return { name: sn, rows };
  });
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  return { sheets, format: ext === 'ods' ? 'OpenDocument' : ext === 'xls' ? 'Excel 97–2003' : ext === 'xlsb' ? 'Excel binary' : 'Excel' };
};

/* ---------------- options ---------------- */

export interface TableOptions {
  /** First row holds column names. */
  header: boolean;
  /** Key columns (names with a header, else 1-based numbers as text). Empty: match rows by position. */
  keys: string[];
  /** Match columns by header name (default) or by position. */
  columns: 'name' | 'position';
  /** What to compare: cached values, formulas, or both. */
  compare: 'values' | 'formulas' | 'both';
  /** Report number-format changes (spreadsheets only). */
  formats: boolean;
  trim: boolean;
  ignoreCase: boolean;
  /** 1,234.50 equals 1234.5; values with leading zeros are never treated as numbers. */
  numbers: boolean;
  /** 03/10/2024, 2024-03-10 and 10 Mar 2024 compare as one date (day or month first for slashes). */
  dates: false | 'dmy' | 'mdy';
  tolerance: number | null;
  /** Columns left out of the comparison. */
  ignoreColumns: string[];
}

export const defaultTableOptions = (): TableOptions => ({ header: true, keys: [], columns: 'name', compare: 'values', formats: false, trim: true, ignoreCase: false, numbers: true, dates: false, tolerance: null, ignoreColumns: [] });

/* ---------------- normalisation ---------------- */

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };

/** A date written in a common way, as yyyy-mm-dd (null when it is not one). */
export const normDate = (s: string, order: 'dmy' | 'mdy'): string | null => {
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{2}:\d{2}(?::\d{2})?))?/.exec(s);
  const out = (y: number, mo: number, d: number, time?: string) => (mo >= 1 && mo <= 12 && d >= 1 && d <= 31 ? `${y}-${pad2(mo)}-${pad2(d)}${time && !/^00:00(?::00)?$/.test(time) ? `T${time.length === 5 ? time + ':00' : time}` : ''}` : null);
  if (m) return out(+m[1], +m[2], +m[3], m[4]);
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})(?:[ T](\d{2}:\d{2}(?::\d{2})?))?$/.exec(s);
  if (m) {
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    return order === 'dmy' ? out(y, +m[2], +m[1], m[4]) : out(y, +m[1], +m[2], m[4]);
  }
  m = /^(\d{1,2})[ -]([A-Za-z]{3,4})[a-z]*[ -,]+(\d{4})$/.exec(s);
  if (m && MONTHS[m[2].toLowerCase()]) return out(+m[3], MONTHS[m[2].toLowerCase()], +m[1]);
  m = /^([A-Za-z]{3,4})[a-z]*[ .]+(\d{1,2}),?[ ]+(\d{4})$/.exec(s);
  if (m && MONTHS[m[1].toLowerCase()]) return out(+m[3], MONTHS[m[1].toLowerCase()], +m[2]);
  return null;
};

const NUM = /^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

/** The number a cell holds when number normalisation applies (null otherwise). */
export const numOf = (s: string): number | null => {
  const t = s.trim();
  if (!NUM.test(t)) return null;
  // "007", "0012" are codes, not numbers ("0", "0.5" are fine)
  if (/^[+-]?0\d/.test(t)) return null;
  const n = Number(t.replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
};

interface Norm {
  o: TableOptions;
}

const cellText = (c: Cell | undefined, part: 'value' | 'formula', o: TableOptions) => {
  if (!c) return '';
  let s = part === 'formula' ? (c.f !== undefined ? `=${c.f}` : c.v) : c.v;
  if (o.trim) s = s.trim();
  if (o.ignoreCase) s = s.toLowerCase();
  return s;
};

const sameValue = (a: string, b: string, n: Norm): boolean => {
  if (a === b) return true;
  const o = n.o;
  if (o.numbers || o.tolerance !== null) {
    const x = numOf(a);
    const y = numOf(b);
    if (x !== null && y !== null) return o.tolerance !== null ? Math.abs(x - y) <= o.tolerance + 1e-12 : x === y;
  }
  if (o.dates) {
    const x = normDate(a.trim(), o.dates);
    const y = normDate(b.trim(), o.dates);
    if (x && y) return x === y;
  }
  return false;
};

/* ---------------- comparison ---------------- */

export interface Column {
  name: string;
  /** Index on each side (undefined when the column exists on one side only). */
  a?: number;
  b?: number;
}

export type CellKind = 'value' | 'formula' | 'result' | 'format';

export interface CellChange {
  col: number;
  kind: CellKind;
  from: Cell;
  to: Cell;
}

export type TableRowType = 'same' | 'add' | 'del' | 'change';

export interface TableRow {
  type: TableRowType;
  /** 0-based data row index on each side (header excluded). */
  a?: number;
  b?: number;
  key?: string;
  /** The row's position among matched rows changed. */
  moved?: boolean;
  changes: CellChange[];
}

export interface Duplicate {
  side: 'left' | 'right';
  key: string;
  rows: number[];
}

export interface TableStats {
  rowsAdded: number;
  rowsRemoved: number;
  rowsChanged: number;
  rowsSame: number;
  rowsMoved: number;
  cellsChanged: number;
  formulasChanged: number;
  resultsChanged: number;
  formatsChanged: number;
  colsAdded: number;
  colsRemoved: number;
}

export interface TableDiff {
  columns: Column[];
  rows: TableRow[];
  headerA: string[];
  headerB: string[];
  dataA: Cell[][];
  dataB: Cell[][];
  stats: TableStats;
  duplicates: Duplicate[];
  /** Keys that could not be used (missing columns). */
  keyProblems: string[];
  equal: boolean;
}

const headerOf = (rows: Cell[][], header: boolean) => {
  const width = rows.reduce((m, r) => Math.max(m, r.length), 0);
  if (!header) return Array.from({ length: width }, (_, i) => `Column ${i + 1}`);
  const seen = new Map<string, number>();
  return Array.from({ length: width }, (_, i) => {
    const base = (rows[0]?.[i]?.v ?? '').trim() || `Column ${i + 1}`;
    const k = seen.get(base) ?? 0;
    seen.set(base, k + 1);
    return k ? `${base} (${k + 1})` : base;
  });
};

const norm = (s: string) => s.trim().toLowerCase();

/** Longest increasing subsequence (indices into `xs`), to find which matched rows kept their order. */
const lis = (xs: number[]): Set<number> => {
  const tails: number[] = [];
  const prev = new Array<number>(xs.length).fill(-1);
  const at: number[] = [];
  for (let i = 0; i < xs.length; i++) {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (xs[at[mid]] < xs[i]) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prev[i] = at[lo - 1];
    at[lo] = i;
    tails[lo] = xs[i];
  }
  const keep = new Set<number>();
  let k = at[tails.length - 1] ?? -1;
  while (k >= 0) {
    keep.add(k);
    k = prev[k];
  }
  return keep;
};

export const compareTables = (sa: Sheet, sb: Sheet, opts: Partial<TableOptions> = {}): TableDiff => {
  const o = { ...defaultTableOptions(), ...opts };
  const n: Norm = { o };
  const headerA = headerOf(sa.rows, o.header);
  const headerB = headerOf(sb.rows, o.header);
  const dataA = o.header ? sa.rows.slice(1) : sa.rows;
  const dataB = o.header ? sb.rows.slice(1) : sb.rows;
  const ignored = new Set(o.ignoreColumns.map(norm));

  // columns
  const columns: Column[] = [];
  if (o.columns === 'name' && o.header) {
    const used = new Set<number>();
    headerA.forEach((h, i) => {
      const j = headerB.findIndex((x, k) => !used.has(k) && norm(x) === norm(h));
      if (j >= 0) used.add(j);
      columns.push({ name: h, a: i, ...(j >= 0 && { b: j }) });
    });
    headerB.forEach((h, j) => {
      if (!used.has(j)) columns.push({ name: h, b: j });
    });
  } else {
    const w = Math.max(headerA.length, headerB.length);
    for (let i = 0; i < w; i++) columns.push({ name: headerB[i] ?? headerA[i], ...(i < headerA.length && { a: i }), ...(i < headerB.length && { b: i }) });
  }
  const compared = columns.map((c, i) => ({ c, i })).filter(({ c }) => c.a !== undefined && c.b !== undefined && !ignored.has(norm(c.name)));

  const cellChanges = (ra: Cell[], rb: Cell[]): CellChange[] => {
    const out: CellChange[] = [];
    for (const { c, i } of compared) {
      const x = ra[c.a!] ?? empty;
      const y = rb[c.b!] ?? empty;
      const valEq = sameValue(cellText(x, 'value', o), cellText(y, 'value', o), n);
      const fx = x.f ?? '';
      const fy = y.f ?? '';
      const fEq = (o.ignoreCase ? fx.toLowerCase() === fy.toLowerCase() : fx === fy);
      if (o.compare === 'values') {
        if (!valEq) out.push({ col: i, kind: 'value', from: x, to: y });
      } else if (o.compare === 'formulas') {
        if (fx || fy) {
          if (!fEq) out.push({ col: i, kind: 'formula', from: x, to: y });
        } else if (!valEq) out.push({ col: i, kind: 'value', from: x, to: y });
      } else {
        if (!fEq) out.push({ col: i, kind: 'formula', from: x, to: y });
        else if (!valEq) out.push({ col: i, kind: fx ? 'result' : 'value', from: x, to: y });
      }
      if (o.formats && (x.z ?? '') !== (y.z ?? '') && !out.some((ch) => ch.col === i)) out.push({ col: i, kind: 'format', from: x, to: y });
    }
    return out;
  };

  // keys
  const keyProblems: string[] = [];
  const keyCols = o.keys
    .map((k) => {
      const t = k.trim();
      const byName = columns.find((c) => norm(c.name) === norm(t));
      const byNum = /^\d+$/.test(t) ? columns[+t - 1] : undefined;
      const col = byName ?? byNum;
      if (!col || col.a === undefined || col.b === undefined) {
        keyProblems.push(`Key column "${t}" is not on both sides`);
        return null;
      }
      return col;
    })
    .filter((c): c is Column => !!c);

  const rows: TableRow[] = [];
  const duplicates: Duplicate[] = [];
  if (keyCols.length) {
    const keyOf = (r: Cell[], side: 'a' | 'b') => keyCols.map((c) => cellText(r[c[side]!], 'value', o)).join('\u001f');
    const index = (data: Cell[][], side: 'a' | 'b') => {
      const m = new Map<string, number[]>();
      data.forEach((r, i) => {
        const k = keyOf(r, side);
        m.set(k, [...(m.get(k) ?? []), i]);
      });
      for (const [k, list] of m) if (list.length > 1) duplicates.push({ side: side === 'a' ? 'left' : 'right', key: k.split('\u001f').join(' · '), rows: list });
      return m;
    };
    const ia = index(dataA, 'a');
    const ib = index(dataB, 'b');
    const matched: { a: number; b: number; key: string }[] = [];
    const usedB = new Set<number>();
    for (const [k, list] of ia) {
      const other = ib.get(k) ?? [];
      list.forEach((ai, t) => {
        // duplicates pair up in order; extras are added or removed
        if (t < other.length) {
          matched.push({ a: ai, b: other[t], key: k });
          usedB.add(other[t]);
        }
      });
    }
    matched.sort((x, y) => x.a - y.a);
    const keep = lis(matched.map((m) => m.b));
    const matchedA = new Set(matched.map((m) => m.a));
    // rows in left order, then right-only rows placed after the left row before them
    const out: TableRow[] = [];
    let mi = 0;
    for (let ai = 0; ai < dataA.length; ai++) {
      if (matchedA.has(ai)) {
        const m = matched[mi];
        const ch = cellChanges(dataA[m.a], dataB[m.b]);
        out.push({ type: ch.length ? 'change' : 'same', a: m.a, b: m.b, key: m.key.split('\u001f').join(' · '), moved: !keep.has(mi) || undefined, changes: ch });
        mi++;
      } else out.push({ type: 'del', a: ai, key: keyOf(dataA[ai], 'a').split('\u001f').join(' · '), changes: [] });
    }
    dataB.forEach((r, bi) => {
      if (!usedB.has(bi)) out.push({ type: 'add', b: bi, key: keyOf(r, 'b').split('\u001f').join(' · '), changes: [] });
    });
    rows.push(...out);
  } else {
    // by position, with inserts and deletes found on whole-row text
    const sig = (r: Cell[], side: 'a' | 'b') => compared.map(({ c }) => cellText(r[c[side]!], 'value', o)).join('\u001f');
    const cells = new Map<string, string[]>();
    const split = (s: string) => {
      let c = cells.get(s);
      if (!c) cells.set(s, (c = s.split('\u001f')));
      return c;
    };
    const parts = diffLines(
      dataA.map((r) => sig(r, 'a')),
      dataB.map((r) => sig(r, 'b')),
      { comparator: (x, y) => x === y || (split(x).length === split(y).length && split(x).every((v, i) => sameValue(v, split(y)[i], n))), timeout: 8000 },
    ) ?? [
      { value: dataA.map(() => ''), removed: true, added: false, count: dataA.length },
      { value: dataB.map(() => ''), added: true, removed: false, count: dataB.length },
    ];
    let ia = 0;
    let ib = 0;
    for (let p = 0; p < parts.length; p++) {
      const part = parts[p];
      const cnt = part.count ?? part.value.length;
      if (!part.added && !part.removed) {
        // equal values; formulas and formats may still differ
        for (let k = 0; k < cnt; k++) {
          const ch = o.compare !== 'values' || o.formats ? cellChanges(dataA[ia], dataB[ib]) : [];
          rows.push({ type: ch.length ? 'change' : 'same', a: ia++, b: ib++, changes: ch });
        }
        continue;
      }
      const next = parts[p + 1];
      if (part.removed && next?.added) {
        const nb = next.count ?? next.value.length;
        // pair rows in order; the longer side's extra rows are added or removed
        const pairs = Math.min(cnt, nb);
        for (let k = 0; k < pairs; k++) {
          const ch = cellChanges(dataA[ia], dataB[ib]);
          rows.push({ type: ch.length ? 'change' : 'same', a: ia++, b: ib++, changes: ch });
        }
        for (let k = pairs; k < cnt; k++) rows.push({ type: 'del', a: ia++, changes: [] });
        for (let k = pairs; k < nb; k++) rows.push({ type: 'add', b: ib++, changes: [] });
        p++;
      } else if (part.removed) for (let k = 0; k < cnt; k++) rows.push({ type: 'del', a: ia++, changes: [] });
      else for (let k = 0; k < cnt; k++) rows.push({ type: 'add', b: ib++, changes: [] });
    }
  }

  const stats: TableStats = { rowsAdded: 0, rowsRemoved: 0, rowsChanged: 0, rowsSame: 0, rowsMoved: 0, cellsChanged: 0, formulasChanged: 0, resultsChanged: 0, formatsChanged: 0, colsAdded: columns.filter((c) => c.a === undefined).length, colsRemoved: columns.filter((c) => c.b === undefined).length };
  for (const r of rows) {
    if (r.type === 'add') stats.rowsAdded++;
    else if (r.type === 'del') stats.rowsRemoved++;
    else if (r.type === 'change') stats.rowsChanged++;
    else stats.rowsSame++;
    if (r.moved) stats.rowsMoved++;
    for (const c of r.changes) {
      stats.cellsChanged++;
      if (c.kind === 'formula') stats.formulasChanged++;
      if (c.kind === 'result') stats.resultsChanged++;
      if (c.kind === 'format') stats.formatsChanged++;
    }
  }
  return {
    columns,
    rows,
    headerA,
    headerB,
    dataA,
    dataB,
    stats,
    duplicates,
    keyProblems,
    equal: !stats.rowsAdded && !stats.rowsRemoved && !stats.rowsChanged && !stats.colsAdded && !stats.colsRemoved,
  };
};

export interface SheetMatch {
  name: string;
  a?: number;
  b?: number;
}

/** Sheets matched by name (case-insensitive); the rest are added or removed. */
export const matchSheets = (a: Workbook, b: Workbook): SheetMatch[] => {
  const out: SheetMatch[] = [];
  const used = new Set<number>();
  a.sheets.forEach((s, i) => {
    const j = b.sheets.findIndex((t, k) => !used.has(k) && norm(t.name) === norm(s.name));
    if (j >= 0) used.add(j);
    out.push({ name: s.name, a: i, ...(j >= 0 && { b: j }) });
  });
  // with one sheet on each side, compare them whatever their names
  if (a.sheets.length === 1 && b.sheets.length === 1 && out[0].b === undefined) return [{ name: a.sheets[0].name === b.sheets[0].name ? a.sheets[0].name : `${a.sheets[0].name} ↔ ${b.sheets[0].name}`, a: 0, b: 0 }];
  b.sheets.forEach((s, j) => {
    if (!used.has(j)) out.push({ name: s.name, b: j });
  });
  return out;
};

/* ---------------- export ---------------- */

const show = (c: Cell | undefined, kind?: CellKind) => (!c ? '' : kind === 'formula' && c.f !== undefined ? `=${c.f}` : kind === 'format' ? (c.z ?? 'General') : c.v);

export interface FlatChange {
  sheet: string;
  change: string;
  key: string;
  rowA: number | '';
  rowB: number | '';
  column: string;
  old: string;
  new: string;
}

/** One line per change: added and removed rows, and each changed cell. Row numbers are as in the files (header counted). */
export const flatChanges = (d: TableDiff, sheet: string, header: boolean): FlatChange[] => {
  const off = header ? 2 : 1;
  const out: FlatChange[] = [];
  const rowText = (r: Cell[] | undefined) => (r ?? []).map((c) => c.v).join(' | ');
  for (const c of d.columns) {
    if (c.a === undefined) out.push({ sheet, change: 'column added', key: '', rowA: '', rowB: '', column: c.name, old: '', new: '' });
    if (c.b === undefined) out.push({ sheet, change: 'column removed', key: '', rowA: '', rowB: '', column: c.name, old: '', new: '' });
  }
  for (const r of d.rows) {
    const rowA = r.a !== undefined ? r.a + off : ('' as const);
    const rowB = r.b !== undefined ? r.b + off : ('' as const);
    if (r.type === 'add') out.push({ sheet, change: 'row added', key: r.key ?? '', rowA, rowB, column: '', old: '', new: rowText(d.dataB[r.b!]) });
    else if (r.type === 'del') out.push({ sheet, change: 'row removed', key: r.key ?? '', rowA, rowB, column: '', old: rowText(d.dataA[r.a!]), new: '' });
    else {
      if (r.moved) out.push({ sheet, change: 'row moved', key: r.key ?? '', rowA, rowB, column: '', old: '', new: '' });
      for (const c of r.changes) out.push({ sheet, change: c.kind === 'value' ? 'cell changed' : `${c.kind} changed`, key: r.key ?? '', rowA, rowB, column: d.columns[c.col].name, old: show(c.from, c.kind), new: show(c.to, c.kind) });
    }
  }
  return out;
};

const FLAT_COLS: (keyof FlatChange)[] = ['sheet', 'change', 'key', 'rowA', 'rowB', 'column', 'old', 'new'];
const FLAT_HEAD = ['sheet', 'change', 'key', 'row_left', 'row_right', 'column', 'old', 'new'];

export const tableChangesCsv = (changes: FlatChange[]) => [FLAT_HEAD.join(','), ...changes.map((c) => FLAT_COLS.map((k) => csvCell(String(c[k]))).join(','))].join('\n') + '\n';
export const tableChangesJson = (changes: FlatChange[], stats: TableStats[]) => JSON.stringify({ stats, changes }, null, 2);

/**
 * XLSX with a summary sheet, a sheet of changes and, per compared sheet, the right-hand table with a
 * "Change" column and a comment on each changed cell giving its old value. SheetJS Community
 * Edition cannot write cell colours, so the marking is the Change column and comments. Every value
 * is written as text or a number, never as a formula.
 */
export const tableReportXlsx = async (parts: { sheet: string; diff: TableDiff; header: boolean }[], title: string): Promise<Uint8Array> => {
  const XLSX = await loadXlsx();
  const wb = XLSX.utils.book_new();
  const all = parts.flatMap((p) => flatChanges(p.diff, p.sheet, p.header));
  const summary: (string | number)[][] = [[title], [], ['Sheet', 'Rows added', 'Rows removed', 'Rows changed', 'Rows moved', 'Cells changed', 'Columns added', 'Columns removed']];
  for (const p of parts) {
    const s = p.diff.stats;
    summary.push([p.sheet, s.rowsAdded, s.rowsRemoved, s.rowsChanged, s.rowsMoved, s.cellsChanged, s.colsAdded, s.colsRemoved]);
  }
  const asText = (rows: (string | number)[][]) => {
    const ws = XLSX.utils.aoa_to_sheet(rows);
    // aoa_to_sheet already stores "=..." strings as text, not formulas; keep it explicit
    for (const k of Object.keys(ws)) {
      const c = ws[k] as import('xlsx').CellObject;
      if (!k.startsWith('!') && c && c.t === 's') delete c.f;
    }
    return ws;
  };
  XLSX.utils.book_append_sheet(wb, asText(summary), 'Summary');
  XLSX.utils.book_append_sheet(wb, asText([FLAT_HEAD, ...all.map((c) => FLAT_COLS.map((k) => c[k]))]), 'Changes');
  const usedNames = new Set(['Summary', 'Changes']);
  for (const p of parts) {
    const d = p.diff;
    const head = ['Change', ...d.columns.map((c) => c.name + (c.a === undefined ? ' (added)' : c.b === undefined ? ' (removed)' : ''))];
    const aoa: (string | number)[][] = [head];
    const notes: { r: number; c: number; text: string }[] = [];
    for (const r of d.rows) {
      const src = r.type === 'del' ? d.dataA[r.a!] : d.dataB[r.b!];
      const label = r.type === 'add' ? 'added' : r.type === 'del' ? 'removed' : r.type === 'change' ? (r.moved ? 'changed, moved' : 'changed') : r.moved ? 'moved' : '';
      const line: (string | number)[] = [label];
      d.columns.forEach((c, ci) => {
        const idx = r.type === 'del' ? c.a : c.b;
        const cell = idx !== undefined ? src?.[idx] : undefined;
        const v = cell?.v ?? '';
        line.push(cell?.t === 'n' && v !== '' && Number.isFinite(Number(v)) ? Number(v) : v);
        const ch = r.changes.find((x) => x.col === ci);
        if (ch) notes.push({ r: aoa.length, c: ci + 1, text: `Was: ${show(ch.from, ch.kind) || '(empty)'}` });
      });
      aoa.push(line);
    }
    const ws = asText(aoa);
    for (const nt of notes) {
      const ref = XLSX.utils.encode_cell({ r: nt.r, c: nt.c });
      const cell = (ws[ref] ??= { t: 's', v: '' }) as import('xlsx').CellObject & { c?: { a: string; t: string }[] };
      cell.c = [{ a: 'Diff Checker', t: nt.text }];
    }
    let name = p.sheet.replace(/[\\/?*[\]:]/g, ' ').slice(0, 28) || 'Sheet';
    while (usedNames.has(name)) name = `${name.slice(0, 26)} ${usedNames.size}`;
    usedNames.add(name);
    XLSX.utils.book_append_sheet(wb, ws, name);
  }
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx', compression: true }) as ArrayBuffer);
};
