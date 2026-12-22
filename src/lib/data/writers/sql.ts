/*
 * SQL: CREATE TABLE and batched INSERT statements (PostgreSQL syntax, which SQLite also reads for
 * these statements). Identifiers are quoted with doubled quotes and text literals with doubled
 * single quotes. Nothing is ever run against a database. Dialect choices come in a later update.
 */
import type { Column, Dataset } from '../dataset';
import { LossLog } from '../loss';
import type { WriteOptions, WriteResult } from '../options';
import { Decimal, LocalDate, TimeOfDay, Timestamp, jsonText, type Value } from '../value';
import { utf8 } from './common';

export const ident = (s: string) => `"${s.replace(/"/g, '""')}"`;

const sqlType = (c: Column): string => {
  const t = c.type;
  switch (t.t) {
    case 'bool':
      return 'BOOLEAN';
    case 'int':
      if (!t.signed && t.bits === 64) return 'NUMERIC(20,0)';
      if (!t.signed && t.bits === 32) return 'BIGINT';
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

const literal = (v: Value, c: Column, log: LossLog): string => {
  if (v === null) return 'NULL';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : `'${Number.isNaN(v) ? 'NaN' : v > 0 ? 'Infinity' : '-Infinity'}'`;
  if (typeof v === 'bigint') return String(v);
  if (v instanceof Decimal) return v.toString();
  if (v instanceof LocalDate || v instanceof TimeOfDay) return `'${v.toString()}'`;
  if (v instanceof Timestamp) return `'${v.toString().replace('T', ' ')}'`;
  if (v instanceof Uint8Array) return `'\\x${Array.from(v, (b) => b.toString(16).padStart(2, '0')).join('')}'`;
  let s = typeof v === 'string' ? v : jsonText(v);
  if (typeof v !== 'string') log.add('text', c.name, 'Lists and objects written as JSON text');
  if (s.includes('\u0000')) {
    log.add('changed', c.name, 'NUL characters removed (databases do not accept them in text)');
    s = s.replaceAll(String.fromCharCode(0), '');
  }
  return `'${s.replace(/'/g, "''")}'`;
};

export const writeSql = (ds: Dataset, o: WriteOptions): WriteResult => {
  const log = new LossLog();
  const table = ident(o.table || 'data');
  const create = `CREATE TABLE ${table} (\n${ds.columns.map((c) => `  ${ident(c.name)} ${sqlType(c)}`).join(',\n')}\n);`;
  const cols = ds.columns.map((c) => ident(c.name)).join(', ');
  const batch = Math.max(1, Math.min(10_000, o.batch || 500));
  const parts = [create];
  for (let i = 0; i < ds.rows; i += batch) {
    const rows: string[] = [];
    for (let r = i; r < Math.min(ds.rows, i + batch); r++) rows.push(`  (${ds.columns.map((c) => literal(c.values[r] ?? null, c, log)).join(', ')})`);
    parts.push(`INSERT INTO ${table} (${cols}) VALUES\n${rows.join(',\n')};`);
  }
  return { bytes: utf8(parts.join('\n\n') + '\n'), rows: ds.rows, losses: log.list() };
};
