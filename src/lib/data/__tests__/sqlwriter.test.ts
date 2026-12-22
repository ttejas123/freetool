import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeColumn, type Dataset } from '../dataset';
import { defaultWrite } from '../options';
import { writeSql } from '../writers/sql';
import { Decimal, Timestamp, type Value } from '../value';

const meta = { format: 't', details: [], warnings: [] };
const table = (cols: Record<string, Value[]>): Dataset => ({ rows: cols[Object.keys(cols)[0]].length, meta, columns: Object.keys(cols).map((n) => makeColumn(n, cols[n])) });
const text = (ds: Dataset, o: Partial<ReturnType<typeof defaultWrite>>) => {
  const r = writeSql(ds, { ...defaultWrite(), ...o });
  return { sql: new TextDecoder().decode(r.bytes), losses: r.losses };
};
// these scripts were also run in PGlite (PostgreSQL 17) and sqlite3, and every value came back exact
const ds = table({
  id: [1, 2],
  'we"ird `name`': ["it's", 'back\\slash'],
  amount: [Decimal.parse('12345678901234567890.123456789'), null],
  at: [new Timestamp(1700000000123456789n, 'Z'), null],
  ok: [true, false],
  blob: [new Uint8Array([0, 255, 39]), null],
  f: [Number.NaN, 1],
});

test('PostgreSQL: quoting, types, key, NOT NULL, batches', () => {
  const { sql, losses } = text(ds, { dialect: 'postgres', table: 'my table', primaryKey: 'id', notNull: true, batch: 1 });
  assert.match(sql, /^CREATE TABLE "my table" \(\n {2}"id" INTEGER PRIMARY KEY,\n {2}"we""ird `name`" TEXT NOT NULL,\n {2}"amount" NUMERIC\(29,9\),\n {2}"at" TIMESTAMP WITH TIME ZONE,\n {2}"ok" BOOLEAN NOT NULL,/);
  assert.equal(sql.match(/INSERT INTO/g)?.length, 2);
  assert.match(sql, /\(1, 'it''s', 12345678901234567890\.123456789, '2023-11-14 22:13:20\.123456Z', TRUE, '\\x00ff27', 'NaN'\)/);
  assert.match(sql, /'back\\slash'/);
  assert.ok(losses.some((l) => /microseconds/.test(l.message)));
});

test('MySQL: backticks, backslash escapes, UTC times, X\'…\' binary, no NaN', () => {
  const { sql, losses } = text(ds, { dialect: 'mysql', table: 'my table', primaryKey: 'we"ird `name`' });
  assert.match(sql, /CREATE TABLE `my table`/);
  assert.match(sql, /`we"ird ``name``` VARCHAR\(255\) PRIMARY KEY/);
  assert.match(sql, /'it\\'s'/);
  assert.match(sql, /'back\\\\slash'/);
  assert.match(sql, /'2023-11-14 22:13:20\.123456'/);
  assert.match(sql, /X'00ff27'/);
  assert.match(sql, /, NULL\)/);
  assert.ok(losses.some((l) => /no time zone/.test(l.message)));
  assert.ok(losses.some((l) => /no NaN/.test(l.message)));
});

test('SQLite: long numbers as text, 1/0 booleans', () => {
  const { sql, losses } = text(ds, { dialect: 'sqlite' });
  assert.match(sql, /"amount" TEXT/);
  assert.match(sql, /'12345678901234567890\.123456789'/);
  assert.match(sql, /, 1, X'00ff27'/);
  assert.ok(losses.some((l) => /keep every digit/.test(l.message)));
});

test('a key that repeats is left out with a note; COPY keeps empty text apart from empty cells', () => {
  const dup = table({ k: ['a', 'a', null], v: ['', null, '\\.'] });
  const { sql, losses } = text(dup, { primaryKey: 'k' });
  assert.doesNotMatch(sql, /PRIMARY KEY/);
  assert.ok(losses.some((l) => l.kind === 'dropped' && /2 rows are empty or repeated/.test(l.message)));
  const copy = text(dup, { sqlStatements: 'copy' }).sql;
  assert.match(copy, /COPY "data" \("k", "v"\) FROM STDIN WITH \(FORMAT csv\);\na,""\na,\n,"\\\."\n\\\.\n$/);
  // no CREATE TABLE when it is switched off
  assert.doesNotMatch(text(dup, { createTable: false }).sql, /CREATE TABLE/);
});
