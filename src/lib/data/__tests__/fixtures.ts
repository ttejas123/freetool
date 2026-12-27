/* A dataset with every hard case: big integers, long decimals, dates far from 1970, zones, Unicode, binary, nesting, nulls. */
import { emptyMeta, type Dataset } from '../dataset';
import { defaultRead, defaultWrite } from '../options';
import { T, makeStruct } from '../types';
import { Decimal, LocalDate, TimeOfDay, parseTimestamp, type Value } from '../value';

export const ts = (s: string) => parseTimestamp(s)!;

export const rich = (): Dataset => {
  const col = (name: string, type: Dataset['columns'][number]['type'], values: Value[]) => ({ name, type, values });
  return {
    rows: 4,
    meta: emptyMeta('test'),
    columns: [
      col('id', T.int32, [1, 2, 3, -2147483648]),
      col('big', T.int64, [9223372036854775807n, -9223372036854775808n, 9007199254740993n, null]),
      col('ubig', T.uint64, [18446744073709551615n, 0n, 1n, null]),
      col('huge', T.bigint, [123456789012345678901234567890n, -1n, null, 0n]),
      col('price', { t: 'decimal', precision: 38, scale: 10 }, [Decimal.parse('1234567890123456789012345678.0123456789')!, Decimal.parse('-0.0000000001')!, Decimal.parse('19.9900000000')!, null]),
      col('ratio', T.float64, [0.1, -2.5, 1e-7, null]),
      col('ok', T.bool, [true, false, null, true]),
      col('day', T.date, [LocalDate.of(1969, 7, 20), LocalDate.of(2099, 12, 31), LocalDate.of(1600, 2, 29), null]),
      col('at_utc', { t: 'timestamp', unit: 'us', zone: 'Z' }, [ts('2024-03-10T12:34:56.123456Z'), ts('1950-01-01T00:00:00Z'), ts('2040-02-29T23:59:59Z'), null]),
      col('at_local', { t: 'timestamp', unit: 'us', zone: null }, [ts('2024-03-10T08:00:00'), ts('2024-11-03T01:30:00'), null, ts('1999-12-31T23:59:59.5')]),
      col('at_ist', { t: 'timestamp', unit: 'us', zone: '+05:30' }, [ts('2024-03-10T18:04:56+05:30'), ts('2024-01-01T00:00:00+05:30'), null, ts('2024-06-30T23:59:59+05:30')]),
      col('clock', { t: 'time', unit: 'us' }, [new TimeOfDay(45296123456000n), new TimeOfDay(0n), null, new TimeOfDay(86399000000000n)]),
      col('name', T.string, ['Ada Lovelace', 'مرحبا بالعالم', '漢字 😀 é\u0301', '']),
      col('note', T.string, ['=SUM(A1:A9)', 'line one\nline "two", three', null, '  spaced  ']),
      col('blob', T.binary, [new Uint8Array([0, 1, 2, 255]), new Uint8Array([]), null, new Uint8Array([104, 105])]),
      col('tags', { t: 'list', of: T.string }, [['a', 'b'], [], null, ['c']]),
      col('address', { t: 'struct', fields: [{ name: 'city', type: T.string }, { name: 'zip', type: T.int32 }] }, [makeStruct([['city', 'Pune'], ['zip', 411001]]), makeStruct([['city', 'Oslo'], ['zip', 150]]), null, makeStruct([['city', null], ['zip', 7]])]),
    ],
  };
};

export const read = (o: Partial<ReturnType<typeof defaultRead>> = {}) => ({ ...defaultRead(), ...o });
export const write = (o: Partial<ReturnType<typeof defaultWrite>> = {}) => ({ ...defaultWrite(), ...o });
export const text = (b: Uint8Array) => new TextDecoder().decode(b);
export const bytes = (s: string) => new TextEncoder().encode(s);
