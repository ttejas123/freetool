import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeColumn, type Dataset } from '../dataset';
import { compile, evaluate, ExprError, parse } from '../expr';
import { Decimal, LocalDate, parseTimestamp, show, type Value } from '../value';

const ds: Dataset = {
  rows: 4,
  meta: { format: 't', details: [], warnings: [] },
  columns: [
    makeColumn('Order total', [Decimal.parse('19.99'), Decimal.parse('0.10'), null, Decimal.parse('-5')]),
    makeColumn('qty', [3, 12, 1, 9007199254740993n]),
    makeColumn('name', ['  ada lovelace ', 'GRACE', null, 'Mei']),
    makeColumn('city', ['Pune', 'Oslo', 'Lima', 'pune']),
    makeColumn('day', [LocalDate.of(2024, 1, 31), LocalDate.of(2024, 2, 29), null, LocalDate.of(1969, 7, 20)]),
    makeColumn('ratio', [0.1, 0.2, 1.5, null]),
  ],
};
const run = (src: string) => evaluate(compile(src, ds), ds.rows);
const vals = (src: string) => run(src).values.map((v: Value) => (v === null ? null : show(v)));

test('exact arithmetic for integers and decimals; floats stay floats', () => {
  assert.deepEqual(vals('[Order total] * 3'), ['59.97', '0.30', null, '-15']);
  assert.deepEqual(vals('[Order total] + 0.01'), ['20.00', '0.11', null, '-4.99']);
  assert.deepEqual(vals('qty + 1'), ['4', '13', '2', '9007199254740994']);
  assert.deepEqual(vals('qty * qty')[3], '81129638414606699710187514626049');
  assert.deepEqual(vals('10 / 4'), ['2.5', '2.5', '2.5', '2.5']);
  assert.deepEqual(vals('1 / 3')[0], '0.333333333333');
  assert.deepEqual(vals('-2 / 3')[0], '-0.666666666667');
  assert.deepEqual(vals('ratio + ratio'), ['0.2', '0.4', '3', null]);
  assert.deepEqual(vals('round([Order total], 1)'), ['20.0', '0.1', null, '-5.0']);
  assert.deepEqual(vals('round(2.5) & "," & round(-2.5) & "," & round(1234, -2)')[0], '3,-3,1200');
  assert.deepEqual(vals('mod(7, 3) & floor(-1.5) & ceil(-1.5)')[0], '1-2-1');
});

test('nulls pass through; division by zero is reported per row', () => {
  const r = run('qty / ([qty] - 3)');
  assert.equal(r.values[0], null);
  assert.equal(r.errors.count, 1);
  assert.match(r.errors.examples[0].message, /division by zero/);
  assert.deepEqual(vals('coalesce(name, "none")')[2], 'none');
  assert.deepEqual(vals('name & "!"')[2], '!');
});

test('text functions, comparisons and logic', () => {
  assert.deepEqual(vals('title(squish(name))'), ['Ada Lovelace', 'Grace', null, 'Mei']);
  assert.deepEqual(vals('city = "Pune"'), ['true', 'false', 'false', 'false'], 'text equality is case-sensitive');
  assert.deepEqual(vals('lower(city) in ("pune", "lima")'), ['true', 'false', 'true', 'true']);
  assert.deepEqual(vals('city not in ("Oslo")'), ['true', 'false', 'true', 'true']);
  assert.deepEqual(vals('name is null'), ['false', 'false', 'true', 'false']);
  assert.deepEqual(vals('if(qty > 10, "bulk", "single")'), ['single', 'bulk', 'single', 'bulk']);
  assert.deepEqual(vals('case when qty < 2 then "one" when qty < 10 then "few" else "many" end'), ['few', 'many', 'one', 'many']);
  assert.deepEqual(vals('[Order total] = 19.990'), ['true', 'false', null, 'false']);
  assert.deepEqual(vals('left(city, 2) & right(city, 1) & mid(city, 2, 2) & length("😀a")')[0], 'Pueun2');
  assert.deepEqual(vals('split_part("a,b,c", ",", -1) & pad_left("7", 3, "0")')[0], 'c007');
  assert.deepEqual(vals('null and false'), ['false', 'false', 'false', 'false']);
  assert.deepEqual(vals('null or true'), ['true', 'true', 'true', 'true']);
});

test('dates', () => {
  assert.deepEqual(vals('add_months(day, 1)'), ['2024-02-29', '2024-03-29', null, '1969-08-20']);
  assert.deepEqual(vals('year(day) & "-" & weekday(day)')[3], '1969-7');
  assert.deepEqual(vals('days_between(day, date(2024, 3, 1))'), ['30', '1', null, '19948']);
  assert.deepEqual(vals('to_date("31/03/24", "dmy") & " " & to_date("03/31/2024", "mdy")')[0], '2024-03-31 2024-03-31');
  const ts = parseTimestamp('2024-01-01T23:30:00+05:30')!;
  const d2: Dataset = { ...ds, columns: [makeColumn('t', [ts, null, null, null])] };
  assert.deepEqual(show(evaluate(compile('hour(t) & ":" & day(t)', d2), 1).values[0]), '23:1', 'parts use the value’s own zone');
});

test('clear errors at compile time', () => {
  assert.throws(() => compile('[missing] + 1', ds), /no column called “missing”/);
  assert.throws(() => compile('upper(name, 2)', ds), /upper takes 1 value/);
  assert.throws(() => compile('evil(1)', ds), /no function called “evil”/);
  assert.throws(() => parse('1 +'), /ends too early/);
  assert.throws(() => parse('(1 + 2'), /Expected “\)”/);
  assert.throws(() => parse('1 2'), /Something is missing/);
  assert.throws(() => parse('"open'), /not closed/);
  assert.throws(() => parse('a.b'), /not allowed/);
  assert.throws(() => parse('('.repeat(500) + '1' + ')'.repeat(500)), ExprError);
  assert.equal(run('"a" + "b"').errors.examples[0].message, 'use & to join texts');
});

test('no way out of the sandbox', () => {
  for (const src of ['constructor', '__proto__', 'toString()', 'constructor("return 1")()', 'hasOwnProperty(1)', 'valueOf()']) {
    assert.throws(() => compile(src, ds), ExprError, src);
  }
  const weird: Dataset = { ...ds, columns: [makeColumn('__proto__', [1, 2, 3, 4])] };
  assert.deepEqual(evaluate(compile('[__proto__] * 2', weird), 4).values, [2, 4, 6, 8]);
});
