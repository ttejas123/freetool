"""
Reference files for the Phase 4 readers, written by independent libraries:
fastavro 1.12, msgpack 1.1, cbor2, pymongo bson and Python's sqlite3.
Run with: python make-reference-files.py  (needs: pip install fastavro msgpack cbor2 pymongo)
"""
import datetime as dt
import decimal
import io
import os
import sqlite3

import bson
import cbor2
import fastavro
import msgpack

here = os.path.dirname(os.path.abspath(__file__))
utc = dt.timezone.utc
at = dt.datetime(2024, 3, 10, 8, 0, 0, 123456, tzinfo=utc)

# Avro: every common type, deflate codec
schema = {
    'type': 'record', 'name': 'Order', 'namespace': 'shop',
    'fields': [
        {'name': 'id', 'type': 'long'},
        {'name': 'name', 'type': ['null', 'string']},
        {'name': 'price', 'type': {'type': 'bytes', 'logicalType': 'decimal', 'precision': 20, 'scale': 4}},
        {'name': 'day', 'type': {'type': 'int', 'logicalType': 'date'}},
        {'name': 'at', 'type': {'type': 'long', 'logicalType': 'timestamp-micros'}},
        {'name': 'tags', 'type': {'type': 'array', 'items': 'string'}},
        {'name': 'kind', 'type': {'type': 'enum', 'name': 'Kind', 'symbols': ['A', 'B']}},
        {'name': 'ok', 'type': 'boolean'},
        {'name': 'ratio', 'type': 'double'},
        {'name': 'meta', 'type': {'type': 'record', 'name': 'Meta', 'fields': [{'name': 'src', 'type': 'string'}]}},
    ],
}
rows = [
    {'id': 9007199254740993, 'name': 'Ünïcode', 'price': decimal.Decimal('1234567890123456.7890'), 'day': dt.date(1969, 7, 20), 'at': at, 'tags': ['x', 'y'], 'kind': 'B', 'ok': True, 'ratio': -2.5, 'meta': {'src': 'web'}},
    {'id': -1, 'name': None, 'price': decimal.Decimal('-0.0001'), 'day': dt.date(2024, 2, 29), 'at': at, 'tags': [], 'kind': 'A', 'ok': False, 'ratio': 1e-7, 'meta': {'src': 'app'}},
]
with open(os.path.join(here, 'ref-deflate.avro'), 'wb') as f:
    fastavro.writer(f, fastavro.parse_schema(schema), rows, codec='deflate', sync_interval=1)

# MessagePack: list of maps, 64-bit ints, timestamp extension with nanoseconds
with open(os.path.join(here, 'ref.msgpack'), 'wb') as f:
    f.write(msgpack.packb([
        {'id': 18446744073709551615, 'neg': -9223372036854775808, 'at': msgpack.Timestamp(1710057600, 123456789), 'bin': b'\x00\xff', 'f': 1.5, 'n': None},
        {'id': 1, 'neg': -1, 'at': msgpack.Timestamp(-1, 500000000), 'bin': b'', 'f': -0.0, 'n': 'x'},
    ], datetime=False))

# CBOR: datetime tag 0, decimal tag 4, bignum tag 2, date tag 1004
with open(os.path.join(here, 'ref.cbor'), 'wb') as f:
    f.write(cbor2.dumps([
        {'at': at, 'price': decimal.Decimal('12345678901234567890.5'), 'big': 2**70, 'day': dt.date(2024, 1, 2), 'list': [1, 2]},
        {'at': None, 'price': decimal.Decimal('-1.25'), 'big': -2**70, 'day': dt.date(1900, 1, 1), 'list': []},
    ], datetime_as_timestamp=False, date_as_datetime=False))

# BSON: concatenated documents (like mongodump)
with open(os.path.join(here, 'ref.bson'), 'wb') as f:
    for d in [
        {'_id': bson.ObjectId('65ee1b2a9d1e8a3f4c5b6a79'), 'n': bson.Int64(9007199254740993), 'price': bson.Decimal128('1234.5678901234567890'), 'at': dt.datetime(2024, 3, 10, 8, 0, 0, 123000, tzinfo=utc), 'tags': ['a']},
        {'_id': bson.ObjectId('65ee1b2a9d1e8a3f4c5b6a7a'), 'n': bson.Int64(-5), 'price': bson.Decimal128('-0.01'), 'at': None, 'tags': []},
    ]:
        f.write(bson.encode(d))

# SQLite: two tables, a 64-bit integer, a blob, declared dates and booleans
p = os.path.join(here, 'ref.sqlite')
if os.path.exists(p):
    os.remove(p)
db = sqlite3.connect(p)
db.execute('CREATE TABLE people (id INTEGER PRIMARY KEY, big INTEGER, name TEXT, born DATE, seen TIMESTAMP, active BOOLEAN, score REAL, photo BLOB)')
db.executemany('INSERT INTO people VALUES (?,?,?,?,?,?,?,?)', [
    (1, 9223372036854775807, "O'Brien", '1990-05-17', '2024-03-10 08:00:00', 1, 9.5, b'\x89PNG'),
    (2, -9007199254740993, None, None, None, 0, None, None),
])
db.execute('CREATE TABLE empty_one (a TEXT)')
db.commit()
db.execute('VACUUM')
db.close()
print('ok')
