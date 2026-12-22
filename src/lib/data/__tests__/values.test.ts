/* Typed values: exact decimals, calendars far from 1970, time zones, ordering, JSON that keeps every digit. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseJson } from '../json';
import { typeTextColumn } from '../types';
import { Decimal, LocalDate, Timestamp, civilFromDays, compare, daysFromCivil, jsonText, keyOf, parseTimestamp, show } from '../value';

test('decimals keep every digit and compare by value', () => {
  const d = Decimal.parse('-1234567890123456789012345678.0123456789')!;
  assert.equal(d.toString(), '-1234567890123456789012345678.0123456789');
  assert.equal(d.precision, 38);
  assert.equal(d.scale, 10);
  assert.equal(Decimal.parse('1.50')!.canonical(), '1.5');
  assert.equal(Decimal.parse('1e3')!.toString(), '1000');
  assert.equal(Decimal.parse('-2.5e-3')!.toString(), '-0.0025');
  assert.equal(Decimal.parse('0.1')!.fitsFloat(), true);
  assert.equal(Decimal.parse('0.12345678901234567')!.fitsFloat(), false);
  assert.equal(keyOf(Decimal.parse('1.50')!), keyOf(Decimal.parse('1.5')!));
  assert.equal(compare(Decimal.parse('10.01')!, 10), 1);
  assert.equal(compare(9007199254740993n, 9007199254740992), 1, 'bigint vs float compared exactly');
});

test('calendar: any year, leap days, the Gregorian round trip', () => {
  for (const [y, m, d] of [[1970, 1, 1], [1969, 12, 31], [1600, 2, 29], [2000, 2, 29], [-44, 3, 15], [9999, 12, 31], [1900, 3, 1]]) {
    assert.deepEqual(civilFromDays(daysFromCivil(y, m, d)), [y, m, d]);
  }
  assert.equal(new LocalDate(0).toString(), '1970-01-01');
  assert.equal(LocalDate.of(-44, 3, 15).toString(), '-000044-03-15');
});

test('timestamps keep nanoseconds and their offset', () => {
  const t = parseTimestamp('2024-03-10T18:04:56.123456789+05:30')!;
  assert.equal(t.zone, '+05:30');
  assert.equal(t.toString(), '2024-03-10T18:04:56.123456789+05:30');
  assert.equal(parseTimestamp('2024-03-10T12:34:56.123456789Z')!.ns, t.ns, 'same instant as UTC');
  assert.equal(parseTimestamp('1950-01-01 00:00')!.toString(), '1950-01-01T00:00:00');
  assert.equal(parseTimestamp('2023-02-29T00:00:00'), null, 'not a real date');
  assert.equal(new Timestamp(0n, 'Europe/Paris').toString(), '1970-01-01T01:00:00+01:00');
});

test('JSON keeps big integers, long decimals and odd keys exactly', () => {
  const v = parseJson('{"id": 9007199254740993, "neg": -9223372036854775808, "price": 0.12345678901234567890, "f": 1.5, "__proto__": {"x": 1}, "constructor": 2}') as Record<string, unknown>;
  assert.equal(v.id, 9007199254740993n);
  assert.equal(v.neg, -9223372036854775808n);
  assert.ok(v.price instanceof Decimal);
  assert.equal(String(v.price), '0.12345678901234567890');
  assert.equal(v.f, 1.5);
  assert.equal(Object.getPrototypeOf(v), null);
  assert.ok(Object.prototype.hasOwnProperty.call(v, '__proto__'), '__proto__ is data');
  assert.equal(({} as Record<string, unknown>).x, undefined, 'no prototype pollution');
  assert.equal(jsonText(v as never), '{"id":9007199254740993,"neg":-9223372036854775808,"price":0.12345678901234567890,"f":1.5,"__proto__":{"x":1},"constructor":2}');
  // the fast path and the exact path agree
  assert.deepEqual(parseJson('[1, 2.5, "x", null, true, {"a": [1]}]'), parseJson('[1, 2.5, "x", null, true, {"a": [1]}] '));
  assert.ok(parseJson('[1e400]') !== null && String((parseJson('[1e400]') as unknown[])[0]).startsWith('1'), 'huge exponent kept as a decimal');
});

test('JSON errors give the line and column; nesting is limited', () => {
  assert.throws(() => parseJson('{\n  "a": 1,\n  "b": tru\n}'), /line 3, column 8/);
  assert.throws(() => parseJson('"unterminated'), /not closed/);
  assert.throws(() => parseJson('['.repeat(100) + ']'.repeat(100), { depth: 64 }), /Nested more than 64/);
});

test('text columns: a type is chosen only when every cell fits it', () => {
  assert.deepEqual(typeTextColumn(['1', '2', null, '-3'], { on: true }).type, { t: 'int', bits: 32, signed: true });
  assert.equal(typeTextColumn(['007', '12'], { on: true }).type.t, 'string', 'leading zeros keep text');
  const big = typeTextColumn(['1', '9223372036854775807'], { on: true });
  assert.equal(big.type.t, 'int');
  assert.equal(big.values[1], 9223372036854775807n);
  const dec = typeTextColumn(['0.1', '12345678901234567.89'], { on: true });
  assert.equal(dec.type.t, 'decimal');
  assert.equal(show(dec.values[1]), '12345678901234567.89');
  assert.equal(typeTextColumn(['2024-01-01', '1999-12-31'], { on: true }).type.t, 'date');
  assert.equal(typeTextColumn(['2024-01-01', 'soon'], { on: true }).type.t, 'string');
  assert.equal(typeTextColumn(['true', 'FALSE'], { on: true }).type.t, 'bool');
  assert.equal(typeTextColumn(['yes', 'no'], { on: true }).type.t, 'string', 'yes/no only when asked');
  assert.equal(typeTextColumn(['1', '2'], { on: false }).type.t, 'string');
  assert.equal(typeTextColumn(['12', '2024-01-01'], { on: true, datesOnly: true }).type.t, 'string');
});
