/*
 * Round trips through every readable and writable format, and the silent-loss guarantee:
 * if a value comes back different, the writer must have reported it.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FORMATS, formatInfo, type FormatId } from '../formats';
import { readData, writeData } from '../io';
import type { Dataset } from '../dataset';
import { keyOf, show } from '../value';
import { read, rich, write } from './fixtures';

const both = FORMATS.filter((f) => f.read && f.write).map((f) => f.id);

const roundTrip = async (ds: Dataset, f: FormatId) => {
  const w = await writeData(ds, f, write());
  const r = await readData(w.bytes, `data.${formatInfo(f).exts[0]}`, read({ format: f }));
  return { w, back: r.dataset };
};

/** Columns whose values changed, with the first difference. */
const changes = (a: Dataset, b: Dataset) => {
  const out: { column: string; row: number; was: string; now: string }[] = [];
  for (const c of a.columns) {
    const d = b.columns.find((x) => x.name === c.name);
    if (!d) {
      out.push({ column: c.name, row: -1, was: 'column', now: 'missing' });
      continue;
    }
    for (let i = 0; i < a.rows; i++) {
      const x = c.values[i] ?? null;
      const y = d.values[i] ?? null;
      if (keyOf(x) !== keyOf(y)) {
        out.push({ column: c.name, row: i, was: `${show(x)} (${x === null ? 'null' : typeof x === 'object' ? x.constructor?.name ?? 'object' : typeof x})`, now: `${show(y)} (${y === null ? 'null' : typeof y === 'object' ? y.constructor?.name ?? 'object' : typeof y})` });
        break;
      }
    }
  }
  return out;
};

for (const f of both) {
  test(`${formatInfo(f).name}: nothing changes without a reported loss`, async () => {
    const src = rich();
    const { w, back } = await roundTrip(src, f);
    assert.equal(back.rows, src.rows, 'row count');
    const reported = (col: string) => w.losses.some((l) => l.column === col || l.column === undefined);
    const silent = changes(src, back).filter((c) => !reported(c.column));
    assert.deepEqual(silent, [], `silent changes in ${f}:\n${JSON.stringify(silent, null, 1)}\nlosses: ${JSON.stringify(w.losses.map((l) => `${l.column}: ${l.message}`), null, 1)}`);
  });
}

test('typed formats keep big integers, decimals, dates, times and binary exactly', async () => {
  const exact = ['id', 'big', 'ubig', 'price', 'ratio', 'ok', 'day', 'at_utc', 'at_local', 'clock', 'name', 'note'];
  for (const f of ['parquet', 'arrow', 'arrows', 'feather', 'json', 'jsonl', 'yaml'] as FormatId[]) {
    const { back } = await roundTrip(rich(), f);
    const diff = changes(rich(), back).filter((c) => exact.includes(c.column));
    assert.deepEqual(diff, [], `${f} changed exact columns`);
  }
  // Arrow keeps everything: nested values, zones, integers wider than 64 bits (as DECIMAL(n,0))
  for (const f of ['arrow', 'arrows', 'feather'] as FormatId[]) {
    const { w, back } = await roundTrip(rich(), f);
    assert.deepEqual(changes(rich(), back), [], `${f} changed something`);
    assert.deepEqual(w.losses, [], `${f} reported a loss`);
    assert.equal(back.columns.find((c) => c.name === 'at_ist')!.type.t, 'timestamp');
  }
});

test('text formats bring numbers and dates back exactly when types are spotted', async () => {
  for (const f of ['csv', 'tsv', 'xml'] as FormatId[]) {
    const { back } = await roundTrip(rich(), f);
    const diff = changes(rich(), back).filter((c) => ['id', 'big', 'ubig', 'huge', 'price', 'ratio', 'day', 'at_utc', 'at_local', 'at_ist', 'clock'].includes(c.column));
    assert.deepEqual(diff, [], `${f} changed typed columns`);
  }
});

test('spreadsheets report what they cannot hold', async () => {
  for (const f of ['xlsx', 'ods', 'xls', 'xlsb'] as FormatId[]) {
    const { w } = await roundTrip(rich(), f);
    const has = (col: string, re: RegExp) => w.losses.some((l) => l.column === col && re.test(l.message));
    assert.ok(has('big', /digits/), `${f}: big integers`);
    assert.ok(has('price', /digits/), `${f}: long decimals`);
    assert.ok(has('at_ist', /zone/i), `${f}: time zones`);
    assert.ok(has('day', /1900/), `${f}: dates before 1900`);
    assert.ok(has('tags', /JSON/), `${f}: lists`);
  }
});

test('CSV: quoting, formula guard, encodings, separators', async () => {
  const ds = rich();
  const w = await writeData(ds, 'csv', write());
  const t = new TextDecoder().decode(w.bytes);
  assert.ok(t.includes(`"line one\nline ""two"", three"`), 'newlines and quotes are quoted');
  assert.ok(t.includes(`'=SUM(A1:A9)`), 'formula guarded');
  assert.ok(w.losses.some((l) => l.column === 'note' && /formula/.test(l.message)));
  const off = new TextDecoder().decode((await writeData(ds, 'csv', write({ formulaGuard: false }))).bytes);
  assert.ok(off.includes(',=SUM(A1:A9),') || off.includes('=SUM(A1:A9)'), 'guard can be turned off');
  // Windows-1252 cannot hold Arabic or CJK: counted, written as "?"
  const cp = await writeData(ds, 'csv', write({ encoding: 'windows-1252' }));
  assert.ok(cp.losses.some((l) => /windows-1252/.test(l.message) && l.count > 5));
  // semicolons with decimal commas read back
  const eu = await writeData(ds, 'csv', write({ delimiter: ';', decimalSep: ',' }));
  const back = await readData(eu.bytes, 'eu.csv', read({ types: { on: true, decimal: ',' } }));
  assert.equal(show(back.dataset.columns.find((c) => c.name === 'ratio')!.values[1]), '-2.5');
});

test('Arrow keeps column order, even for names that look like numbers', async () => {
  const ds: Dataset = { rows: 1, meta: { format: 't', details: [], warnings: [] }, columns: ['b', '2', 'a', '1'].map((name) => ({ name, type: { t: 'int', bits: 32, signed: true }, values: [1] })) };
  const { back } = await roundTrip(ds, 'arrow');
  assert.deepEqual(back.columns.map((c) => c.name), ['b', '2', 'a', '1']);
});

test('SQL, Markdown and HTML escape what they must', async () => {
  const ds = rich();
  const sql = new TextDecoder().decode((await writeData(ds, 'sql', write({ table: 'my "table"' }))).bytes);
  assert.ok(sql.startsWith('CREATE TABLE "my ""table""" ('));
  assert.ok(sql.includes('"big" BIGINT') && sql.includes('"price" NUMERIC(38,10)') && sql.includes('"at_ist" TIMESTAMP WITH TIME ZONE'));
  assert.ok(sql.includes("'line one\nline \"two\", three'"));
  assert.ok(sql.includes('9223372036854775807') && sql.includes('1234567890123456789012345678.0123456789'));
  const html = new TextDecoder().decode((await writeData({ ...ds, columns: [{ name: '<b>', type: { t: 'string' }, values: ['<script>alert(1)</script>', null, null, null] }] }, 'html', write())).bytes);
  assert.ok(!html.includes('<script>') && html.includes('&lt;script&gt;') && html.includes('<th>&lt;b&gt;</th>'));
  const md = new TextDecoder().decode((await writeData({ ...ds, columns: [{ name: 'a|b', type: { t: 'string' }, values: ['x|y', 'two\nlines', null, null] }] }, 'markdown', write())).bytes);
  assert.ok(md.includes('a\\|b') && md.includes('x\\|y') && md.includes('two<br>lines'));
});
