/*
 * Phase 4 formats: files from other libraries (make-reference-files.py), dumps, documents,
 * map data, archives and their limits.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { gzipSync, zipSync } from 'fflate';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import protobuf from 'protobufjs';
import { unpack } from '../archive';
import type { Dataset } from '../dataset';
import { detect, readData, writeData } from '../io';
import { DataError, LimitError, limits } from '../limits';
import { decodeCbor } from '../readers/binfmt';
import { guessWidths, layoutTable } from '../readers/tables';
import { typeLabel } from '../types';
import { show } from '../value';
import { bytes, read, rich, text, write } from './fixtures';

const FILES = join(process.cwd(), 'src/lib/data/__tests__/files');
const file = (n: string) => new Uint8Array(readFileSync(join(FILES, n)));
const col = (ds: Dataset, name: string) => {
  const c = ds.columns.find((x) => x.name === name);
  assert.ok(c, `column ${name} in ${ds.columns.map((x) => x.name).join(', ')}`);
  return { type: typeLabel(c.type), values: c.values.map((v) => (v === null ? null : show(v))) };
};
const rejects = async (p: Promise<unknown>, re: RegExp, kind: typeof DataError = DataError) => {
  await assert.rejects(p, (e: Error) => {
    assert.ok(e instanceof kind, `a ${kind.name}, got ${e}`);
    assert.match(e.message, re);
    return true;
  });
};
const small = { ...limits(4), unzippedBytes: 1024 * 1024 };

test('Avro from fastavro: every type exact', async () => {
  const r = await readData(file('ref-deflate.avro'), 'ref.avro', read());
  const ds = r.dataset;
  assert.equal(r.format, 'avro');
  assert.equal(ds.rows, 2);
  assert.deepEqual(col(ds, 'id').values, ['9007199254740993', '-1']);
  assert.deepEqual(col(ds, 'name').values, ['Ünïcode', null]);
  assert.deepEqual(col(ds, 'price').values, ['1234567890123456.7890', '-0.0001']);
  assert.deepEqual(col(ds, 'day').values, ['1969-07-20', '2024-02-29']);
  assert.match(col(ds, 'at').values[0]!, /^2024-03-10T08:00:00\.123456Z$/);
  assert.equal(col(ds, 'kind').values[0], 'B');
  assert.deepEqual(col(ds, 'ok').values, ['true', 'false']);
  assert.equal(col(ds, 'ratio').values[1], '1e-7');
  assert.equal(col(ds, 'tags').type.startsWith('list'), true);
  assert.ok(ds.meta.details.some((d) => d.label === 'Codec' && d.value === 'deflate'));
});

test('Avro written here: schema and blocks read back (fastavro also reads it; see README)', async () => {
  const w = await writeData(rich(), 'avro', write());
  assert.equal(text(w.bytes.subarray(0, 3)), 'Obj');
  const back = await readData(w.bytes, 'x.avro', read());
  assert.equal(back.dataset.rows, 4);
  // names Avro does not allow are changed and reported
  const odd: Dataset = { rows: 1, meta: { format: 't', details: [], warnings: [] }, columns: [{ name: '1st col', type: { t: 'string' }, values: ['a'] }] };
  const w2 = await writeData(odd, 'avro', write());
  assert.ok(w2.losses.some((l) => /Renamed to _1st_col/.test(l.message)));
  // damaged sync marker
  const bad = w.bytes.slice();
  bad[bad.length - 1] ^= 0xff;
  await rejects(readData(bad, 'x.avro', read()), /sync marker/);
});

test('MessagePack from msgpack-python: 64-bit integers and nanosecond times', async () => {
  const ds = (await readData(file('ref.msgpack'), 'ref.msgpack', read())).dataset;
  assert.deepEqual(col(ds, 'id').values, ['18446744073709551615', '1']);
  assert.deepEqual(col(ds, 'neg').values, ['-9223372036854775808', '-1']);
  assert.deepEqual(col(ds, 'at').values, ['2024-03-10T08:00:00.123456789Z', '1969-12-31T23:59:59.5Z']);
  assert.equal(col(ds, 'bin').type, 'binary');
});

test('CBOR from cbor2: tagged times, decimals, big numbers, dates', async () => {
  const ds = (await readData(file('ref.cbor'), 'ref.cbor', read())).dataset;
  assert.equal(col(ds, 'at').values[0], '2024-03-10T08:00:00.123456Z');
  assert.deepEqual(col(ds, 'price').values, ['12345678901234567890.5', '-1.25']);
  assert.deepEqual(col(ds, 'big').values, [String(2n ** 70n), String(-(2n ** 70n))]);
  assert.deepEqual(col(ds, 'day').values, ['2024-01-02', '1900-01-01']);
  // hostile input: deep nesting and lengths beyond the file are refused
  assert.throws(() => decodeCbor(new Uint8Array(200).fill(0x81), 64), /deep/);
  assert.throws(() => decodeCbor(Uint8Array.of(0x5b, 0, 0, 0, 0xff, 0, 0, 0, 0), 64), DataError);
});

test('BSON from pymongo: documents one after another', async () => {
  const ds = (await readData(file('ref.bson'), 'dump.bson', read())).dataset;
  assert.equal(ds.rows, 2);
  assert.deepEqual(col(ds, '_id').values, ['65ee1b2a9d1e8a3f4c5b6a79', '65ee1b2a9d1e8a3f4c5b6a7a']);
  assert.deepEqual(col(ds, 'n').values, ['9007199254740993', '-5']);
  assert.deepEqual(col(ds, 'price').values, ['1234.5678901234567890', '-0.01']);
  assert.equal(col(ds, 'at').values[0], '2024-03-10T08:00:00.123Z');
  await rejects(readData(file('ref.bson').slice(0, 50), 'cut.bson', read()), /BSON|ends|damaged/i);
});

test('SQLite from Python sqlite3: tables as sheets, exact integers, declared types', async () => {
  const r = await readData(file('ref.sqlite'), 'ref.sqlite', read());
  assert.equal(r.format, 'sqlite');
  assert.deepEqual(r.sheets, ['empty_one', 'people']);
  const p = await readData(file('ref.sqlite'), 'ref.sqlite', read({ sheet: 'people' }));
  const ds = p.dataset;
  assert.deepEqual(col(ds, 'big').values, ['9223372036854775807', '-9007199254740993']);
  assert.deepEqual(col(ds, 'born'), { type: 'date', values: ['1990-05-17', null] });
  assert.deepEqual(col(ds, 'active').values, ['true', 'false']);
  assert.equal(col(ds, 'photo').type, 'binary');
  assert.equal(col(ds, 'name').values[0], "O'Brien");
  // written here, then read back
  const w = await writeData(ds, 'sqlite', write({ table: 'copy', primaryKey: 'id' }));
  const back = await readData(w.bytes, 'copy.sqlite', read());
  assert.deepEqual(col(back.dataset, 'big').values, col(ds, 'big').values);
  // SQLite would turn numeric text in a DECIMAL or INTEGER column into a float: kept as TEXT
  const rw = await readData((await writeData(rich(), 'sqlite', write())).bytes, 'r.sqlite', read());
  assert.deepEqual(col(rw.dataset, 'price').values, col(rich(), 'price').values);
  assert.deepEqual(col(rw.dataset, 'ubig').values, col(rich(), 'ubig').values);
});

test('TOML: arrays of tables, dates, big integers; unsafe keys refused', async () => {
  const src = `title = "x"\n\n[[rows]]\nid = 9007199254740993\nday = 2024-02-29\nat = 2024-03-10T08:00:00.5Z\nname = "a"\n\n[[rows]]\nid = 2\nday = 1979-05-27\nat = 1979-05-27T07:32:00-08:00\n`;
  const ds = (await readData(bytes(src), 'c.toml', read())).dataset;
  assert.equal(ds.rows, 2);
  assert.deepEqual(col(ds, 'id').values, ['9007199254740993', '2']);
  assert.deepEqual(col(ds, 'day').values, ['2024-02-29', '1979-05-27']);
  await rejects(readData(bytes('[[rows]]\n__proto__ = 1\n'), 'bad.toml', read()), /./);
  const w = await writeData(ds, 'toml', write());
  assert.match(text(w.bytes), /\[\[data\]\]/);
});

test('Protobuf: decoded from the schema, without generated code', async () => {
  const schema = `syntax = "proto3";
    package shop;
    message Item { int64 id = 1; string name = 2; repeated int32 nums = 3; Kind kind = 4; double price = 5; sint64 delta = 6; map<string, int32> attrs = 7; optional string note = 8;
      enum Kind { A = 0; B = 1; } }
    message Batch { repeated Item items = 1; }`;
  const root = protobuf.parse(schema, { keepCase: true }).root;
  const Batch = root.lookupType('shop.Batch');
  const msg = Batch.encode(Batch.fromObject({ items: [{ id: '9007199254740993', name: 'pen', nums: [1, 2, 3], kind: 'B', price: 1.5, delta: '-5', attrs: { a: 1 } }, { id: 0, name: '', nums: [] }] })).finish();
  const ds = (await readData(msg, 'b.pb', read({ protoSchema: schema, protoType: 'shop.Batch' }))).dataset;
  assert.equal(ds.rows, 2);
  assert.deepEqual(col(ds, 'id').values, ['9007199254740993', '0']);
  assert.deepEqual(col(ds, 'kind').values, ['B', 'A']);
  assert.deepEqual(col(ds, 'delta').values, ['-5', '0']);
  // proto3 fields with no presence get their default; "optional" ones stay empty
  assert.deepEqual(col(ds, 'name').values, ['pen', '']);
  assert.deepEqual(col(ds, 'note').values, [null, null]);
  // length-delimited messages
  const Item = root.lookupType('shop.Item');
  const one = (o: object) => Item.encodeDelimited(Item.fromObject(o)).finish();
  const stream = new Uint8Array([...one({ id: 1, name: 'a' }), ...one({ id: 2, name: 'b' })]);
  const d2 = (await readData(stream, 's.pb', read({ protoSchema: schema, protoType: 'shop.Item', protoFraming: 'delimited' }))).dataset;
  assert.deepEqual(col(d2, 'name').values, ['a', 'b']);
  await rejects(readData(msg, 'b.pb', read({ protoSchema: '' })), /schema/);
  await rejects(readData(msg, 'b.pb', read({ protoSchema: 'message {' })), /mistake/);
});

test('Fixed width: widths found from blank columns or given', async () => {
  const src = 'id  name       amount\n1   Ann Lee     12.50\n22  Bob         -3.00\n';
  assert.deepEqual(guessWidths(src.split('\n')), [4, 11, 6]);
  const ds = (await readData(bytes(src), 'r.fwf', read())).dataset;
  assert.deepEqual(col(ds, 'name').values, ['Ann Lee', 'Bob']);
  assert.deepEqual(col(ds, 'amount'), { type: 'float64', values: ['12.5', '-3'] });
  const given = (await readData(bytes('AB123\nCD456\n'), 'r.fwf', read({ header: false, widths: '2,3' }))).dataset;
  assert.deepEqual(col(given, 'column_2').values, ['123', '456']);
  const w = await writeData(ds, 'fixed', write());
  assert.equal(text(w.bytes).split('\n')[1], ' 1 Ann Lee   12.5');
  // a big table must not overflow the stack while measuring widths (it once used Math.max(...cells))
  const many = (await readData(bytes('n\n' + Array.from({ length: 300_000 }, (_, i) => i).join('\n')), 'm.csv', read())).dataset;
  const lines = text((await writeData(many, 'fixed', write())).bytes).split('\n');
  assert.equal(lines[300_000], '299999');
  assert.equal(lines[1], '     0');
});

test('SQL dumps: MySQL INSERTs and pg_dump COPY, read as text, never run', async () => {
  const mysql = "-- MySQL dump\n/*!40101 SET NAMES utf8mb4 */;\nCREATE TABLE `t` (\n  `id` int NOT NULL,\n  `name` varchar(20),\n  `ok` tinyint(1),\n  `amt` decimal(10,2),\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB;\nLOCK TABLES `t` WRITE;\nINSERT INTO `t` VALUES (1,'it\\'s; \\\\ fine',1,12.50),(2,NULL,0,-0.01);\nINSERT INTO `other` VALUES (5);\nUNLOCK TABLES;\n";
  const r = await readData(bytes(mysql), 'd.sql', read());
  assert.equal(r.format, 'sql');
  assert.deepEqual(r.sheets, ['t', 'other']);
  assert.deepEqual(col(r.dataset, 'name').values, ["it's; \\ fine", null]);
  assert.deepEqual(col(r.dataset, 'ok').values, ['true', 'false']);
  assert.deepEqual(col(r.dataset, 'amt').values, ['12.50', '-0.01']);
  const pg = "--\n-- PostgreSQL database dump\n--\nSET standard_conforming_strings = on;\nCREATE TABLE public.items (\n    id integer NOT NULL,\n    code text,\n    at timestamp with time zone,\n    raw bytea\n);\nCOPY public.items (id, code, at, raw) FROM stdin;\n1\t007\t2024-03-10 08:00:00+00\t\\\\x00ff\n2\t\\N\t\\N\t\\N\n\\.\n";
  const p = await readData(bytes(pg), 'pg.sql', read());
  assert.deepEqual(col(p.dataset, 'code').values, ['007', null]);
  assert.equal(col(p.dataset, 'raw').type, 'binary');
  assert.equal(col(p.dataset, 'at').type.startsWith('timestamp'), true);
  // our own PostgreSQL and MySQL output reads back
  for (const dialect of ['postgres', 'mysql', 'sqlite'] as const) {
    const w = await writeData(rich(), 'sql', write({ dialect }));
    const back = await readData(w.bytes, 'x.sql', read());
    assert.equal(back.dataset.rows, 4, dialect);
    assert.deepEqual(col(back.dataset, 'big').values, col(rich(), 'big').values, dialect);
  }
  await rejects(readData(bytes('SELECT 1;'), 'x.sql', read({ format: 'sql' })), /No tables/);
});

test('Word tables: merged cells split, entities never expanded', async () => {
  const cell = (t: string, extra = '') => `<w:tc><w:tcPr>${extra}</w:tcPr><w:p><w:r><w:t>${t}</w:t></w:r></w:p></w:tc>`;
  const xml = `<?xml version="1.0"?><w:document xmlns:w="x"><w:body><w:p><w:r><w:t>Intro</w:t></w:r></w:p><w:tbl>
    <w:tr>${cell('Name')}${cell('Qty')}${cell('Note')}</w:tr>
    <w:tr>${cell('Pen &amp; ink')}${cell('2')}${cell('a', '<w:vMerge w:val="restart"/>')}</w:tr>
    <w:tr>${cell('Wide', '<w:gridSpan w:val="2"/>')}${cell('', '<w:vMerge/>')}</w:tr>
  </w:tbl></w:body></w:document>`;
  const docx = zipSync({ '[Content_Types].xml': bytes('<Types/>'), 'word/document.xml': bytes(xml) });
  assert.equal(detect(docx, 'x.docx').format, 'docx');
  const ds = (await readData(docx, 'x.docx', read())).dataset;
  assert.deepEqual(col(ds, 'Name').values, ['Pen & ink', 'Wide']);
  assert.deepEqual(col(ds, 'Qty').values, ['2', null]);
  assert.ok(ds.meta.warnings.some((w) => /merged/.test(w)) && ds.meta.warnings.some((w) => /best guess/.test(w)));
  const evil = zipSync({ 'word/document.xml': bytes('<!DOCTYPE x [<!ENTITY a "aaaa">]><w:document/>') });
  await rejects(readData(evil, 'e.docx', read()), /entities/);
});

test('PDF tables: rows and columns from text positions; scans point to OCR', async () => {
  // layout on its own
  const items = [
    { str: 'Item', x: 50, y: 700, w: 30, h: 10 },
    { str: 'Price', x: 200, y: 700, w: 30, h: 10 },
    { str: 'Blue', x: 50, y: 680, w: 25, h: 10 },
    { str: 'pen', x: 78, y: 680, w: 20, h: 10 },
    { str: '1.20', x: 200, y: 680, w: 25, h: 10 },
    { str: 'Paper', x: 50, y: 660, w: 30, h: 10 },
    { str: '3.00', x: 200, y: 660, w: 25, h: 10 },
  ];
  assert.deepEqual(layoutTable(items).rows, [['Item', 'Price'], ['Blue pen', '1.20'], ['Paper', '3.00']]);
  // a real PDF made with pdf-lib
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let pg = 0; pg < 2; pg++) {
    const page = doc.addPage([600, 800]);
    page.drawText('Quarterly report', { x: 50, y: 760, size: 14, font });
    const rows = [['Region', 'Sales', 'Growth'], ...[1, 2, 3].map((i) => [`North ${pg * 3 + i}`, String(1000 * i), `${i}.5%`])];
    rows.forEach((r, i) => r.forEach((c, j) => page.drawText(c, { x: 50 + j * 150, y: 700 - i * 20, size: 10, font })));
  }
  doc.addPage([600, 800]); // an empty page counts as a scan
  const pdf = await doc.save();
  const r = await readData(pdf, 'r.pdf', read());
  assert.equal(r.format, 'pdf');
  assert.equal(r.dataset.rows, 6, 'header repeated on page 2 is dropped');
  assert.deepEqual(col(r.dataset, 'Region').values.slice(0, 2), ['North 1', 'North 2']);
  assert.deepEqual(col(r.dataset, 'Sales').values.slice(0, 3), ['1000', '2000', '3000']);
  assert.ok(r.dataset.meta.warnings.some((w) => /scan/.test(w)));
  assert.ok(r.dataset.meta.warnings.some((w) => /best guess/.test(w)));
  assert.deepEqual(r.sheets, ['All pages', 'Page 1', 'Page 2']);
  const blank = await PDFDocument.create();
  blank.addPage();
  await rejects(readData(await blank.save(), 'scan.pdf', read()), /OCR/);
});

test('GeoJSON, GPX and KML', async () => {
  const gj = JSON.stringify({
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', id: 'a', geometry: { type: 'Point', coordinates: [77.2, 28.6, 216] }, properties: { name: 'Delhi', pop: 1 } },
      { type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] }, properties: { name: 'Line' } },
      { type: 'Feature', geometry: { type: 'Point', coordinates: ['x'] }, properties: { name: 'Bad' } },
    ],
  });
  const ds = (await readData(bytes(gj), 'places.json', read())).dataset;
  assert.equal(ds.meta.format, 'geojson');
  assert.deepEqual(col(ds, 'longitude').values, ['77.2', null, null]);
  assert.deepEqual(col(ds, 'geometry_type').values, ['Point', 'LineString', null]);
  assert.ok(ds.meta.warnings.some((w) => /invalid geometry/.test(w)));
  const back = JSON.parse(text((await writeData(ds, 'geojson', write())).bytes));
  assert.deepEqual(back.features[1].geometry, { type: 'LineString', coordinates: [[0, 0], [1, 1]] });
  assert.equal(back.features[0].id, 'a');
  // lat/lon columns become points
  const pts = JSON.parse(text((await writeData((await readData(bytes('name,lat,lng\nA,28.6,77.2\nB,,\n'), 'p.csv', read())).dataset, 'geojson', write())).bytes));
  assert.deepEqual(pts.features[0].geometry, { type: 'Point', coordinates: [77.2, 28.6] });
  assert.equal(pts.features[1].geometry, null);

  const gpx = `<?xml version="1.0"?><gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1"><wpt lat="1.5" lon="2.5"><name>Camp</name></wpt><trk><name>Run</name><trkseg><trkpt lat="10" lon="20"><ele>5.5</ele><time>2024-03-10T08:00:00Z</time></trkpt><trkpt lat="10.1" lon="20.1"/></trkseg></trk></gpx>`;
  const g = (await readData(bytes(gpx), 'run.gpx', read())).dataset;
  assert.equal(g.rows, 3);
  assert.deepEqual(col(g, 'kind').values, ['waypoint', 'track point', 'track point']);
  assert.equal(col(g, 'time').values[1], '2024-03-10T08:00:00Z');

  const kml = `<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><Folder><name>Trip</name><Placemark><name>Fort</name><ExtendedData><Data name="rating"><value>4.5</value></Data></ExtendedData><Point><coordinates>77.24,28.65,0</coordinates></Point></Placemark></Folder></Document></kml>`;
  const k = (await readData(bytes(kml), 'p.kml', read())).dataset;
  assert.deepEqual(col(k, 'folder').values, ['Trip']);
  assert.deepEqual(col(k, 'rating').values, ['4.5']);
  assert.deepEqual(col(k, 'latitude').values, ['28.65']);
  await rejects(readData(bytes('<!DOCTYPE k [<!ENTITY x "y">]><kml/>'), 'e.kml', read()), /entities/);
});

test('Archives: one file read directly, many listed, bombs and paths refused', async () => {
  const csv = bytes('a,b\n1,2\n');
  const gz = gzipSync(csv);
  const one = await readData(gz, 'data.csv.gz', read());
  assert.equal(one.format, 'csv');
  assert.deepEqual(col(one.dataset, 'a').values, ['1']);
  const zip = zipSync({ 'x/one.csv': csv, '../../evil.json': bytes('[{"a":1}]'), '__MACOSX/._one.csv': csv, 'readme.exe': csv, '.hidden.csv': csv });
  const u = unpack(zip, 'set.zip', limits(4));
  assert.deepEqual(u.files.map((f) => f.name).sort(), ['evil.json', 'one.csv']);
  assert.ok(u.skipped.some((s) => /readme\.exe/.test(s)));
  await rejects(readData(zip, 'set.zip', read()), /holds 2 data files/);
  // decompression bombs: counted while unpacking, not from the sizes the archive claims
  const zeros = new Uint8Array(20 * 1024 * 1024);
  await rejects(readData(gzipSync(zeros), 'bomb.csv.gz', read(), small), /decompression bomb/, LimitError);
  assert.throws(() => unpack(zipSync({ 'z.csv': zeros }), 'bomb.zip', small), LimitError);
  const many = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`f${i}.csv`, csv]));
  assert.throws(() => unpack(zipSync(many), 'many.zip', { ...small, entries: 10 }), /more than 10 files/);
  // .tar.gz
  const tarHeader = (name: string, size: number) => {
    const h = new Uint8Array(512);
    h.set(bytes(name), 0);
    h.set(bytes(size.toString(8).padStart(11, '0')), 124);
    h[156] = 48;
    h.set(bytes('ustar'), 257);
    return h;
  };
  const body = new Uint8Array(512);
  body.set(csv);
  const tar = new Uint8Array([...tarHeader('dir/t.csv', csv.length), ...body, ...new Uint8Array(1024)]);
  const t = unpack(gzipSync(tar), 'b.tgz', limits(4));
  assert.deepEqual(t.files.map((f) => f.name), ['t.csv']);
});
