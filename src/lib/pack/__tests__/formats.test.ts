import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as zlib from 'node:zlib';
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zipSync, strToU8 } from 'fflate';
import { compress, overrideEngine } from '../codecs';
import { detectFormat, detectSignature } from '../detect';
import { ENCODINGS, bytesToText, decodeToBytes, encodeBytes, guessEncoding, textToBytes, type ByteEncoding } from '../encodings';
import { HASHES, crc32, hashAll, matchDigest, md5, normalizeDigest, sameBytes } from '../hash';
import { byteStats, findBytes, headerFields, parseNeedle } from '../inspect';
import { createArchive, openArchive, unsafePath } from '../archive';
import { readTar, writeTar } from '../tar';
import { PackError, PackLimitError, packLimits } from '../limits';

const require = createRequire(import.meta.url);
before(() => overrideEngine('brotli', async () => require('brotli-wasm')));

const enc = new TextEncoder();
const data = enc.encode('The quick brown fox jumps over the lazy dog. '.repeat(50));
const has = (cmd: string) => spawnSync('sh', ['-c', `command -v ${cmd}`]).status === 0;

test('signatures: framed formats are high confidence, raw ones only by trial', async () => {
  for (const [algo, label] of [['gzip', 'gzip'], ['zstd', 'Zstandard'], ['lz4', 'LZ4 frame'], ['bzip2', 'bzip2'], ['lzma', 'LZMA (.lzma)']] as const) {
    const d = await detectFormat(await compress(algo, data));
    assert.equal(d[0].algo, algo, label);
    assert.equal(d[0].confidence, 'high', `${label}: ${d[0].evidence.join('; ')}`);
  }
  const z = await detectFormat(await compress('zlib', data));
  assert.equal(z[0].algo, 'zlib');
  assert.equal(z[0].confidence, 'high', 'zlib header plus a successful decode');
  const br = await detectFormat(await compress('brotli', data));
  assert.ok(br.every((d) => d.confidence === 'low'), 'Brotli has no header: never more than low');
  assert.ok(br.some((d) => d.algo === 'brotli'));
  const xz = detectSignature(new Uint8Array([0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00, 0, 0]));
  assert.match(xz[0].unsupported!, /not supported/);
  const sevenZ = detectSignature(new Uint8Array([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c, 0, 4]));
  assert.equal(sevenZ[0].container, '7z');
  // the extension alone is only low confidence
  assert.equal(detectSignature(enc.encode('plain text'), 'notes.gz')[0].confidence, 'low');
  // plain text is not mistaken for anything with high confidence
  assert.ok((await detectFormat(enc.encode('Hello there, this is just text.'))).every((d) => d.confidence !== 'high'));
});

test('every binary-to-text encoding round-trips, and known vectors match', () => {
  const sample = Uint8Array.from([0, 0, 0, 0, 1, 2, 255, 254, 65, 66, 67, 0, 128, 127, 10, 13]);
  for (const e of ENCODINGS) assert.deepEqual(decodeToBytes(encodeBytes(sample, e.id), e.id), sample, e.id);
  const foo = enc.encode('foobar');
  assert.equal(encodeBytes(foo, 'base64'), 'Zm9vYmFy');
  assert.equal(encodeBytes(enc.encode('fo'), 'base64'), 'Zm8=');
  assert.equal(encodeBytes(enc.encode('fo'), 'base64url'), 'Zm8');
  assert.equal(encodeBytes(foo, 'base32'), 'MZXW6YTBOI======');
  assert.equal(encodeBytes(foo, 'base32hex'), 'CPNMUOJ1E8======');
  assert.equal(encodeBytes(enc.encode('hello world'), 'base58'), 'StV1DL6CwTryKyV');
  assert.equal(encodeBytes(Uint8Array.from([0x86, 0x4f, 0xd2, 0x6f, 0xb5, 0x59, 0xf7, 0x5b]), 'z85'), 'HelloWorld');
  assert.equal(encodeBytes(enc.encode('Man '), 'ascii85'), '<~9jqo^~>');
  assert.equal(encodeBytes(Uint8Array.from([0xde, 0xad]), 'hex', { upper: true, separator: ':' }), 'DE:AD');
  assert.equal(encodeBytes(enc.encode('a b/ü'), 'percent'), 'a%20b%2F%C3%BC');
  assert.equal(encodeBytes(data.subarray(0, 60), 'base64', { wrap: 20 }).split('\n')[0].length, 20);
});

test('malformed encoded input says what and where', () => {
  const cases: [string, ByteEncoding, RegExp][] = [
    ['Zm9v!mFy', 'base64', /"!" is not a Base64 character \(at character 5\)/],
    ['Zm9vY', 'base64', /one character short/],
    ['Zm=9v', 'base64', /padding/],
    ['abc', 'hex', /two digits per byte/],
    ['zz', 'hex', /not a hex digit/],
    ['0101', 'binary', /8 digits per byte/],
    ['MZXW1', 'base32', /"1" is not a Base32 character/],
    ['0OIl', 'base58', /not a Base58 character/],
    ['Hel,o', 'z85', /"," is not a Z85 character/],
    ['Hell', 'z85', /multiple of 5/],
    ['%G1', 'percent', /two hex digits/],
    ['300', 'decimal', /not a byte value/],
  ];
  for (const [t, e, re] of cases) assert.throws(() => decodeToBytes(t, e), re, `${e}: ${t}`);
});

test('character encodings, including UTF-16 and invalid UTF-8 offsets', () => {
  const s = 'Grüße 🌍';
  for (const cs of ['utf-8', 'utf-16le', 'utf-16be'] as const) assert.equal(bytesToText(textToBytes(s, cs), cs), s);
  assert.deepEqual([...textToBytes('A', 'utf-16be', true)], [0xfe, 0xff, 0, 0x41]);
  assert.throws(() => bytesToText(Uint8Array.from([0x41, 0xc3]), 'utf-8'), /offset 1/);
  assert.throws(() => textToBytes('ü', 'ascii'), /cannot be written in ASCII/);
  assert.equal(bytesToText(Uint8Array.from([0xfc]), 'latin1'), 'ü');
  assert.deepEqual(guessEncoding('48656c6c6f').slice(0, 1), ['hex']);
  assert.ok(guessEncoding('SGVsbG8gd29ybGQ=').includes('base64'));
});

test('checksums match Node and known vectors; MD5 and SHA-1 are marked legacy', async () => {
  const h = await hashAll(data, ['sha256', 'sha384', 'sha512', 'sha1', 'md5', 'crc32', 'adler32']);
  for (const id of ['sha256', 'sha384', 'sha512', 'sha1', 'md5'] as const) assert.equal(h[id], createHash(id).update(data).digest('hex'), id);
  assert.equal(h.crc32, (zlib.crc32(data) >>> 0).toString(16).padStart(8, '0'));
  assert.equal(Buffer.from(md5(new Uint8Array())).toString('hex'), 'd41d8cd98f00b204e9800998ecf8427e');
  assert.equal(crc32(enc.encode('123456789')).toString(16), 'cbf43926');
  assert.equal(h.adler32, (await import('node:zlib')).deflateSync(data).subarray(-4).toString('hex'));
  assert.deepEqual(HASHES.filter((x) => x.legacy).map((x) => x.id), ['sha1', 'md5']);
  assert.equal(normalizeDigest('SHA256: AB:CD'), 'abcd');
  assert.ok(matchDigest(h.sha256.toUpperCase(), h).match);
  assert.ok(matchDigest(Buffer.from(h.sha256, 'hex').toString('base64'), h).match);
  assert.match(matchDigest('00'.repeat(32), h).note, /Does not match the SHA-256/);
  assert.deepEqual(sameBytes(data, data.slice()), { equal: true });
  assert.equal(sameBytes(data, data.subarray(0, 10)).firstDiff, 10);
});

test('inspector: entropy, search and headers', async () => {
  assert.equal(byteStats(new Uint8Array(100)).entropy, 0);
  assert.ok(byteStats(Uint8Array.from({ length: 4096 }, (_, i) => i & 255)).entropy > 7.99);
  assert.deepEqual(findBytes(enc.encode('abcabc'), parseNeedle('"bc"')!), [1, 4]);
  assert.deepEqual(findBytes(Uint8Array.from([1, 0x1f, 0x8b, 2, 0x1f, 0x8b]), parseNeedle('1f 8b')!), [1, 4]);
  const gz = new Uint8Array(zlib.gzipSync(data));
  const g = headerFields(gz)!;
  assert.equal(g.format, 'gzip');
  assert.ok(g.fields.some((f) => f.name.startsWith('Original size') && f.value.startsWith(data.length.toLocaleString('en-US'))));
  assert.equal(headerFields(await compress('zstd', data))!.fields.find((f) => f.name === 'Content size')!.value, `${data.length.toLocaleString('en-US')} bytes`);
  const zl = headerFields(await compress('zlib', data, { dictionary: enc.encode('fox') }))!;
  assert.match(zl.fields.find((f) => f.name === 'Preset dictionary')!.value, /yes, id/);
});

test('TAR: round trip with long and Unicode names; system tar reads ours and we read system tar', async () => {
  const long = 'a/'.repeat(60) + 'file.txt';
  const t = writeTar([{ path: 'dir', dir: true }, { path: 'dir/hello.txt', bytes: enc.encode('hi') }, { path: long, bytes: data }, { path: 'ünï/çödé.txt', bytes: enc.encode('x') }]);
  const list = readTar(t, packLimits());
  assert.deepEqual(list.map((e) => e.path), ['dir/', 'dir/hello.txt', long, 'ünï/çödé.txt']);
  if (has('tar')) {
    const dir = mkdtempSync(join(tmpdir(), 'tartest-'));
    writeFileSync(join(dir, 'ours.tar'), t);
    const r = spawnSync('tar', ['-tf', join(dir, 'ours.tar')]);
    assert.equal(r.status, 0, String(r.stderr));
    assert.ok(String(r.stdout).includes(long));
    mkdirSync(join(dir, 'src', 'sub'), { recursive: true });
    writeFileSync(join(dir, 'src', 'sub', 'b.txt'), 'bee');
    spawnSync('tar', ['-czf', join(dir, 'sys.tar.gz'), '-C', join(dir, 'src'), '.'], { env: { ...process.env, COPYFILE_DISABLE: '1' } });
    const opened = await openArchive(new Uint8Array(readFileSync(join(dir, 'sys.tar.gz'))), 'sys.tar.gz');
    assert.equal(opened.listing.kind, 'tar.gz');
    const files = opened.extract();
    assert.equal(new TextDecoder().decode(files.find((f) => f.path.endsWith('/b.txt') && !f.path.includes('._'))!.bytes), 'bee');
  }
});

test('archives: create and reopen every kind, extract one or all', async () => {
  const files = [
    { path: 'readme.md', bytes: enc.encode('# hi') },
    { path: 'src/main.ts', bytes: data },
  ];
  for (const kind of ['zip', 'tar', 'tar.gz', 'tar.bz2', 'tar.zst'] as const) {
    const a = await createArchive(files, kind);
    const o = await openArchive(a, `x.${kind}`);
    assert.equal(o.listing.kind, kind);
    const paths = o.listing.entries.filter((e) => !e.dir).map((e) => e.path);
    assert.deepEqual(paths.sort(), ['readme.md', 'src/main.ts'], kind);
    assert.deepEqual(o.extract(['src/main.ts'])[0].bytes, data, kind);
    assert.equal(o.extract().length, 2);
  }
  await assert.rejects(createArchive([{ path: '../evil', bytes: data }], 'zip'), /\.\./);
  await assert.rejects(createArchive([{ path: 'a', bytes: data }, { path: 'a', bytes: data }], 'tar'), /both named/);
  // a single .gz file (not a tarball) is one entry
  const single = await openArchive(new Uint8Array(zlib.gzipSync(data)), 'notes.txt.gz');
  assert.deepEqual(single.listing.entries.map((e) => e.path), ['notes.txt']);
});

test('malicious archives: unsafe paths, bombs, entry limits, encryption, corruption', async () => {
  for (const p of ['../x', '/etc/passwd', 'C:\\win', 'a/../../b', 'bad\u0001name']) assert.ok(unsafePath(p), p);
  assert.equal(unsafePath('ok/fine.txt'), null);
  const evil = zipSync({ '../../escape.txt': strToU8('x'), 'good.txt': strToU8('y') });
  const o = await openArchive(evil, 'evil.zip');
  assert.match(o.listing.entries.find((e) => e.path.includes('escape'))!.blocked!, /Unsafe path/);
  assert.deepEqual(o.extract().map((f) => f.path), ['good.txt']);
  // zip bomb: 50 MB of zeros in a tiny archive, limited to 8 MB
  const bomb = zipSync({ 'zeros.bin': new Uint8Array(50 * 1024 * 1024) }, { level: 9 });
  const tight = { ...packLimits(), maxOutput: 8 * 1024 * 1024, maxEntry: 8 * 1024 * 1024 };
  const ob = await openArchive(bomb, 'bomb.zip', tight);
  assert.match(ob.listing.entries[0].blocked!, /per-file limit/);
  assert.deepEqual(ob.extract(), []);
  // entry count limit
  const many: Record<string, Uint8Array> = {};
  for (let i = 0; i < 50; i++) many[`f${i}`] = strToU8('x');
  await assert.rejects(openArchive(zipSync(many), 'many.zip', { ...packLimits(), maxEntries: 10 }), PackLimitError);
  // encrypted flag
  const enc1 = zipSync({ 'secret.txt': strToU8('s') });
  const dv = new DataView(enc1.buffer);
  const cd = enc1.length - 22 - (46 + 'secret.txt'.length);
  dv.setUint16(cd + 8, dv.getUint16(cd + 8, true) | 1, true);
  const oe = await openArchive(enc1, 'enc.zip');
  assert.match(oe.listing.entries[0].blocked!, /Encrypted/);
  // corrupted
  await assert.rejects(openArchive(zipSync({ a: data }).subarray(0, 40), 'cut.zip'), PackError);
  const tar = writeTar([{ path: 'a.txt', bytes: data }]);
  tar[10] ^= 0xff;
  await assert.rejects(openArchive(tar, 'bad.tar'), /checksum|not an archive/);
});
