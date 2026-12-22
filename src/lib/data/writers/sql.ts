/*
 * SQL: CREATE TABLE and batched INSERT statements for PostgreSQL, MySQL or SQLite, or a psql
 * COPY script for PostgreSQL. Nothing is ever run against a database: this only writes text.
 *
 * Quoting per dialect:
 *   PostgreSQL and SQLite: identifiers in "double quotes" (doubled inside), text in 'single
 *   quotes' (doubled inside). PostgreSQL bytea as '\x…' (standard_conforming_strings, the default).
 *   MySQL: identifiers in `backticks` (doubled inside); text in single quotes with \ and ' escaped
 *   by a backslash (the default sql_mode); binary as X'…'.
 * NUL characters are removed from text (no database accepts them).
 */
import type { Column, Dataset } from '../dataset';
import { LossLog } from '../loss';
import type { WriteOptions, WriteResult } from '../options';
import { Decimal, LocalDate, TimeOfDay, Timestamp, jsonText, type Value } from '../value';
import { utf8 } from './common';

export type Dialect = 'postgres' | 'mysql' | 'sqlite';

export const ident = (s: string, d: Dialect = 'postgres') => (d === 'mysql' ? `\`${s.replace(/`/g, '``')}\`` : `"${s.replace(/"/g, '""')}"`);

const NUL = String.fromCharCode(0);

/** Text literal for the dialect. */
export const textLiteral = (s: string, d: Dialect) => (d === 'mysql' ? `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'` : `'${s.replace(/'/g, "''")}'`);

const sqlType = (c: Column, d: Dialect, pk: boolean, log: LossLog): string => {
  const t = c.type;
  if (d === 'sqlite') {
    switch (t.t) {
      case 'bool':
        return 'INTEGER';
      case 'int':
        if (!t.signed && t.bits === 64) {
          log.add('text', c.name, 'Unsigned 64-bit numbers written as text in SQLite (its integers stop at 2^63−1)');
          return 'TEXT';
        }
        return 'INTEGER';
      case 'float':
        return 'REAL';
      case 'bigint':
      case 'decimal':
        log.add('text', c.name, 'Written as text in SQLite to keep every digit (SQLite would round long numbers)');
        return 'TEXT';
      case 'binary':
        return 'BLOB';
      default:
        return 'TEXT';
    }
  }
  if (d === 'mysql') {
    switch (t.t) {
      case 'bool':
        return 'BOOLEAN';
      case 'int':
        if (t.signed) return t.bits <= 8 ? 'TINYINT' : t.bits <= 16 ? 'SMALLINT' : t.bits === 32 ? 'INT' : 'BIGINT';
        return t.bits <= 8 ? 'TINYINT UNSIGNED' : t.bits <= 16 ? 'SMALLINT UNSIGNED' : t.bits === 32 ? 'INT UNSIGNED' : 'BIGINT UNSIGNED';
      case 'bigint':
        return 'DECIMAL(65,0)';
      case 'float':
        return t.bits === 32 ? 'FLOAT' : 'DOUBLE';
      case 'decimal':
        if (t.precision <= 65 && t.scale <= 30) return `DECIMAL(${Math.max(1, t.precision)},${t.scale})`;
        log.add('text', c.name, 'Decimals longer than MySQL allows (65 digits, 30 after the point) written as text');
        return 'LONGTEXT';
      case 'date':
        return 'DATE';
      case 'timestamp':
        if (t.zone !== null) log.add('changed', c.name, 'MySQL DATETIME has no time zone: times written in UTC');
        return 'DATETIME(6)';
      case 'time':
        return 'TIME(6)';
      case 'binary':
        return 'LONGBLOB';
      default:
        // MySQL cannot index unlimited text: a key column gets a length
        return pk ? 'VARCHAR(255)' : 'LONGTEXT';
    }
  }
  switch (t.t) {
    case 'bool':
      return 'BOOLEAN';
    case 'int':
      if (!t.signed && t.bits === 64) return 'NUMERIC(20,0)';
      if (!t.signed && t.bits === 32) return 'BIGINT';
      if (!t.signed && t.bits === 16) return 'INTEGER';
      return t.bits <= 16 ? 'SMALLINT' : t.bits === 32 ? 'INTEGER' : 'BIGINT';
    case 'bigint':
      return 'NUMERIC';
    case 'float':
      return t.bits === 32 ? 'REAL' : 'DOUBLE PRECISION';
    case 'decimal':
      return t.precision <= 1000 ? `NUMERIC(${Math.max(1, t.precision)},${t.scale})` : 'NUMERIC';
    case 'date':
      return 'DATE';
    case 'timestamp':
      return t.zone === null ? 'TIMESTAMP' : 'TIMESTAMP WITH TIME ZONE';
    case 'time':
      return 'TIME';
    case 'binary':
      return 'BYTEA';
    default:
      return 'TEXT';
  }
};

const hex = (v: Uint8Array) => Array.from(v, (b) => b.toString(16).padStart(2, '0')).join('');

/** Text without NUL; counts removals. */
const clean = (s: string, c: Column, log: LossLog) => {
  if (!s.includes(NUL)) return s;
  log.add('changed', c.name, 'NUL characters removed (databases do not accept them in text)');
  return s.replaceAll(NUL, '');
};

/** Timestamps keep microseconds at most in both PostgreSQL and MySQL; MySQL has no zones, so UTC. */
const timeText = (v: Timestamp, c: Column, d: Dialect, log: LossLog) => {
  if (d === 'sqlite') return v.toString().replace('T', ' ');
  const rem = ((v.ns % 1000n) + 1000n) % 1000n;
  if (rem) log.add('changed', c.name, `Nanoseconds cut to microseconds (the most ${d === 'mysql' ? 'MySQL' : 'PostgreSQL'} keeps)`, v.toString());
  return new Timestamp(v.ns - rem, d === 'mysql' ? null : v.zone).toString().replace('T', ' ');
};

const literal = (v: Value, c: Column, d: Dialect, log: LossLog): string => {
  if (v === null) return 'NULL';
  if (typeof v === 'boolean') return d === 'sqlite' ? (v ? '1' : '0') : v ? 'TRUE' : 'FALSE';
  if (typeof v === 'number') {
    if (Number.isFinite(v)) return String(v);
    if (d === 'postgres') return `'${Number.isNaN(v) ? 'NaN' : v > 0 ? 'Infinity' : '-Infinity'}'`;
    log.add('changed', c.name, `${d === 'mysql' ? 'MySQL' : 'SQLite'} has no NaN or infinity: written as NULL`, String(v));
    return 'NULL';
  }
  if (typeof v === 'bigint') {
    if (d === 'sqlite' && (v > 9223372036854775807n || v < -9223372036854775808n || c.type.t === 'bigint' || (c.type.t === 'int' && !c.type.signed && c.type.bits === 64))) return textLiteral(String(v), d);
    return String(v);
  }
  if (v instanceof Decimal) return d === 'sqlite' || (d === 'mysql' && c.type.t === 'decimal' && (c.type.precision > 65 || c.type.scale > 30)) ? textLiteral(v.toString(), d) : v.toString();
  if (v instanceof LocalDate || v instanceof TimeOfDay) return textLiteral(v.toString(), d);
  if (v instanceof Timestamp) return textLiteral(timeText(v, c, d, log), d);
  if (v instanceof Uint8Array) return d === 'postgres' ? `'\\x${hex(v)}'` : `X'${hex(v)}'`;
  if (typeof v !== 'string') log.add('text', c.name, 'Lists and objects written as JSON text');
  return textLiteral(clean(typeof v === 'string' ? v : jsonText(v), c, log), d);
};

/** CSV field for COPY … (FORMAT csv): empty unquoted is NULL, so empty text is written as "". */
const copyField = (v: Value, c: Column, log: LossLog): string => {
  if (v === null) return '';
  let s: string;
  if (typeof v === 'boolean') s = v ? 't' : 'f';
  else if (typeof v === 'number') s = Number.isFinite(v) ? String(v) : Number.isNaN(v) ? 'NaN' : v > 0 ? 'Infinity' : '-Infinity';
  else if (typeof v === 'bigint' || v instanceof Decimal || v instanceof LocalDate || v instanceof TimeOfDay) s = v.toString();
  else if (v instanceof Timestamp) s = timeText(v, c, 'postgres', log);
  else if (v instanceof Uint8Array) s = `\\x${hex(v)}`;
  else {
    if (typeof v !== 'string') log.add('text', c.name, 'Lists and objects written as JSON text');
    s = clean(typeof v === 'string' ? v : jsonText(v), c, log);
  }
  // \. alone on a line ends COPY data in psql, so it is quoted too
  if (s === '' || /[",\r\n]/.test(s) || s === '\\.') return `"${s.replace(/"/g, '""')}"`;
  return s;
};

export const writeSql = (ds: Dataset, o: WriteOptions): WriteResult => {
  const log = new LossLog();
  const d: Dialect = o.dialect ?? 'postgres';
  const id = (s: string) => ident(s, d);
  const table = id(o.table || 'data');
  const parts: string[] = [];
  const pkCol = o.primaryKey ? ds.columns.find((c) => c.name === o.primaryKey) : undefined;
  let pk = !!pkCol;
  if (pkCol) {
    // a key that repeats or is empty would make the whole script fail
    const seen = new Set<string>();
    let bad = 0;
    for (const v of pkCol.values) {
      const k = v === null ? null : typeof v === 'string' ? `s${v}` : `v${String(v)}`;
      if (k === null || seen.has(k)) bad++;
      else seen.add(k);
    }
    if (bad) {
      pk = false;
      log.add('dropped', pkCol.name, `PRIMARY KEY left out: ${bad.toLocaleString()} ${bad === 1 ? 'row is' : 'rows are'} empty or repeated in this column`);
    }
  }
  if (o.createTable !== false) {
    const defs = ds.columns.map((c) => {
      const isPk = pk && c === pkCol;
      const notNull = !isPk && o.notNull && c.values.every((v) => v !== null);
      return `  ${id(c.name)} ${sqlType(c, d, isPk, log)}${isPk ? ' PRIMARY KEY' : notNull ? ' NOT NULL' : ''}`;
    });
    parts.push(`CREATE TABLE ${table} (\n${defs.join(',\n')}\n);`);
  } else {
    // types are still worked out so their notes appear
    for (const c of ds.columns) sqlType(c, d, pk && c === pkCol, log);
  }
  const cols = ds.columns.map((c) => id(c.name)).join(', ');
  if (o.sqlStatements === 'copy' && d === 'postgres') {
    const lines: string[] = [`COPY ${table} (${cols}) FROM STDIN WITH (FORMAT csv);`];
    for (let r = 0; r < ds.rows; r++) lines.push(ds.columns.map((c) => copyField(c.values[r] ?? null, c, log)).join(','));
    lines.push('\\.');
    parts.push(lines.join('\n'));
  } else {
    const batch = Math.max(1, Math.min(10_000, o.batch || 500));
    for (let i = 0; i < ds.rows; i += batch) {
      const rows: string[] = [];
      for (let r = i; r < Math.min(ds.rows, i + batch); r++) rows.push(`  (${ds.columns.map((c) => literal(c.values[r] ?? null, c, d, log)).join(', ')})`);
      parts.push(`INSERT INTO ${table} (${cols}) VALUES\n${rows.join(',\n')};`);
    }
  }
  return { bytes: utf8(parts.join('\n\n') + '\n'), rows: ds.rows, losses: log.list() };
};
