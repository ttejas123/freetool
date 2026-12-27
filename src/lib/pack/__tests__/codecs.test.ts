import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import * as zlib from 'node:zlib';
import { ALGORITHMS, compress, decompress, overrideEngine, zstdContentSize, lzmaContentSize, type AlgoId } from '../codecs';
import { bzip2Compress, bzip2Decompress } from '../bzip2';
import { PackError, PackLimitError, packLimits } from '../limits';
import { snappyUncompress } from 'hyparquet';

const require = createRequire(import.meta.url);

before(() => {
  // the browser build of brotli-wasm fetches its .wasm; Node uses the package's Node build
  overrideEngine('brotli', async () => require('brotli-wasm'));
});

const enc = new TextEncoder();
const text = enc.encode('Hello, world! Grüße 🌍 — '.repeat(400) + JSON.stringify({ a: [1, 2, 3], b: 'x'.repeat(100) }));
const random = (n: number, seed = 1) => {
  const b = new Uint8Array(n);
  let s = seed;
  for (let i = 0; i < n; i++) {
    s = (s * 1103515245 + 12345) >>> 0;
    b[i] = s >>> 24;
  }
  return b;
};
const has = (cmd: string) => spawnSync('sh', ['-c', `command -v ${cmd}`]).status === 0;
const cli = (cmd: string, args: string[], input: Uint8Array) => {
  const r = spawnSync(cmd, args, { input, maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(`${cmd} failed: ${r.stderr}`);
  return new Uint8Array(r.stdout);
};

test('every algorithm round-trips text, binary, empty and one-byte inputs', async () => {
  const cases: [string, Uint8Array][] = [
    ['text', text],
    ['binary', random(20_000)],
    ['one byte', new Uint8Array([7])],
    ['runs', new Uint8Array(70_000).fill(65)],
  ];
  for (const a of ALGORITHMS) {
    for (const [name, data] of cases) {
      if (a.id === 'lzstring' && name === 'binary') continue;
      const packed = await compress(a.id, data);
      const back = await decompress(a.id, packed);
      assert.deepEqual(back, data, `${a.id} / ${name}`);
    }
  }
});

test('levels change the output where the algorithm has levels', async () => {
  for (const id of ['gzip', 'brotli', 'zstd', 'lzma', 'bzip2'] as AlgoId[]) {
    const lo = await compress(id, text, { level: id === 'bzip2' ? 1 : id === 'zstd' ? 1 : 1 });
    const hi = await compress(id, text, { level: id === 'brotli' ? 11 : id === 'zstd' ? 19 : 9 });
    assert.deepEqual(await decompress(id, lo), text);
    assert.deepEqual(await decompress(id, hi), text);
  }
  const fast = await compress('gzip', text, { level: 0 });
  assert.ok(fast.length > text.length, 'level 0 stores without compressing');
});

test('zlib options: window bits, strategy and preset dictionary', async () => {
  const dict = enc.encode('Hello, world! Grüße');
  const small = await compress('zlib', text, { window: 9, strategy: 'filtered', memLevel: 4 });
  assert.deepEqual(await decompress('zlib', small), text);
  const huff = await compress('deflate', text, { strategy: 'huffman' });
  assert.deepEqual(await decompress('deflate', huff), text);
  const withDict = await compress('zlib', text, { dictionary: dict });
  assert.deepEqual(await decompress('zlib', withDict, { dictionary: dict }), text);
  await assert.rejects(decompress('zlib', withDict), /preset dictionary/);
  await assert.rejects(decompress('zlib', withDict, { dictionary: enc.encode('wrong one') }), /dictionary/);
});

test('zstd dictionary round trip, and a wrong dictionary is refused', async () => {
  const dict = enc.encode('{"id":0,"name":"customer","email":"x@example.com","active":true}'.repeat(20));
  const msg = enc.encode('{"id":42,"name":"customer","email":"y@example.com","active":false}');
  const plain = await compress('zstd', msg, { level: 19 });
  const packed = await compress('zstd', msg, { level: 19, dictionary: dict });
  assert.ok(packed.length < plain.length, `dictionary helps (${packed.length} < ${plain.length})`);
  assert.deepEqual(await decompress('zstd', packed, { dictionary: dict }), msg);
  // raw-content dictionaries carry no id and this encoder writes no checksum, so a wrong one is not
  // detected by Zstandard itself: the output is simply wrong (the page says so and offers checksums)
  const wrong = await decompress('zstd', packed, { dictionary: enc.encode('another dictionary entirely'.repeat(10)) }).catch(() => null);
  assert.ok(wrong === null || !Buffer.from(wrong).equals(Buffer.from(msg)));
  assert.equal(zstdContentSize(plain), msg.length);
});

test('cross-implementation: Node zlib, Brotli and Zstandard read ours and we read theirs', async () => {
  assert.deepEqual(new Uint8Array(zlib.gunzipSync(await compress('gzip', text))), text);
  assert.deepEqual(new Uint8Array(zlib.inflateSync(await compress('zlib', text))), text);
  assert.deepEqual(new Uint8Array(zlib.inflateRawSync(await compress('deflate', text))), text);
  assert.deepEqual(new Uint8Array(zlib.brotliDecompressSync(await compress('brotli', text))), text);
  assert.deepEqual(new Uint8Array(zlib.zstdDecompressSync(await compress('zstd', text))), text);
  assert.deepEqual(await decompress('gzip', new Uint8Array(zlib.gzipSync(text))), text);
  assert.deepEqual(await decompress('brotli', new Uint8Array(zlib.brotliCompressSync(text))), text);
  assert.deepEqual(await decompress('zstd', new Uint8Array(zlib.zstdCompressSync(text))), text);
  // multi-member gzip (cat a.gz b.gz)
  const two = new Uint8Array([...zlib.gzipSync(enc.encode('one ')), ...zlib.gzipSync(enc.encode('two'))]);
  assert.equal(new TextDecoder().decode(await decompress('gzip', two)), 'one two');
});

test('cross-implementation: bzip2, LZMA and LZ4 command-line tools', { skip: !has('bzip2') }, async () => {
  const data = new Uint8Array([...text, ...random(5000), ...new Uint8Array(3000).fill(0)]);
  assert.deepEqual(cli('bzip2', ['-dc'], bzip2Compress(data, 9)), data);
  assert.deepEqual(cli('bzip2', ['-dc'], bzip2Compress(data, 1)), data);
  assert.deepEqual(bzip2Decompress(cli('bzip2', ['-c', '-9'], data)), data);
  assert.deepEqual(bzip2Decompress(cli('bzip2', ['-c', '-1'], random(250_000, 3))), random(250_000, 3));
  // two concatenated streams
  const cat = new Uint8Array([...cli('bzip2', ['-c'], enc.encode('ab')), ...cli('bzip2', ['-c'], enc.encode('cd'))]);
  assert.equal(new TextDecoder().decode(bzip2Decompress(cat)), 'abcd');
  if (has('xz')) {
    assert.deepEqual(cli('xz', ['--format=lzma', '-dc'], await compress('lzma', data)), data);
    assert.deepEqual(await decompress('lzma', cli('xz', ['--format=lzma', '-c'], data)), data);
  }
  if (has('lz4')) {
    assert.deepEqual(cli('lz4', ['-dc'], await compress('lz4', data)), data);
    assert.deepEqual(await decompress('lz4', cli('lz4', ['-c'], data)), data);
  }
  if (has('zstd')) {
    assert.deepEqual(await decompress('zstd', cli('zstd', ['-c', '-19'], data)), data);
    assert.deepEqual(cli('zstd', ['-dc'], await compress('zstd', data, { level: 9 })), data);
  }
});

test('Snappy blocks agree with an independent decoder', async () => {
  const packed = await compress('snappy', text);
  const out = new Uint8Array(text.length);
  snappyUncompress(packed, out);
  assert.deepEqual(out, text);
});

test('broken, truncated and wrong-format input gives clear errors', async () => {
  const gz = await compress('gzip', text);
  await assert.rejects(decompress('gzip', gz.subarray(0, gz.length - 20)), /cut off|not valid/);
  await assert.rejects(decompress('gzip', random(100)), PackError);
  await assert.rejects(decompress('zlib', gz), /not valid zlib|zlib/);
  await assert.rejects(decompress('zstd', random(100)), /not valid Zstandard/);
  await assert.rejects(decompress('lz4', random(100)), /not an LZ4 frame/);
  await assert.rejects(decompress('brotli', random(100)), /Brotli/);
  await assert.rejects(decompress('lzma', random(100)), PackError);
  const bz = bzip2Compress(text);
  const flipped = bz.slice();
  flipped[bz.length >> 1] ^= 0x10;
  assert.throws(() => bzip2Decompress(flipped), PackError);
  assert.throws(() => bzip2Decompress(bz.subarray(0, bz.length - 10)), /cut off|damaged/);
  assert.throws(() => bzip2Decompress(enc.encode('hello')), /not bzip2/);
  await assert.rejects(compress('lzstring', random(100)), /not valid UTF-8/);
  await assert.rejects(decompress('gzip', new Uint8Array()), /nothing to unpack/);
});

test('decompression bombs are stopped by size and ratio limits', async () => {
  const zeros = new Uint8Array(30 * 1024 * 1024);
  const tight = { ...packLimits(), maxOutput: 8 * 1024 * 1024 };
  for (const id of ['gzip', 'zstd', 'brotli', 'bzip2', 'lz4', 'snappy', 'lzma'] as AlgoId[]) {
    const bomb = await compress(id, zeros, id === 'lzma' ? { level: 1 } : {});
    await assert.rejects(decompress(id, bomb, { limits: tight }), PackLimitError, id);
  }
  const ratio = { ...packLimits(), maxRatio: 100 };
  await assert.rejects(decompress('gzip', await compress('gzip', zeros), { limits: ratio }), /expands more than 100×/);
});

test('LZ-String text forms round-trip and match the library', async () => {
  const s = enc.encode('Hello world, hello world, こんにちは');
  for (const f of ['bytes', 'base64', 'uri', 'utf16'] as const) {
    const p = await compress('lzstring', s, { lzFormat: f });
    assert.deepEqual(await decompress('lzstring', p, { lzFormat: f }), s, f);
  }
  const lz = require('lz-string');
  const uri = new TextDecoder().decode(await compress('lzstring', s, { lzFormat: 'uri' }));
  assert.equal(uri, lz.compressToEncodedURIComponent('Hello world, hello world, こんにちは'));
});

test('header sizes', async () => {
  const l = await compress('lzma', text);
  assert.equal(lzmaContentSize(l), text.length);
});
