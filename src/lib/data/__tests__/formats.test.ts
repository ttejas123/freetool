/*
 * Reading files made by other tools, CSV options, Excel dates, security and the transform steps.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import * as XLSX from 'xlsx';
import type { Dataset } from '../dataset';
import { detect, readData, writeData } from '../io';
import { DataError, LimitError, limits } from '../limits';
import { lz4Frame } from '../readers/arrowCodecs';
import { applySteps, defaultSteps, viewRows } from '../transform';
import { typeLabel } from '../types';
import { Decimal, isStruct, parseDate, show } from '../value';
import { bytes, read, rich, text, write } from './fixtures';

const FILES = join(process.cwd(), 'src/lib/data/__tests__/files');
const file = (n: string) => new Uint8Array(readFileSync(join(FILES, n)));
const col = (ds: Dataset, name: string) => {
  const c = ds.columns.find((x) => x.name === name);
  assert.ok(c, `column ${name}`);
  return { type: typeLabel(c.type), values: c.values.map((v) => (v === null ? null : show(v))) };
};
const rejects = async (p: Promise<unknown>, re: RegExp) => {
  await assert.rejects(p, (e: Error) => {
    assert.ok(e instanceof DataError, `a DataError, got ${e}`);
    assert.match(e.message, re);
    return true;
  });
};

// files written by pyarrow 21 (make-pyarrow-files.py)
test('Parquet from pyarrow: every type exact, snappy and zstd', async () => {
  for (const n of ['pyarrow-snappy.parquet', 'pyarrow-zstd.parquet']) {
    const ds = (await readData(file(n), n, read())).dataset;
    assert.equal(ds.rows, 3);
    assert.deepEqual(col(ds, 'u64'), { type: 'uint64', values: ['18446744073709551615', '0', null] });
    assert.deepEqual(col(ds, 'i64').values, ['-9223372036854775808', '9007199254740993', null]);
    assert.deepEqual(col(ds, 'dec'), { type: 'decimal(38,10)', values: ['1234567890123456789012345678.0123456789', '-0.0000000001', null] });
    assert.deepEqual(col(ds, 'dec256').values, ['123456789012345678901234567890123456789012345.12345', null, '1.00000']);
    assert.deepEqual(col(ds, 'd').values, ['1969-07-20', '2099-12-31', null]);
    assert.deepEqual(col(ds, 'ts_utc').values, ['2024-03-10T12:34:56.123456Z', null, '1950-01-01T00:00:00Z']);
    assert.deepEqual(col(ds, 'ts_ns').values, ['2024-03-10T12:34:56.123456789Z', null, '1970-01-01T00:00:00Z']);
    assert.deepEqual(col(ds, 'ts_naive'), { type: 'timestamp', values: ['2024-03-10T08:00:00', null, '1999-12-31T23:59:59.5'] });
    assert.deepEqual(col(ds, 'tm').values, ['12:34:56.123456', '00:00:00', null]);
    assert.deepEqual(col(ds, 's').values, ['Ada', 'مرحبا 漢字 😀', null]);
    assert.deepEqual(col(ds, 'b'), { type: 'binary', values: ['0x0001ff', '0x', null] });
    assert.deepEqual(col(ds, 'lst').values, ['[1,2]', '[]', null]);
    assert.deepEqual(col(ds, 'st').values, ['{"a":"x","b":1}', null, '{"a":null,"b":9007199254740993}']);
    assert.deepEqual(col(ds, 'dict').values, ['red', 'blue', 'red']);
  }
});

test('Parquet INT96 timestamps (Spark) are wall-clock times', async () => {
  const ds = (await readData(file('pyarrow-int96.parquet'), 'x.parquet', read())).dataset;
  assert.deepEqual(col(ds, 'ts_naive'), { type: 'timestamp', values: ['2024-03-10T08:00:00', null, '1999-12-31T23:59:59.5'] });
});

test('Feather compressed with LZ4 or Zstandard (the pyarrow and pandas default)', async () => {
  for (const n of ['pyarrow-lz4.feather', 'pyarrow-zstd.feather']) {
    const ds = (await readData(file(n), n, read())).dataset;
    assert.equal(ds.rows, 3);
    assert.deepEqual(col(ds, 'dec').values, ['1234567890123456789012345678.0123456789', '-0.0000000001', null]);
    assert.deepEqual(col(ds, 'dict').values, ['red', 'blue', 'red']);
    assert.deepEqual(col(ds, 's').values, ['Ada', 'مرحبا 漢字 😀', null]);
  }
  // the Feather written by pyarrow keeps the column zone; Parquet only says "UTC"
  const ds = (await readData(file('pyarrow-lz4.feather'), 'x.feather', read())).dataset;
  assert.deepEqual(col(ds, 'ts_ns'), { type: 'timestamp Asia/Kolkata', values: ['2024-03-10T18:04:56.123456789+05:30', null, '1970-01-01T05:30:00+05:30'] });
});

test('LZ4 frames: literals, overlapping matches, damaged input', () => {
  // frame: magic, FLG (version 1, independent blocks), BD, header checksum, one block, end mark
  const block = [0x1f, 0x61, 0x01, 0x00, 0x05, 0x50, 0x62, 0x63, 0x64, 0x65, 0x66]; // "a", then a 24-byte match one byte back (overlapping), then "bcdef"
  const frame = Uint8Array.from([0x04, 0x22, 0x4d, 0x18, 0x60, 0x40, 0x82, block.length, 0, 0, 0, ...block, 0, 0, 0, 0]);
  assert.equal(new TextDecoder().decode(lz4Frame(frame)), 'a'.repeat(25) + 'bcdef');
  assert.throws(() => lz4Frame(Uint8Array.from([0x04, 0x22, 0x4d, 0x18, 0x60, 0x40, 0x82, 3, 0, 0, 0, 0x00, 0x09, 0x00, 0, 0, 0, 0])), /damaged/);
});

test('CSV: separators and quotes are detected; options are obeyed', async () => {
  const semi = (await readData(bytes('a;b\n"x;y";2\n'), 'x.csv', read())).dataset;
  assert.deepEqual(col(semi, 'a').values, ['x;y']);
  assert.ok(semi.meta.details.some((d) => /;|semicolon/i.test(d.value)));
  const skip = (await readData(bytes('report\nmade today\nname,n\nAda,1\n'), 'x.csv', read({ skipRows: 2 }))).dataset;
  assert.deepEqual(col(skip, 'n'), { type: 'int32', values: ['1'] });
  const noHead = (await readData(bytes('1,2\n3,4\n'), 'x.csv', read({ header: false }))).dataset;
  assert.equal(noHead.rows, 2);
  const nulls = (await readData(bytes('a,b\nNA,1\nx,\n'), 'x.csv', read({ nullTokens: ['', 'NA'] }))).dataset;
  assert.deepEqual(col(nulls, 'a').values, [null, 'x']);
  assert.deepEqual(col(nulls, 'b').values, ['1', null]);
  const ragged = (await readData(bytes('a,b\n1,2,3\n4\n'), 'x.csv', read())).dataset;
  assert.ok(ragged.meta.warnings.some((w) => /row/i.test(w)), 'ragged rows are reported');
  const raw = (await readData(bytes('zip,n\n00123,1.50\n'), 'x.csv', read({ types: { on: false } }))).dataset;
  assert.deepEqual(col(raw, 'n'), { type: 'string', values: ['1.50'] });
  const zip = (await readData(bytes('zip\n00123\n04567\n'), 'x.csv', read())).dataset;
  assert.deepEqual(col(zip, 'zip').values, ['00123', '04567'], 'leading zeros stay text');
  const big = (await readData(bytes('n\n12345678901234567890\n0.1000000000000000055511\n'), 'x.csv', read())).dataset;
  assert.deepEqual(col(big, 'n').values, ['12345678901234567890', '0.1000000000000000055511'], 'no digit is lost');
});

test('CSV: encodings', async () => {
  const cp = Uint8Array.from([0x6e, 0x61, 0x6d, 0x65, 0x0a, 0x63, 0x61, 0x66, 0xe9, 0x20, 0x80, 0x0a]); // "name\ncafé €"
  const r = await readData(cp, 'x.csv', read());
  assert.deepEqual(col(r.dataset, 'name').values, ['café €']);
  assert.ok(r.dataset.meta.details.some((d) => /1252/.test(d.value)));
  const u16 = new Uint8Array([0xff, 0xfe, ...[...'a\nü\n'].flatMap((ch) => [ch.charCodeAt(0), 0])]);
  assert.deepEqual(col((await readData(u16, 'x.csv', read())).dataset, 'a').values, ['ü']);
  for (const enc of ['utf-8-bom', 'utf-16le', 'utf-16be', 'windows-1252'] as const) {
    const ds: Dataset = { rows: 1, meta: { format: 't', details: [], warnings: [] }, columns: [{ name: 'a', type: { t: 'string' }, values: ['café'] }] };
    const w = await writeData(ds, 'csv', write({ encoding: enc }));
    assert.deepEqual(col((await readData(w.bytes, 'x.csv', read())).dataset, 'a').values, ['café'], enc);
  }
});

test('CSV: a broken quote names the row', async () => {
  await rejects(readData(bytes('a,b\n1,2\n"open,3\n'), 'x.csv', read()), /line|row/i);
});

test('Excel: dates on both sides of 1 March 1900, and the 1904 date system', async () => {
  const days = ['1900-02-28', '1900-03-01', '1904-01-01', '1969-07-20', '2099-12-31'];
  const ds: Dataset = { rows: days.length, meta: { format: 't', details: [], warnings: [] }, columns: [{ name: 'd', type: { t: 'date' }, values: days.map((d) => parseDate(d)!) }] };
  for (const f of ['xlsx', 'xls', 'xlsb', 'ods'] as const) {
    const w = await writeData(ds, f, write());
    const back = (await readData(w.bytes, `x.${f}`, read())).dataset;
    assert.deepEqual(col(back, 'd'), { type: 'date', values: days }, f);
  }
  // a workbook in the 1904 system, made by SheetJS directly
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([['d'], [{ t: 'n', v: 0, z: 'yyyy-mm-dd' }], [{ t: 'n', v: 24107, z: 'yyyy-mm-dd' }]]);
  XLSX.utils.book_append_sheet(wb, ws, 'S');
  wb.Workbook = { WBProps: { date1904: true } };
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  const r = (await readData(new Uint8Array(out), 'x.xlsx', read())).dataset;
  assert.deepEqual(col(r, 'd').values, ['1904-01-01', '1970-01-01']);
});

test('Excel: limits are refused before writing', async () => {
  const wide: Dataset = { rows: 1, meta: { format: 't', details: [], warnings: [] }, columns: Array.from({ length: 300 }, (_, i) => ({ name: `c${i}`, type: { t: 'int', bits: 32, signed: true } as const, values: [i] })) };
  await rejects(writeData(wide, 'xls', write()), /256|columns/);
});

test('security: XML entities, deep nesting, prototype keys', async () => {
  await rejects(readData(bytes('<?xml version="1.0"?><!DOCTYPE r [<!ENTITY x SYSTEM "file:///etc/passwd">]><r><a>&x;</a></r>'), 'x.xml', read()), /entit/i);
  await rejects(readData(bytes('<!DOCTYPE r [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;">]><r>&b;</r>'), 'x.xml', read()), /entit/i);
  const xml = (await readData(bytes('<r><i><a>&lt;b&gt; &amp; &#233;</a></i><i><a>x</a></i></r>'), 'x.xml', read())).dataset;
  assert.deepEqual(col(xml, 'a').values, ['<b> & é', 'x']);
  const deep = '['.repeat(5000) + ']'.repeat(5000);
  await rejects(readData(bytes(deep), 'x.json', read()), /nest|deep/i);
  await rejects(readData(bytes('<a>'.repeat(5000) + '</a>'.repeat(5000)), 'x.xml', read()), /nest|deep|could not/i);
  for (const [name, src] of [
    ['x.json', '[{"__proto__":{"polluted":1},"constructor":{"prototype":{"polluted":1}},"a":1}]'],
    ['x.yaml', '- __proto__:\n    polluted: 1\n  a: 1\n'],
  ]) {
    const ds = (await readData(bytes(src), name, read())).dataset;
    assert.equal(({} as Record<string, unknown>).polluted, undefined, `${name} polluted Object.prototype`);
    assert.ok(ds.columns.some((c) => c.name === '__proto__'), `${name} keeps the key as data`);
    const v = ds.columns.find((c) => c.name === '__proto__')!.values[0];
    assert.ok(isStruct(v) && Object.getPrototypeOf(v) === null);
  }
  await rejects(readData(bytes('<r><i><__proto__><polluted>1</polluted></__proto__><a>1</a></i><i><a>2</a></i></r>'), 'x.xml', read()), /__proto__.*refused/);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  const yamlAlias = '- &a [1,2]\n- *a\n';
  assert.equal((await readData(bytes(yamlAlias), 'x.yaml', read())).dataset.rows, 2);
});

test('security: refused files and size limits', async () => {
  // archives and PDFs are read now (formats4.test.ts); damaged ones are refused with a reason
  await assert.rejects(readData(Uint8Array.from([0x1f, 0x8b, 8, 0]), 'x.csv.gz', read()), /damaged/);
  await assert.rejects(readData(bytes('%PDF-1.7\n'), 'x.pdf', read()), /PDF could not be read/);
  assert.throws(() => detect(bytes('a,b\n'), 'x.parquet'), /Parquet|not/i);
  const tiny = { ...limits(4), fileBytes: 10 };
  await assert.rejects(readData(bytes('a,b\n1,2\n3,4\n'), 'x.csv', read(), tiny), LimitError);
  const fewCells = { ...limits(4), cells: 3 };
  await assert.rejects(readData(bytes('a,b\n1,2\n3,4\n'), 'x.csv', read(), fewCells), LimitError);
});

test('security: spreadsheet formulas are neutralised in CSV unless turned off', async () => {
  const ds: Dataset = { rows: 5, meta: { format: 't', details: [], warnings: [] }, columns: [{ name: 'a', type: { t: 'string' }, values: ['=1+1', '+cmd', '-2+3', '@SUM(1)', '\tx'] }, { name: 'n', type: { t: 'int', bits: 32, signed: true }, values: [-1, 2, 3, 4, 5] }] };
  const t = text((await writeData(ds, 'csv', write())).bytes);
  for (const s of ["'=1+1", "'+cmd", "'-2+3", "'@SUM(1)"]) assert.ok(t.includes(s), s);
  assert.ok(t.includes('\n') && t.includes(',-1'), 'negative numbers are not touched');
});

test('transform: flatten, choose and rename columns, trim, empty rows, duplicates', () => {
  const ds = rich();
  const flat = applySteps(ds, { ...defaultSteps(), flatten: true }, new Map()).dataset;
  assert.ok(flat.columns.some((c) => c.name === 'address.city'));
  const chosen = applySteps(ds, { ...defaultSteps(), columns: [{ name: 'name', label: 'Who', keep: true }, { name: 'id', label: 'id', keep: true }, ...ds.columns.filter((c) => !['name', 'id'].includes(c.name)).map((c) => ({ name: c.name, label: c.name, keep: false }))] }, new Map()).dataset;
  assert.deepEqual(chosen.columns.map((c) => c.name), ['Who', 'id']);
  const dup: Dataset = { rows: 4, meta: { format: 't', details: [], warnings: [] }, columns: [{ name: 'p', type: { t: 'decimal', precision: 3, scale: 2 }, values: [Decimal.parse('1.50'), Decimal.parse('1.5'), null, Decimal.parse('2')] }, { name: 's', type: { t: 'string' }, values: [' a ', 'a', null, 'b'] }] };
  const r = applySteps(dup, { ...defaultSteps(), trim: true, dropEmpty: true, dedupe: true }, new Map());
  assert.equal(r.dataset.rows, 2, '1.50 and 1.5 are the same; the empty row goes');
  assert.deepEqual([...r.ids], [0, 3], 'rows keep their source position');
  const edits = new Map([[3, new Map([['s', 'B' as const]])]]);
  assert.deepEqual(col(applySteps(dup, defaultSteps(), edits).dataset, 's').values, ['a', 'a', 'B']);
});

test('view: filter, search and sort keep exact numeric order with nulls last', () => {
  const ds: Dataset = { rows: 5, meta: { format: 't', details: [], warnings: [] }, columns: [{ name: 'n', type: { t: 'bigint' }, values: [9007199254740993n, null, 9007199254740992n, -5n, 10n] }, { name: 's', type: { t: 'string' }, values: ['item 10', 'item 2', null, 'Item 1', 'other'] }] };
  assert.deepEqual([...viewRows(ds, { filters: [], search: '', sort: { column: 'n', desc: false } })], [3, 4, 2, 0, 1]);
  assert.deepEqual([...viewRows(ds, { filters: [], search: '', sort: { column: 'n', desc: true } })], [0, 2, 4, 3, 1]);
  assert.deepEqual([...viewRows(ds, { filters: [], search: '', sort: { column: 's', desc: false } })], [3, 1, 0, 4, 2]);
  assert.deepEqual([...viewRows(ds, { filters: [{ column: 'n', op: 'gt', value: '9007199254740992' }], search: '' })], [0]);
  assert.deepEqual([...viewRows(ds, { filters: [{ column: 's', op: 'empty', value: '' }], search: '' })], [2]);
  assert.deepEqual([...viewRows(ds, { filters: [], search: 'ITEM' })], [0, 1, 3]);
});
