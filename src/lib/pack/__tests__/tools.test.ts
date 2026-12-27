import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { overrideEngine, compress, decompress } from '../codecs';
import { minify, minifyHtml, normalizeWhitespace, analyzeRedundancy, guessMinifier } from '../minify';
import { runPipeline, verifyPipeline, exportPipeline, importPipeline, inverse, PIPELINE_PRESETS, type Stage } from '../pipeline';
import { simulateHttp, estimateTransfer, acceptEncoding } from '../http';
import { trainDictionary, benchDictionary, dictInfo, splitSamples } from '../dictionary';
import { snippet, supported, LANGS, TASKS } from '../codegen';
import { PackStore, sanitizeState, type KV } from '../store';
import { packReportHtml, packReportCsv, packReportMarkdown, type PackReport } from '../report';
import { ALGORITHMS } from '../codecs';

const require = createRequire(import.meta.url);
before(() => overrideEngine('brotli', async () => require('brotli-wasm')));
const enc = new TextEncoder();
const dec = new TextDecoder();

/* ---------------- minify ---------------- */

test('minify JSON keeps every digit and refuses invalid input', async () => {
  const r = await minify('{\n  "a": 12345678901234567890,\n  "b": [1.50, "x y"]\n}', 'json');
  assert.equal(r.output, '{"a":12345678901234567890,"b":[1.50,"x y"]}');
  assert.ok(r.saved > 0 && r.after < r.before);
  await assert.rejects(minify('{"a":}', 'json'), /not valid JSON/);
});

test('minify CSS, JS and XML with real parsers', async () => {
  assert.equal((await minify('a {  color : red ;  }\n/* c */', 'css')).output, 'a{color:red}');
  const js = await minify('function add( a, b ) {\n  // sum\n  return a + b;\n}', 'js');
  assert.equal(js.output, 'function add(a,b){return a+b}');
  const mangled = await minify('function add(first, second) { return first + second }', 'js', { mangle: true });
  assert.ok(!mangled.output.includes('first'));
  await assert.rejects(minify('function (', 'js'), /not valid JavaScript/);
  assert.equal((await minify('<a>\n  <b x="1" />\n  <!-- c -->\n  <c>t  t</c>\n</a>', 'xml')).output, '<a><b x="1"/><c>t  t</c></a>');
});

test('HTML minify leaves pre, textarea, script and style alone', () => {
  const html = '<div>\n  <p>Hi</p>\n  <!-- note -->\n  <pre>  keep\n   this </pre>\n  <script>if (a  <  b) x()</script>\n</div>';
  const out = minifyHtml(html);
  assert.ok(out.includes('<pre>  keep\n   this </pre>'));
  assert.ok(out.includes('<script>if (a  <  b) x()</script>'));
  assert.ok(!out.includes('note'));
  assert.ok(out.startsWith('<div><p>Hi</p>'));
});

test('whitespace normalisation and redundancy analysis', () => {
  assert.equal(normalizeWhitespace('a  \r\nb\n\n\n\nc\t'), 'a\nb\n\nc');
  const log = Array.from({ length: 200 }, (_, i) => (i % 4 === 0 ? 'INFO request served in 12ms' : `DEBUG user ${i} logged in from 10.0.0.${i % 7}`)).join('\n');
  const r = analyzeRedundancy(log);
  assert.equal(r.lines, 200);
  assert.ok(r.duplicateLineBytes > 0);
  assert.equal(r.topLines[0].line, 'INFO request served in 12ms');
  assert.equal(r.topLines[0].count, 50);
  assert.ok(r.repeatedWindows > 0.5);
  assert.equal(guessMinifier('{"a":1}'), 'json');
  assert.equal(guessMinifier('<!DOCTYPE html><html></html>'), 'html');
  assert.equal(guessMinifier('const a = 1;'), 'js');
  assert.equal(guessMinifier('a { color: red }'), 'css');
});

/* ---------------- pipeline ---------------- */

test('pipeline runs stages with sizes and verifies the round trip', async () => {
  const json = JSON.stringify({ items: Array.from({ length: 50 }, (_, i) => ({ id: i, big: '12345678901234567890' })) }, null, 2);
  const stages: Stage[] = [{ op: 'minify', kind: 'json' }, { op: 'checksum', hash: 'sha256' }, { op: 'serialize', format: 'msgpack' }, { op: 'compress', algo: 'zstd', level: 3 }, { op: 'encode', encoding: 'base64' }];
  const run = await runPipeline(stages, enc.encode(json));
  assert.equal(run.failedAt, undefined, JSON.stringify(run.steps.map((s) => s.error)));
  assert.equal(run.steps.length, 5);
  assert.ok(run.steps[0].size < json.length);
  assert.match(run.steps[1].digest ?? '', /^[0-9a-f]{64}$/);
  assert.ok(run.steps[3].size < run.steps[2].size);
  assert.ok(/^[A-Za-z0-9+/=]+$/.test(dec.decode(run.output)));
  const v = await verifyPipeline(stages, run, enc.encode(json));
  assert.ok(v.ok, JSON.stringify(v.run.steps.map((s) => s.error)));
  assert.deepEqual(v.oneWay, ['Minify JSON']);
  // the reversed run reproduces the minified JSON exactly
  assert.equal(dec.decode(v.run.output), JSON.stringify(JSON.parse(json)));
});

test('pipeline stops with a clear message at a stage that cannot work', async () => {
  const run = await runPipeline([{ op: 'compress', algo: 'gzip' }, { op: 'minify', kind: 'json' }], enc.encode('{"a":1}'));
  assert.equal(run.failedAt, 1);
  assert.match(run.steps[1].error ?? '', /needs text/);
  const bad = await runPipeline([{ op: 'decode', encoding: 'base64' }], enc.encode('***'));
  assert.equal(bad.failedAt, 0);
});

test('pipeline files: export, import and validation', () => {
  for (const p of PIPELINE_PRESETS) {
    const back = importPipeline(exportPipeline(p.stages, p.name));
    assert.deepEqual(back.stages.map((s) => s.op), p.stages.map((s) => s.op));
  }
  assert.throws(() => importPipeline('{"format":"other"}'), /not a FreeTool pipeline/);
  assert.throws(() => importPipeline('{"format":"freetool-pipeline","version":1,"stages":[{"op":"rm -rf"}]}'), /unknown operation/);
  assert.throws(() => importPipeline('{"format":"freetool-pipeline","version":1,"stages":[{"op":"compress","algo":"gzip","level":99}]}'), /level must be 0–9/);
  assert.throws(() => importPipeline('nope'), /not valid JSON/);
  assert.equal(inverse({ op: 'minify', kind: 'json' }), null);
  assert.deepEqual(inverse({ op: 'compress', algo: 'lz4' }), { op: 'decompress', algo: 'lz4' });
});

/* ---------------- HTTP ---------------- */

test('HTTP simulator: measured sizes, estimated transfer, headers and threshold', async () => {
  const body = enc.encode(JSON.stringify(Array.from({ length: 400 }, (_, i) => ({ id: i, name: `n${i}` }))));
  const rows = await simulateHttp(body, { encodings: ['identity', 'gzip', 'br', 'deflate', 'zstd'], profile: 'dynamic', bandwidthMbit: 10, rttMs: 50, thresholdBytes: 1024, kind: 'json' }, 1);
  const by = Object.fromEntries(rows.map((r) => [r.encoding, r]));
  assert.equal(by.identity.bytes, body.length);
  for (const e of ['gzip', 'br', 'deflate', 'zstd']) {
    assert.equal(by[e].error, undefined);
    assert.ok(by[e].bytes < body.length);
    assert.deepEqual(by[e].headers.find((h) => h[0] === 'Content-Encoding'), ['Content-Encoding', e]);
    assert.equal(by[e].headers.find((h) => h[0] === 'Content-Length')?.[1], String(by[e].bytes));
  }
  // HTTP deflate is zlib
  const z = await compress('zlib', body, { level: 6 });
  assert.equal(by.deflate.bytes, z.length);
  assert.equal(estimateTransfer(125_000, 1, 0), 1000);
  const small = await simulateHttp(enc.encode('{}'), { encodings: ['gzip'], profile: 'dynamic', bandwidthMbit: 10, rttMs: 0, thresholdBytes: 1024, kind: 'json' });
  assert.ok(small[0].belowThreshold);
  assert.equal(acceptEncoding(['identity', 'gzip', 'br']), 'gzip, br');
});

/* ---------------- dictionary ---------------- */

test('dictionary training improves small payloads and needs the same dictionary', async () => {
  const samples = Array.from({ length: 60 }, (_, i) => enc.encode(JSON.stringify({ type: 'order.created', version: 2, customer: { id: 1000 + i, tier: i % 2 ? 'gold' : 'silver' }, currency: 'EUR', items: [{ sku: `SKU-${i}`, quantity: (i % 3) + 1 }] })));
  const dict = trainDictionary(samples, 2048);
  assert.ok(dict.length > 32 && dict.length <= 2048);
  assert.deepEqual(trainDictionary(samples, 2048), dict, 'deterministic');
  const rows = await benchDictionary(samples, dict);
  for (const r of rows) {
    assert.equal(r.error, undefined, r.error);
    assert.ok(r.roundTrip);
    assert.ok(r.improvement > 10, `${r.algo} improved ${r.improvement.toFixed(1)}%`);
  }
  const info = dictInfo(dict);
  assert.equal(info.kind, 'raw');
  assert.equal(info.zstdId, 0);
  assert.match(info.zlibId, /^[0-9a-f]{8}$/);
  const packed = await compress('zlib', samples[0], { dictionary: dict });
  await assert.rejects(decompress('zlib', packed), /preset dictionary/);
  assert.throws(() => trainDictionary([samples[0]]), /at least 2 samples/);
  assert.equal(splitSamples('a\n\nb\nc', 'lines').length, 3);
  assert.equal(splitSamples('[1,{"a":2}]', 'json-array').length, 2);
});

test('dictionary trained here works with the zstd CLI', { skip: spawnSync('sh', ['-c', 'command -v zstd']).status !== 0 }, async () => {
  const samples = Array.from({ length: 40 }, (_, i) => enc.encode(`{"event":"page_view","path":"/products/${i}","agent":"Mozilla/5.0","ok":true}`));
  const dict = trainDictionary(samples, 1024);
  const packed = await compress('zstd', samples[3], { dictionary: dict, level: 3 });
  const dir = mkdtempSync(join(tmpdir(), 'dict-'));
  try {
    writeFileSync(join(dir, 'd'), dict);
    writeFileSync(join(dir, 'x.zst'), packed);
    const r = spawnSync('zstd', ['-dc', '-D', join(dir, 'd'), join(dir, 'x.zst')]);
    assert.equal(r.status, 0, String(r.stderr));
    assert.equal(dec.decode(r.stdout), dec.decode(samples[3]));
  } finally {
    rmSync(dir, { recursive: true });
  }
});

/* ---------------- codegen ---------------- */

test('code generator: snippets for supported pairs only, with the chosen level', () => {
  let count = 0;
  for (const l of LANGS)
    for (const a of ALGORITHMS)
      for (const t of TASKS) {
        const s = snippet(l.id, t.id, a.id, a.level?.max);
        if (t.id === 'checksum') assert.ok(s);
        else if (!supported(l.id, a.id)) assert.equal(s, null, `${l.id} ${a.id}`);
        else {
          assert.ok(s && s.code.length > 10);
          assert.ok(!s.code.includes('{L}'), `${l.id} ${a.id}`);
          count++;
        }
      }
  assert.ok(count > 200);
  assert.match(snippet('python', 'compress', 'gzip', 9)!.code, /compresslevel=9/);
  assert.match(snippet('node', 'compress-base64', 'brotli', 5)!.code, /BROTLI_PARAM_QUALITY\]: 5[\s\S]*base64/);
  assert.equal(snippet('bash', 'compress', 'snappy'), null);
  assert.equal(snippet('node', 'compress', 'bzip2'), null);
});

test('generated Python and Node snippets run and match the studio', { skip: spawnSync('sh', ['-c', 'command -v python3']).status !== 0 }, async () => {
  const data = enc.encode('hello hello hello compression studio '.repeat(20));
  for (const algo of ['gzip', 'zlib', 'deflate', 'lzma', 'bzip2'] as const) {
    const packed = await compress(algo, data);
    const code = `import sys, base64\n${snippet('python', 'base64-decompress', algo)!.code}\nsys.stdout.write(out.decode())`.replace('# text: the Base64 string', `text = "${Buffer.from(packed).toString('base64')}"`);
    const r = spawnSync('python3', ['-I', '-c', code]);
    assert.equal(r.status, 0, `${algo}: ${r.stderr}`);
    assert.equal(String(r.stdout), dec.decode(data), algo);
  }
  for (const algo of ['gzip', 'zlib', 'deflate', 'brotli', 'zstd'] as const) {
    const packed = await compress(algo, data);
    const s = snippet('node', 'base64-decompress', algo)!.code.replace('// text: the Base64 string', `const text = "${Buffer.from(packed).toString('base64')}";`);
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', `${s}\nprocess.stdout.write(out)`]);
    assert.equal(r.status, 0, `${algo}: ${r.stderr}`);
    assert.equal(String(r.stdout), dec.decode(data), algo);
  }
});

/* ---------------- store ---------------- */

const kv = (): KV & { raw: Map<string, string> } => {
  const raw = new Map<string, string>();
  return { raw, getItem: (k) => raw.get(k) ?? null, setItem: (k, v) => void raw.set(k, v), removeItem: (k) => void raw.delete(k) };
};

test('store keeps metadata only, honours "no history", imports and clears', () => {
  const k = kv();
  const s = new PackStore(k);
  s.addPreset('Small API', { algo: 'brotli', level: 11, encoding: 'base64' });
  s.addPipeline('p', [{ op: 'compress', algo: 'gzip' }]);
  s.record({ op: 'compress', detail: 'gzip 6', inputBytes: 100, outputBytes: 40, ms: 1 });
  const st = s.load();
  assert.equal(st.presets[0].name, 'Small API');
  assert.equal(st.history.length, 1);
  assert.ok(!('input' in st.history[0]));
  s.setKeepHistory(false);
  s.record({ op: 'compress', detail: 'x', inputBytes: 1, outputBytes: 1, ms: 1 });
  assert.equal(s.load().history.length, 0);
  const exported = s.exportSettings();
  assert.ok(!exported.includes('history'));
  const other = new PackStore(kv());
  assert.deepEqual(other.importSettings(exported), { presets: 1, pipelines: 1, bench: 0 });
  assert.throws(() => other.importSettings('{"format":"x"}'), /not a FreeTool/);
  s.remove('presets', st.presets[0].id);
  assert.equal(s.load().presets.length, 0);
  s.clearAll();
  assert.equal(k.raw.size, 0);
});

test('store sanitises malicious or broken saved state', () => {
  const st = sanitizeState({ presets: [{ name: 'x', settings: { __proto__: { evil: 1 }, ok: 1, fn: () => 1, obj: { a: 1 } } }], pipelines: [{ name: 'bad', stages: [{ op: 'exec' }] }], history: 'nope' });
  assert.deepEqual(Object.keys(st.presets[0].settings), ['ok']);
  assert.equal(st.pipelines.length, 0);
  assert.equal(st.history.length, 0);
  assert.equal(({} as Record<string, unknown>).evil, undefined);
  const broken = new PackStore({ getItem: () => '{not json', setItem: () => undefined, removeItem: () => undefined });
  assert.equal(broken.load().presets.length, 0);
});

/* ---------------- reports ---------------- */

test('reports escape user content and guard CSV formulas', () => {
  const r: PackReport = { title: '<script>alert(1)</script>', kind: 'Benchmark', when: '2026-01-01T00:00:00Z', settings: [['File', '"><img src=x onerror=alert(1)>']], tables: [{ title: 'Results', head: ['Name', 'Bytes'], rows: [['=HYPERLINK("http://x")', 10], ['a|b', 2]] }], notes: ['@cmd'] };
  const html = packReportHtml(r);
  assert.ok(!html.includes('<script>alert'));
  assert.ok(!html.includes('<img'));
  assert.ok(html.includes("default-src 'none'"));
  const csv = packReportCsv(r);
  assert.ok(csv.includes(`"'=HYPERLINK(""http://x"")"`) || csv.includes(`'=HYPERLINK`));
  assert.ok(!/(^|,)=HYPERLINK/m.test(csv));
  assert.ok(csv.includes(',10'));
  assert.ok(packReportMarkdown(r).includes('a\\|b'));
});
