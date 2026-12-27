import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as XLSX from 'xlsx';
import { compareTables, readCsv, readSpreadsheet, matchSheets, flatChanges, tableChangesCsv, tableReportXlsx, normDate, numOf } from '../table';

const csv = async (t: string) => (await readCsv(t)).sheets[0];

test('rows matched by key: changed cells, added and removed rows, reordering', async () => {
  const a = await csv('id,name,qty\n1,Ann,2\n2,Bob,5\n3,Cy,1\n');
  const b = await csv('id,name,qty\n3,Cy,1\n1,Ann,3\n4,Di,9\n');
  const d = compareTables(a, b, { keys: ['id'] });
  const byKey = Object.fromEntries(d.rows.map((r) => [r.key, r]));
  assert.equal(byKey['1'].type, 'change');
  assert.equal(d.columns[byKey['1'].changes[0].col].name, 'qty');
  assert.equal(byKey['2'].type, 'del');
  assert.equal(byKey['4'].type, 'add');
  assert.equal(d.stats.rowsMoved, 1, 'one row is out of order');
  assert.equal(d.stats.cellsChanged, 1);
});

test('composite keys, duplicate keys and missing key columns', async () => {
  const a = await csv('region,sku,price\nN,A,1\nN,B,2\nS,A,3\nS,A,4\n');
  const b = await csv('region,sku,price\nN,A,1\nN,B,2\nS,A,3\n');
  const d = compareTables(a, b, { keys: ['region', 'sku'] });
  assert.deepEqual(d.duplicates.map((x) => [x.side, x.key, x.rows]), [['left', 'S · A', [2, 3]]]);
  assert.equal(d.stats.rowsRemoved, 1);
  assert.equal(d.stats.rowsChanged, 0);
  const bad = compareTables(a, b, { keys: ['nope'] });
  assert.equal(bad.keyProblems.length, 1);
});

test('without keys: inserted rows are found, not every row after them', async () => {
  const a = await csv('x\n1\n2\n3\n4\n');
  const b = await csv('x\n1\nnew\n2\n3\n4\n');
  const d = compareTables(a, b);
  assert.deepEqual(d.rows.map((r) => r.type), ['same', 'add', 'same', 'same', 'same']);
});

test('columns by name: added, removed and reordered columns', async () => {
  const a = await csv('a,b,c\n1,2,3\n');
  const b = await csv('c,a,d\n3,1,4\n');
  const d = compareTables(a, b);
  assert.equal(d.stats.colsAdded, 1);
  assert.equal(d.stats.colsRemoved, 1);
  assert.equal(d.stats.cellsChanged, 0, 'a and c are matched by name');
  const byPos = compareTables(a, b, { columns: 'position' });
  assert.ok(byPos.stats.cellsChanged > 0);
});

test('leading zeros, empty cells, quoted fields, numbers, dates and tolerance', async () => {
  const a = await csv('code,amt,when,note\n007,"1,234.50",03/10/2024,"say ""hi"", ok"\n0,1,,x\n');
  const b = await csv('code,amt,when,note\n7,1234.5,2024-10-03,"say ""hi"", ok"\n0.0,1.004,,\n');
  const d = compareTables(a, b, { dates: 'dmy', tolerance: 0.01 });
  const cols = d.rows.flatMap((r) => r.changes.map((c) => d.columns[c.col].name));
  assert.deepEqual(cols.sort(), ['code', 'note'], '007 ≠ 7; empty ≠ "x"; amounts and dates match');
  assert.equal(numOf('007'), null);
  assert.equal(numOf('1,234.5'), 1234.5);
  assert.equal(normDate('03/10/2024', 'mdy'), '2024-03-10');
  assert.equal(normDate('10 Mar 2024', 'dmy'), '2024-03-10');
  assert.equal(normDate('2024-02-30', 'dmy'), '2024-02-30', 'not validated beyond 1–31');
  const strict = compareTables(a, b, { numbers: false });
  assert.ok(strict.stats.cellsChanged >= 3);
});

const book = (sheets: Record<string, (string | number | { f: string; v: number; z?: string })[][]>) => {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) {
    const ws = XLSX.utils.aoa_to_sheet(rows.map((r) => r.map((c) => (typeof c === 'object' ? null : c))));
    rows.forEach((r, ri) =>
      r.forEach((c, ci) => {
        if (typeof c === 'object') ws[XLSX.utils.encode_cell({ r: ri, c: ci })] = { t: 'n', v: c.v, f: c.f, ...(c.z && { z: c.z }) };
      }),
    );
    XLSX.utils.book_append_sheet(wb, ws, name);
  }
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
};

test('workbooks: sheets added and removed, formulas versus cached values, formats', async () => {
  const a = await readSpreadsheet(book({ Totals: [['item', 'n', 'sum'], ['a', 2, { f: 'B2*2', v: 4 }], ['b', 3, { f: 'B3*2', v: 6, z: '0.00' }]], Old: [['x']] }));
  const b = await readSpreadsheet(book({ Totals: [['item', 'n', 'sum'], ['a', 2, { f: 'B2+B2', v: 4 }], ['b', 3, { f: 'B3*2', v: 7, z: '0%' }]], New: [['y']] }));
  const m = matchSheets(a, b);
  assert.deepEqual(m.map((x) => [x.name, x.a !== undefined, x.b !== undefined]), [['Totals', true, true], ['Old', true, false], ['New', false, true]]);
  const values = compareTables(a.sheets[0], b.sheets[0], { compare: 'values' });
  assert.equal(values.stats.cellsChanged, 1, 'only the cached 6 → 7 differs');
  const both = compareTables(a.sheets[0], b.sheets[0], { compare: 'both', formats: true });
  const kinds = both.rows.flatMap((r) => r.changes.map((c) => c.kind)).sort();
  assert.deepEqual(kinds, ['formula', 'result']);
  const fmt = compareTables(a.sheets[0], b.sheets[0], { compare: 'formulas', formats: true });
  assert.deepEqual(fmt.rows.flatMap((r) => r.changes.map((c) => c.kind)).sort(), ['format', 'formula']);
  assert.equal(a.sheets[0].rows[1][2].f, 'B2*2');
});

test('exports: CSV guarded against formulas, annotated XLSX readable', async () => {
  const a = await csv('id,v\n1,=1+1\n2,x\n');
  const b = await csv('id,v\n1,=2+2\n3,y\n');
  const d = compareTables(a, b, { keys: ['id'] });
  const flat = flatChanges(d, 'S', true);
  assert.deepEqual(flat.map((c) => c.change).sort(), ['cell changed', 'row added', 'row removed']);
  const out = tableChangesCsv(flat);
  assert.match(out, /'=1\+1/);
  assert.match(out, /'=2\+2/);
  const bytes = await tableReportXlsx([{ sheet: 'S', diff: d, header: true }], 'Report');
  const back = XLSX.read(bytes, { type: 'array', cellFormula: true });
  assert.deepEqual(back.SheetNames, ['Summary', 'Changes', 'S']);
  const s = back.Sheets.S;
  const cell = Object.entries(s).find(([k, c]) => !k.startsWith('!') && (c as XLSX.CellObject).v === '=2+2');
  assert.ok(cell, 'the formula text is stored as text');
  assert.equal((cell![1] as XLSX.CellObject).f, undefined, 'never as a formula');
  assert.ok(((cell![1] as XLSX.CellObject & { c?: { t: string }[] }).c ?? [])[0]?.t.includes('Was: =1+1'));
});
