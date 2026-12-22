/*
 * Column profiles: counts, distinct values, duplicates, top values, number and date summaries,
 * histograms, and problems worth a look (mixed kinds, text that should be numbers or dates,
 * stray spaces), each with example rows. Exact: every row is read.
 */
import type { Column, Dataset } from './dataset';
import { aggregate } from './ops';
import { typeLabel, typeWord } from './types';
import { Decimal, LocalDate, Timestamp, TimeOfDay, compare, keyOf, parseDate, parseTimestamp, show, type Value } from './value';

export interface Issue {
  kind: 'mixed' | 'not-number' | 'not-date' | 'spaces' | 'blank';
  message: string;
  count: number;
  examples: { row: number; value: string }[];
}

export interface Bin {
  from: string;
  to: string;
  count: number;
}

export interface ColumnProfile {
  name: string;
  type: string;
  word: string;
  rows: number;
  empty: number;
  unique: number;
  /** Rows whose value also appears in another row. */
  duplicates: number;
  top: { value: string; count: number }[];
  numbers?: { min: string; max: string; sum: string; mean: string; median: string; std: string | null };
  dates?: { min: string; max: string };
  lengths?: { min: number; max: number; mean: number };
  histogram?: Bin[];
  issues: Issue[];
}

const kindOf = (v: Value): string =>
  typeof v === 'string' ? 'text' : typeof v === 'boolean' ? 'yes/no' : typeof v === 'number' || typeof v === 'bigint' || v instanceof Decimal ? 'number' : v instanceof LocalDate || v instanceof Timestamp ? 'date' : v instanceof TimeOfDay ? 'time' : v instanceof Uint8Array ? 'binary' : Array.isArray(v) ? 'list' : 'object';

const NUMBER_TEXT = /^[+-]?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?([eE][+-]?\d+)?$/;
const DATE_TEXT = /^\d{1,4}[./-]\d{1,2}[./-]\d{1,4}([ T].*)?$/;
const looksDate = (s: string) => !!(parseDate(s) ?? parseTimestamp(s)) || DATE_TEXT.test(s);
const validDateText = (s: string) => {
  if (parseDate(s) ?? parseTimestamp(s)) return true;
  const m = /^(\d{1,4})[./-](\d{1,2})[./-](\d{1,4})/.exec(s);
  if (!m) return false;
  const [a, b, c] = [Number(m[1]), Number(m[2]), Number(m[3])];
  // valid in at least one day order
  const ok = (y: number, mo: number, d: number) => mo >= 1 && mo <= 12 && d >= 1 && d <= new Date(Date.UTC(y < 100 ? 2000 + y : y, mo, 0)).getUTCDate();
  return m[1].length === 4 ? ok(a, b, c) : ok(c, b, a) || ok(c, a, b);
};

const num = (v: Value) => (v instanceof Decimal ? v.toNumber() : Number(v));
const NS_DAY = 86_400_000_000_000n;
const dayOf = (v: LocalDate | Timestamp) => (v instanceof LocalDate ? v.days : Number(v.ns / NS_DAY));
const shortNum = (x: number) => (Math.abs(x) >= 1e6 || (Math.abs(x) < 1e-3 && x !== 0) ? x.toPrecision(4) : String(Math.round(x * 1000) / 1000));

const histogram = (xs: number[], label: (x: number) => string, whole: boolean): Bin[] => {
  if (!xs.length) return [];
  let lo = Infinity;
  let hi = -Infinity;
  for (const x of xs) {
    if (x < lo) lo = x;
    if (x > hi) hi = x;
  }
  if (lo === hi) return [{ from: label(lo), to: label(hi), count: xs.length }];
  const n = Math.min(20, whole ? Math.floor(hi - lo) + 1 : 20);
  const w = (hi - lo) / n;
  const bins = Array.from({ length: n }, (_, k) => ({ from: label(lo + k * w), to: label(k === n - 1 ? hi : lo + (k + 1) * w), count: 0 }));
  for (const x of xs) bins[Math.min(n - 1, Math.floor((x - lo) / w))].count++;
  return bins;
};

export const profileColumn = (c: Column, rows: number): ColumnProfile => {
  const vals = c.values;
  const counts = new Map<string, { v: Value; n: number }>();
  let empty = 0;
  const kinds = new Map<string, number[]>();
  for (let i = 0; i < rows; i++) {
    const v = vals[i] ?? null;
    if (v === null) {
      empty++;
      continue;
    }
    const k = keyOf(v);
    const e = counts.get(k);
    if (e) e.n++;
    else counts.set(k, { v, n: 1 });
    const kind = kindOf(v);
    const list = kinds.get(kind);
    if (list) {
      if (list.length < 5) list.push(i);
      else list.push(-1);
    } else kinds.set(kind, [i]);
  }
  let duplicates = 0;
  for (const e of counts.values()) if (e.n > 1) duplicates += e.n;
  const top = [...counts.values()]
    .sort((a, b) => b.n - a.n || compare(a.v, b.v))
    .slice(0, 10)
    .map((e) => ({ value: show(e.v).slice(0, 80), count: e.n }));

  const p: ColumnProfile = { name: c.name, type: typeLabel(c.type), word: typeWord(c.type), rows, empty, unique: counts.size, duplicates, top, issues: [] };
  const present = vals.slice(0, rows).filter((v) => v !== null) as Value[];
  const nums = present.filter((v) => typeof v === 'number' || typeof v === 'bigint' || v instanceof Decimal);
  if (nums.length && nums.length >= present.length / 2) {
    const std = aggregate('std', nums);
    p.numbers = { min: show(aggregate('min', nums)), max: show(aggregate('max', nums)), sum: show(aggregate('sum', nums)), mean: show(aggregate('mean', nums)), median: show(aggregate('median', nums)), std: std === null ? null : shortNum(std as number) };
    const fs = nums.map(num).filter(Number.isFinite);
    const whole = nums.every((v) => typeof v === 'bigint' || (typeof v === 'number' && Number.isInteger(v)));
    p.histogram = histogram(fs, (x) => shortNum(whole ? Math.round(x) : x), whole);
  }
  const dates = present.filter((v): v is LocalDate | Timestamp => v instanceof LocalDate || v instanceof Timestamp);
  if (dates.length && dates.length >= present.length / 2) {
    p.dates = { min: show(aggregate('min', dates)), max: show(aggregate('max', dates)) };
    p.histogram = histogram(dates.map(dayOf), (x) => new LocalDate(Math.round(x)).toString(), false);
  }
  const texts = present.filter((v): v is string => typeof v === 'string');
  if (texts.length) {
    let min = Infinity;
    let max = 0;
    let total = 0;
    for (const s of texts) {
      const n = [...s].length;
      if (n < min) min = n;
      if (n > max) max = n;
      total += n;
    }
    p.lengths = { min, max, mean: Math.round((total / texts.length) * 10) / 10 };
  }

  // problems
  if (kinds.size > 1) {
    const main = [...kinds.entries()].sort((a, b) => b[1].length - a[1].length)[0][0];
    for (const [kind, list] of kinds) {
      if (kind === main) continue;
      p.issues.push({ kind: 'mixed', message: `Mostly ${main}, but some cells are ${kind}`, count: list.length, examples: list.filter((i) => i >= 0).map((i) => ({ row: i, value: show(vals[i]!).slice(0, 60) })) });
    }
  }
  if (texts.length >= 5) {
    const examples = (test: (s: string) => boolean) => {
      const ex: { row: number; value: string }[] = [];
      let count = 0;
      for (let i = 0; i < rows; i++) {
        const v = vals[i];
        if (typeof v === 'string' && v.trim() && test(v.trim())) {
          count++;
          if (ex.length < 5) ex.push({ row: i, value: v.slice(0, 60) });
        }
      }
      return { count, ex };
    };
    const filled = texts.filter((s) => s.trim());
    const numberish = filled.filter((s) => NUMBER_TEXT.test(s.trim())).length;
    if (numberish >= filled.length * 0.8 && numberish < filled.length) {
      const { count, ex } = examples((s) => !NUMBER_TEXT.test(s));
      p.issues.push({ kind: 'not-number', message: 'Looks like numbers, but these cells are not', count, examples: ex });
    }
    const dateish = filled.filter((s) => looksDate(s.trim())).length;
    if (dateish >= filled.length * 0.8) {
      const { count, ex } = examples((s) => !looksDate(s) || !validDateText(s));
      if (count) p.issues.push({ kind: 'not-date', message: 'Looks like dates, but these cells are not valid dates', count, examples: ex });
    }
  }
  {
    let count = 0;
    let blank = 0;
    const ex: { row: number; value: string }[] = [];
    const bex: { row: number; value: string }[] = [];
    for (let i = 0; i < rows; i++) {
      const v = vals[i];
      if (typeof v !== 'string') continue;
      if (!v.trim()) {
        blank++;
        if (bex.length < 5) bex.push({ row: i, value: JSON.stringify(v) });
      } else if (v !== v.trim()) {
        count++;
        if (ex.length < 5) ex.push({ row: i, value: JSON.stringify(v.slice(0, 60)) });
      }
    }
    if (count) p.issues.push({ kind: 'spaces', message: 'Spaces at the start or end', count, examples: ex });
    if (blank) p.issues.push({ kind: 'blank', message: 'Cells with only spaces or "" (not empty)', count: blank, examples: bex });
  }
  return p;
};

export interface Profile {
  rows: number;
  columns: ColumnProfile[];
  /** Rows that are the same as an earlier row in every column. */
  duplicateRows: number;
  emptyCells: number;
}

export const profile = (ds: Dataset): Profile => {
  const columns = ds.columns.map((c) => profileColumn(c, ds.rows));
  const seen = new Set<string>();
  let duplicateRows = 0;
  for (let i = 0; i < ds.rows; i++) {
    const k = ds.columns.map((c) => keyOf(c.values[i] ?? null)).join('\u0000');
    if (seen.has(k)) duplicateRows++;
    else seen.add(k);
  }
  return { rows: ds.rows, columns, duplicateRows, emptyCells: columns.reduce((s, c) => s + c.empty, 0) };
};
