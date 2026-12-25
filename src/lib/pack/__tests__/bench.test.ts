import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { overrideEngine } from '../codecs';
import { runBenchmark, recommend, defaultConfigs, levelSweep, timing, transferMs, type BenchRow } from '../bench';
import { compareSerializations, compareValues } from '../serialize';

const require = createRequire(import.meta.url);
before(() => overrideEngine('brotli', async () => require('brotli-wasm')));

const enc = new TextEncoder();

test('timing: median, p90, min and mean of measured runs', () => {
  const t = timing([5, 1, 3, 2, 4]);
  assert.equal(t.runs, 5);
  assert.equal(t.min, 1);
  assert.equal(t.median, 3);
  assert.equal(t.mean, 3);
  assert.ok(t.p90 >= 4);
  assert.equal(timing([]).runs, 0);
});

test('benchmark measures every algorithm and verifies the round trip', async () => {
  const data = enc.encode(JSON.stringify(Array.from({ length: 300 }, (_, i) => ({ id: i, name: `item ${i}`, tags: ['a', 'b'] }))));
  const configs = defaultConfigs(['gzip', 'zlib', 'deflate', 'brotli', 'zstd', 'lz4', 'snappy', 'lzma', 'bzip2', 'lzstring']);
  let calls = 0;
  const rows = await runBenchmark(data, configs, { iterations: 3, warmup: 1, encoding: 'base64' }, () => calls++);
  assert.equal(rows.length, configs.length);
  assert.ok(calls >= configs.length);
  for (const r of rows) {
    assert.equal(r.error, undefined, `${r.name}: ${r.error}`);
    assert.ok(r.roundTrip && r.sha256Match, r.name);
    assert.equal(r.original, data.length);
    assert.ok(r.compressed > 0 && r.compressed < data.length, `${r.name} should shrink JSON`);
    assert.ok(Math.abs(r.ratio - data.length / r.compressed) < 1e-9);
    assert.equal(r.compress.runs, 3);
    assert.ok(r.compress.median >= 0 && r.decompress.median >= 0);
    assert.equal(r.encoded?.bytes, Math.ceil(r.compressed / 3) * 4);
  }
});

test('benchmark reports already-compressed input growing instead of hiding it', async () => {
  const b = new Uint8Array(4096);
  let s = 9;
  for (let i = 0; i < b.length; i++) b[i] = (s = (s * 1103515245 + 12345) >>> 0) >>> 24;
  const [row] = await runBenchmark(b, [{ algo: 'gzip', level: 9 }], { iterations: 1, warmup: 0, encoding: 'none' });
  assert.ok(row.saved < 0);
  assert.ok(row.roundTrip);
});

test('benchmark can be stopped', async () => {
  const ac = new AbortController();
  ac.abort();
  await assert.rejects(runBenchmark(enc.encode('x'.repeat(1000)), [{ algo: 'gzip' }], { iterations: 2, warmup: 0, encoding: 'none' }, undefined, ac.signal), /Stopped/);
});

test('level sweep covers the whole range', () => {
  const s = levelSweep('zstd', 5);
  assert.equal(s[0].level, 1);
  assert.equal(s[s.length - 1].level, 22);
  assert.equal(levelSweep('snappy').length, 1);
});

const row = (name: string, algo: BenchRow['algo'], compressed: number, c: number, d: number): BenchRow => ({
  key: name,
  algo,
  name,
  initMs: 0,
  original: 100_000,
  compressed,
  ratio: 100_000 / compressed,
  saved: (1 - compressed / 100_000) * 100,
  compress: { runs: 1, min: c, median: c, p90: c, mean: c },
  decompress: { runs: 1, min: d, median: d, p90: d, mean: d },
  compressMBps: 100_000 / 1e6 / (c / 1000),
  decompressMBps: 100_000 / 1e6 / (d / 1000),
  roundTrip: true,
  sha256Match: true,
});

test('recommendations are deterministic rules over measured rows', () => {
  const rows = [row('lz4', 'lz4', 50_000, 0.2, 0.05), row('gzip 6', 'gzip', 25_000, 2, 0.5), row('brotli 11', 'brotli', 18_000, 60, 0.6), row('zstd 3', 'zstd', 24_000, 0.8, 0.2), { ...row('broken', 'lzma', 1000, 0.01, 0.01), roundTrip: false }];
  const recs = recommend(rows);
  const pick = (g: string) => recs.find((r) => r.goal.startsWith(g))?.pick?.name;
  assert.equal(pick('Maximum compression'), 'brotli 11', 'never picks a row that failed its round trip');
  assert.equal(pick('Fastest compression'), 'lz4');
  assert.equal(pick('Fastest decompression'), 'lz4');
  assert.equal(pick('HTTP: static'), 'brotli 11');
  assert.equal(pick('HTTP: dynamic'), 'zstd 3');
  assert.ok(recs.every((r) => r.why.length > 20));
  assert.deepEqual(recommend(rows).map((r) => r.pick?.name), recs.map((r) => r.pick?.name));
  assert.deepEqual(recommend([]), []);
});

test('transfer time estimate', () => {
  assert.equal(transferMs(1_250_000, 10), 1000);
  assert.equal(transferMs(0, 10, 40), 40);
});

/* ---------------- serialization ---------------- */

const doc = JSON.stringify({
  id: 9007199254740993n.toString(), // text: stays text
  big: 'x',
  count: 42,
  ratio: 0.1,
  ok: true,
  none: null,
  name: 'Grüße 🌍',
  list: [1, 2, 3],
  nested: { a: 'b' },
}).replace('"big":"x"', '"big":12345678901234567890');

test('serialization: JSON, MessagePack, CBOR and BSON keep values exact (big integers included)', async () => {
  const { results } = await compareSerializations(doc, { formats: ['json', 'json-min', 'msgpack', 'cbor', 'bson'], iterations: 2 });
  for (const r of results) {
    // 12345678901234567890 does not fit BSON's int64 (tested below)
    if (r.format === 'bson') continue;
    assert.equal(r.error, undefined, `${r.format}: ${r.error}`);
    assert.ok(r.exact, `${r.format}: ${JSON.stringify(r.differences)}`);
    assert.ok(r.bytes > 0);
  }
  const min = results.find((r) => r.format === 'json-min')!;
  const json = results.find((r) => r.format === 'json')!;
  assert.ok(min.bytes <= json.bytes);
  assert.ok(results.find((r) => r.format === 'msgpack')!.bytes < json.bytes);
});

test('serialization: BSON refuses an integer it cannot hold and wraps top-level lists', async () => {
  const { results } = await compareSerializations(doc, { formats: ['bson'] });
  assert.match(results[0].error ?? '', /64-bit/);
  const list = await compareSerializations('[1,2,{"a":null}]', { formats: ['bson'] });
  assert.ok(list.results[0].exact, JSON.stringify(list.results[0].differences));
  assert.ok(list.results[0].notes.some((n) => /wrapped/.test(n)));
});

test('serialization: CBOR handles floats, negatives, unicode and empty values', async () => {
  const { results } = await compareSerializations('{"f":1.5,"g":0.1,"n":-1,"m":-9007199254740993,"e":"","a":[],"o":{},"u":"\\u0000é"}', { formats: ['cbor', 'msgpack'] });
  for (const r of results) assert.ok(r.exact, `${r.format}: ${JSON.stringify(r.differences)} ${r.error}`);
});

const proto = `syntax = "proto3";
message Item { string name = 1; int64 qty = 2; repeated string tags = 3; }
message Order { int64 id = 1; string customer = 2; repeated Item items = 3; bool paid = 4; map<string, string> meta = 5; double total = 6; }`;

test('serialization: Protobuf with a schema reports dropped fields and nulls', async () => {
  const input = '{"id":9007199254740993,"customer":"Ana","items":[{"name":"pen","qty":2,"tags":["a"]}],"paid":true,"meta":{"k":"v"},"total":9.5,"extra":1}';
  const { results } = await compareSerializations(input, { formats: ['protobuf'], protoSchema: proto, protoType: 'Order' });
  const r = results[0];
  assert.equal(r.error, undefined, r.error);
  assert.ok(r.notes.some((n) => /extra: not in the \.proto/.test(n)));
  // the dropped field is the only difference; the 64-bit id is exact
  assert.deepEqual(r.differences.map((d) => d.path), ['extra']);
  const nul = await compareSerializations('{"id":1,"customer":null}', { formats: ['protobuf'], protoSchema: proto, protoType: 'Order' });
  assert.ok(nul.results[0].notes.some((n) => /customer: null cannot be written/.test(n)));
  assert.ok(nul.results[0].differences.some((d) => d.path === 'customer'), 'null comes back as the proto3 default and is listed');
  const bad = await compareSerializations('{"id":"x"}', { formats: ['protobuf'], protoSchema: proto, protoType: 'Order' });
  assert.match(bad.results[0].error ?? '', /id: int64 needs an integer/);
  const none = await compareSerializations('{}', { formats: ['protobuf'] });
  assert.match(none.results[0].error ?? '', /\.proto schema/);
});

const avro = JSON.stringify({
  type: 'record',
  name: 'Order',
  fields: [
    { name: 'id', type: 'long' },
    { name: 'customer', type: 'string' },
    { name: 'note', type: ['null', 'string'] },
    { name: 'items', type: { type: 'array', items: { type: 'record', name: 'Item', fields: [{ name: 'name', type: 'string' }, { name: 'qty', type: 'int' }] } } },
    { name: 'status', type: { type: 'enum', name: 'Status', symbols: ['NEW', 'PAID'] } },
    { name: 'meta', type: { type: 'map', values: 'double' } },
  ],
});

test('serialization: Avro with a schema round-trips exactly and explains mismatches', async () => {
  const input = '{"id":9007199254740993,"customer":"Ana","note":null,"items":[{"name":"pen","qty":2}],"status":"PAID","meta":{"w":1.5}}';
  const { results } = await compareSerializations(input, { formats: ['avro'], avroSchema: avro });
  assert.ok(results[0].exact, `${JSON.stringify(results[0].differences)} ${results[0].error}`);
  assert.ok(results[0].bytes < input.length / 2);
  const wrong = await compareSerializations(input.replace('"PAID"', '"LOST"'), { formats: ['avro'], avroSchema: avro });
  assert.match(wrong.results[0].error ?? '', /status: .*not one of the enum/);
  const badSchema = await compareSerializations(input, { formats: ['avro'], avroSchema: '{' });
  assert.match(badSchema.results[0].error ?? '', /not valid JSON/);
});

test('serialization: Arrow for records, with a clear error for other shapes', async () => {
  const { results } = await compareSerializations('[{"a":1,"b":"x"},{"a":2,"b":"y"},{"a":3,"b":null}]', { formats: ['arrow'] });
  assert.equal(results[0].error, undefined, results[0].error);
  assert.ok(results[0].exact, JSON.stringify(results[0].differences));
  const scalar = await compareSerializations('{"a":1}', { formats: ['arrow'] });
  assert.match(scalar.results[0].error ?? '', /list of objects/);
});

test('serialization: invalid JSON is refused, long decimals are disclosed', async () => {
  await assert.rejects(compareSerializations('{a:1}', { formats: ['json'] }), /not valid JSON/);
  const { inputNotes } = await compareSerializations('{"x":0.12345678901234567890123}', { formats: ['msgpack'] });
  assert.ok(inputNotes.some((n) => /more digits than a 64-bit float/.test(n)));
});

test('compareValues lists differences by path', () => {
  const d = compareValues({ a: 1, b: [1, 2], c: 'x' }, { a: 1n, b: [1], c: 2, d: true });
  assert.deepEqual(
    d.map((x) => `${x.path}:${x.kind}`),
    ['b[1]:missing', 'c:type', 'd:added'],
  );
});
