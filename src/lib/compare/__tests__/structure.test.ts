import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareStructured, jsonPatch, mergePatch, changesToCsv, changesToJson, sniffStructured, ParseFailure, STRUCT_PRESETS } from '../structure';
import { applyPatch, applyMergePatch } from '@/lib/devdata/compare/diff';
import { deepEqual } from '@/lib/devdata/value';

test('JSON: added, removed, changed and type changes; null, missing and empty stay apart', async () => {
  const a = '{"name":"Ada","age":36,"tags":["x"],"nick":null,"empty":"","zero":0,"gone":1}';
  const b = '{"age":"36","name":"Ada","tags":["x","y"],"nick":"A","empty":null,"zero":false,"new":true}';
  const r = await compareStructured(a, b, 'json');
  const by = Object.fromEntries(r.changes.map((c) => [c.path, c.kind]));
  assert.equal(by.age, 'type');
  assert.equal(by['tags[1]'], 'added');
  assert.equal(by.nick, 'type');
  assert.equal(by.empty, 'type');
  assert.equal(by.zero, 'type');
  assert.equal(by.gone, 'removed');
  assert.equal(by.new, 'added');
  assert.equal(by.name, undefined, 'key order is not a change');
  assert.deepEqual(r.keyOrder, ['']);
  assert.equal(r.changes.find((c) => c.path === 'age')!.types, 'integer → string');
});

test('JSON: lines for each change, error positions, comments allowed', async () => {
  const r = await compareStructured('{\n  "a": 1,\n  "b": 2\n}', '{\n  "a": 1,\n  "b": 3\n}', 'json');
  assert.equal(r.changes[0].lineA, 3);
  assert.equal(r.changes[0].lineB, 3);
  await assert.rejects(compareStructured('{"a":1}', '{\n  "a": 1,\n  "b": \n}', 'json'), (e: ParseFailure) => e instanceof ParseFailure && e.side === 'right' && e.line === 4);
  assert.equal((await compareStructured('{"a":1 /* c */}', '{"a":1}', 'json')).equal, true);
});

test('JSON: lists by key, unordered, ignored paths, tolerance, big numbers exact', async () => {
  const a = '{"items":[{"id":1,"q":2},{"id":2,"q":5}],"meta":{"at":"x"},"total":500.0001}';
  const b = '{"items":[{"id":2,"q":5},{"id":1,"q":3}],"meta":{"at":"y"},"total":500}';
  const byIndex = await compareStructured(a, b, 'json');
  assert.ok(byIndex.changes.length >= 4);
  const byKey = await compareStructured(a, b, 'json', { arrays: 'key', arrayKey: 'id', ignore: ['meta.at'], tolerance: 0.001 });
  assert.deepEqual(byKey.changes.map((c) => [c.path, c.kind]), [['items[1].q', 'changed']]);
  const un = await compareStructured('[1,2,3]', '[3,1,2]', 'json', { arrays: 'unordered' });
  assert.equal(un.equal, true);
  const big = await compareStructured('{"n":9007199254740993}', '{"n":9007199254740992}', 'json');
  assert.equal(big.equal, false, 'integers beyond 2^53 are compared exactly');
});

test('JSON Patch and Merge Patch: apply and reverse', async () => {
  const a = '{"a":1,"b":{"c":[1,2]},"d":"x"}';
  const b = '{"a":2,"b":{"c":[1,2,3]},"e":null}';
  const r = await compareStructured(a, b, 'json');
  const ops = jsonPatch(r);
  assert.ok(deepEqual(applyPatch(r.left.value, ops), r.right.value));
  const back = jsonPatch(await compareStructured(b, a, 'json'));
  assert.ok(deepEqual(applyPatch(r.right.value, back), r.left.value));
  const mp = mergePatch(r);
  assert.ok(mp.limits.length >= 1, 'a null value cannot be expressed in a merge patch');
  const r2 = await compareStructured('{"a":1,"b":{"c":2}}', '{"a":1,"b":{"c":3,"d":4}}', 'json');
  const mp2 = mergePatch(r2);
  assert.deepEqual(mp2.limits, []);
  assert.ok(deepEqual(applyMergePatch(r2.left.value, mp2.patch), r2.right.value));
});

test('YAML: mappings, sequences, multi-document Kubernetes keyed by kind and name', async () => {
  const a = 'apiVersion: v1\nkind: Service\nmetadata:\n  name: web\n  uid: aaa\nspec:\n  ports:\n    - port: 80\n---\nkind: Deployment\nmetadata:\n  name: web\nspec:\n  replicas: 2\n';
  const b = 'kind: Deployment\nmetadata:\n  name: web\nspec:\n  replicas: 3\n---\napiVersion: v1\nkind: Service\nmetadata:\n  name: web\n  uid: bbb\nspec:\n  ports:\n    - port: 80\n';
  const k8s = STRUCT_PRESETS.find((p) => p.id === 'k8s')!;
  const r = await compareStructured(a, b, 'yaml', { keyDocs: true, ignore: k8s.ignore });
  assert.deepEqual(r.changes.map((c) => [c.path, c.kind]), [['["Deployment/web"].spec.replicas', 'changed']]);
  assert.equal(r.changes[0].lineA, 14);
  assert.equal(r.changes[0].lineB, 5);
  await assert.rejects(compareStructured('a: 1', 'a: [1,\n', 'yaml'), ParseFailure);
});

test('YAML: alias bombs are refused; custom tags do not run code', async () => {
  const bomb = 'a: &a ["x","x","x","x","x","x","x","x","x"]\nb: &b [*a,*a,*a,*a,*a,*a,*a,*a,*a]\nc: &c [*b,*b,*b,*b,*b,*b,*b,*b,*b]\nd: &d [*c,*c,*c,*c,*c,*c,*c,*c,*c]\ne: [*d,*d,*d,*d,*d,*d,*d,*d,*d]\n';
  await assert.rejects(compareStructured(bomb, 'a: 1', 'yaml'));
  const r = await compareStructured('x: !!js/function "function(){ return 1 }"', 'x: 1', 'yaml');
  assert.equal(r.changes.length, 1);
});

test('XML: attributes, namespaces by URI, repeated elements, entities refused', async () => {
  const a = '<?xml version="1.0"?><o:order xmlns:o="urn:shop" id="7"><o:item sku="A">2</o:item><o:note>hi &amp; bye</o:note></o:order>';
  const b = '<order xmlns="urn:shop" id="8"><item sku="A">2</item><item sku="B">1</item><note>hi &amp; bye</note></order>';
  const r = await compareStructured(a, b, 'xml');
  const by = Object.fromEntries(r.changes.map((c) => [c.path, c.kind]));
  assert.equal(Object.keys(by).length, 2, JSON.stringify(by));
  assert.equal(by['["{urn:shop}order"]["@id"]'], 'changed');
  assert.equal(by['["{urn:shop}order"]["{urn:shop}item"][1]'], 'added');
  const plain = await compareStructured(a, b, 'xml', { xml: { namespaces: false } });
  assert.deepEqual(plain.changes.map((c) => c.kind).sort(), ['added', 'removed'], 'prefixes compared as written: o:order and order are different roots');
  await assert.rejects(compareStructured('<!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]><x>&e;</x>', '<x/>', 'xml'), /entities/);
  await assert.rejects(compareStructured('<a><b></a>', '<a/>', 'xml'), ParseFailure);
  const one = await compareStructured('<r><v>1</v></r>', '<r><v>2</v></r>', 'xml');
  assert.equal(one.changes[0].path, 'r.v');
  assert.equal(one.changes[0].lineA, 1);
});

test('TOML and .env; format sniffing', async () => {
  const t = await compareStructured('[server]\nport = 80\n', '[server]\nport = 8080\n', 'toml');
  assert.equal(t.changes[0].path, 'server.port');
  const e = await compareStructured('# c\nA=1\nexport B="x y"\n', 'A=1\nB=x y\nC=3\n', 'env');
  assert.deepEqual(e.changes.map((c) => [c.path, c.kind]), [['C', 'added']]);
  assert.equal(e.changes[0].lineB, 3);
  assert.equal(sniffStructured('{"a":1}'), 'json');
  assert.equal(sniffStructured('<a/>'), 'xml');
  assert.equal(sniffStructured('a: 1\nb: 2'), 'yaml');
  assert.equal(sniffStructured('A=1\nB=2'), 'env');
  assert.equal(sniffStructured('[x]\ny = 1'), 'toml');
  assert.equal(sniffStructured('just words'), null);
});

test('exports: CSV with formula guard, JSON report', async () => {
  const r = await compareStructured('{"f":"x"}', '{"f":"=HYPERLINK(1)"}', 'json');
  const csv = changesToCsv(r.changes);
  assert.match(csv, /'=HYPERLINK/);
  const j = JSON.parse(changesToJson(r));
  assert.equal(j.changes[0].path, 'f');
  assert.equal(j.counts.changed, 1);
});
