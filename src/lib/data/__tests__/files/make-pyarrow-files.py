import pyarrow as pa, pyarrow.parquet as pq, pyarrow.feather as feather, pyarrow.ipc as ipc
from decimal import Decimal
import datetime as dt, json, sys
D = sys.argv[1]
t = pa.table({
  'i8': pa.array([1, -128, None], pa.int8()),
  'u64': pa.array([18446744073709551615, 0, None], pa.uint64()),
  'i64': pa.array([-9223372036854775808, 9007199254740993, None], pa.int64()),
  'dec': pa.array([Decimal('1234567890123456789012345678.0123456789'), Decimal('-0.0000000001'), None], pa.decimal128(38, 10)),
  'dec9': pa.array([Decimal('1234567.89'), Decimal('-0.01'), None], pa.decimal128(9, 2)),
  'dec256': pa.array([Decimal('123456789012345678901234567890123456789012345.12345'), None, Decimal('1')], pa.decimal256(50, 5)),
  'd': pa.array([dt.date(1969, 7, 20), dt.date(2099, 12, 31), None], pa.date32()),
  'ts_utc': pa.array([dt.datetime(2024, 3, 10, 12, 34, 56, 123456, tzinfo=dt.timezone.utc), None, dt.datetime(1950, 1, 1, tzinfo=dt.timezone.utc)], pa.timestamp('us', 'UTC')),
  'ts_ns': pa.array([1710074096123456789, None, 0], pa.timestamp('ns', 'Asia/Kolkata')),
  'ts_naive': pa.array([dt.datetime(2024, 3, 10, 8, 0, 0), None, dt.datetime(1999, 12, 31, 23, 59, 59, 500000)], pa.timestamp('ms')),
  'tm': pa.array([45296123456, 0, None], pa.time64('us')),
  's': pa.array(['Ada', 'مرحبا 漢字 😀', None], pa.string()),
  'ls': pa.array(['large', None, ''], pa.large_string()),
  'b': pa.array([b'\x00\x01\xff', b'', None], pa.binary()),
  'lst': pa.array([[1, 2], [], None], pa.list_(pa.int32())),
  'st': pa.array([{'a': 'x', 'b': 1}, None, {'a': None, 'b': 9007199254740993}], pa.struct([('a', pa.string()), ('b', pa.int64())])),
  'dict': pa.array(['red', 'blue', 'red']).dictionary_encode(),
  'flag': pa.array([True, None, False]),
  'f32': pa.array([1.5, None, -0.25], pa.float32()),
}, metadata={'source': 'pyarrow test'})
for codec in ['snappy', 'gzip', 'zstd', 'brotli', 'lz4', 'none']:
  pq.write_table(t, f'{D}/pa_{codec}.parquet', compression=codec, row_group_size=2)
pq.write_table(t.select(['ts_naive', 'i64']), f'{D}/pa_int96.parquet', use_deprecated_int96_timestamps=True)
with ipc.new_file(f'{D}/pa.arrow', t.schema) as w: w.write_table(t)
with ipc.new_stream(f'{D}/pa.arrows', t.schema) as w: w.write_table(t)
feather.write_feather(t, f'{D}/pa.feather')
print('written', t.num_rows)
