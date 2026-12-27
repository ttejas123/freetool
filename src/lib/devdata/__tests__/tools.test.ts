/* Conversions, XML, YAML, formatting, escaping, encoding, diff/patch, transforms and schemas. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseValue } from '../json/parse';
import { stringify } from '../json/stringify';
import { fromJson, toJson, CONV_FORMATS } from '../convert';
import { formatXml, minifyXml, validateXml, runXPath, validateXsd, inspectSoap, SAMPLE_XML, SAMPLE_XSD } from '../xml';
import { checkYaml, formatYaml, minifyYaml, validateConfig, sortYamlKeys } from '../yaml';
import { formatCode, formatCurl, formatToml } from '../codefmt';
import { ESCAPE_MODES, escapeText, unescapeText } from '../text/escape';
import { CODECS, decodeWith, encodeWith } from '../text/encode';
import { applyMergePatch, applyPatch, diffValues, makeMergePatch, makePatch, readPatch } from '../compare/diff';
import { runTransform, TRANSFORMS } from '../transform/ops';
import { inferSchema } from '../schema/infer';
import { validateWithSchema } from '../schema/validate';
import { sampleFromSchema } from '../schema/sample';
import { diffSchemas } from '../schema/diff';
import { adopt, deepEqual, toPlain as plain, type Value } from '../value';

const toPlain = (v: Value) => plain(v, { protoObjects: true }) as any;
const DOC = parseValue('{"shop":"Café","open":true,"big":9007199254740993,"price":1.25,"menu":[{"id":1,"name":"Flat white","tags":["hot"]},{"id":2,"name":"Cold brew","tags":[]}],"none":null}');

test('lossless tree round trips: YAML, MessagePack, CBOR, BSON', async () => {
  for (const f of ['yaml', 'msgpack', 'cbor', 'bson'] as const) {
    const out = await fromJson(DOC, f);
    const back = await toJson(out.text ?? out.bytes!, f);
    assert.ok(deepEqual(back.value, DOC), `${f}: ${stringify(back.value)}`);
  }
  // past 64 bits, binary formats and TOML keep the digits as text and say so
  const huge = parseValue('{"n":12345678901234567890}');
  for (const f of ['bson', 'toml'] as const) {
    const out = await fromJson(huge, f);
    assert.ok(out.notes.some((n) => /64/.test(n)), `${f}: ${out.notes.join('; ')}`);
    assert.equal(toPlain((await toJson(out.text ?? out.bytes!, f)).value).n, '12345678901234567890');
  }
  const lines = await fromJson(toPlain(DOC).menu ? parseValue(JSON.stringify(toPlain(DOC).menu)) : DOC, 'jsonl');
  assert.equal((await toJson(lines.text!, 'jsonl')).value && (lines.text!.trim().split('\n').length), 2);
});

test('TOML drops null and says so; XML keeps structure as text', async () => {
  const t = await fromJson(DOC, 'toml');
  assert.ok(t.notes.some((n) => n.includes('null')));
  const back = await toJson(t.text!, 'toml');
  assert.equal((back.value as Record<string, Value>).big, 9007199254740993n);
  const x = await fromJson(DOC, 'xml');
  assert.ok(x.text!.includes('<shop>Café</shop>'));
  assert.ok(x.text!.includes('<big>9007199254740993</big>'));
  const xb = await toJson(x.text!, 'xml', { xmlTypes: false });
  assert.equal(toPlain(xb.value).root.menu[1].name, 'Cold brew');
  await assert.rejects(toJson('<!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]><x>&e;</x>', 'xml'), /refused/);
});

test('tables through the Data Converter: CSV (formula guard), Markdown, HTML, SQL, Excel, Parquet', async () => {
  const rows = parseValue('[{"id":1,"name":"=cmd()","addr":{"city":"Pune"}},{"id":2,"name":"Bo, Jr","addr":{"city":"Delhi"}}]');
  const csv = await fromJson(rows, 'csv');
  assert.ok(csv.text!.includes("'=cmd()"), csv.text);
  assert.ok(csv.text!.includes('addr.city'), csv.text);
  assert.ok(csv.text!.includes('"Bo, Jr"'));
  const back = await toJson(csv.text!, 'csv');
  assert.equal(toPlain(back.value)[1].name, 'Bo, Jr');
  const md = await fromJson(rows, 'markdown');
  assert.equal(toPlain((await toJson(md.text!, 'markdown')).value)[0]['addr.city'], 'Pune');
  const html = await fromJson(rows, 'html');
  assert.equal(toPlain((await toJson(html.text!, 'html')).value)[1].id, 2);
  const sql = await fromJson(rows, 'sql', { table: 'people' });
  assert.ok(/CREATE TABLE "?people"?/.test(sql.text!), sql.text);
  const xlsx = await fromJson(rows, 'xlsx');
  assert.ok(xlsx.bytes && xlsx.bytes[0] === 0x50);
  assert.equal(toPlain((await toJson(xlsx.bytes!, 'xlsx')).value)[0].id, 1);
  const pq = await fromJson(rows, 'parquet');
  assert.equal(toPlain((await toJson(pq.bytes!, 'parquet')).value)[1].id, 2);
});

test('RSS both ways', async () => {
  const feed = `<?xml version="1.0"?><rss version="2.0"><channel><title>News</title><link>https://x.test</link><item><title>A &amp; B</title><link>https://x.test/a</link></item><item><title>C</title></item></channel></rss>`;
  const v = (await toJson(feed, 'rss')).value;
  assert.equal(toPlain(v).items[0].title, 'A & B');
  const out = await fromJson(v, 'rss');
  assert.ok(out.text!.includes('<title>A &amp; B</title>'));
  const atom = `<feed xmlns="http://www.w3.org/2005/Atom"><title>T</title><entry><title>E1</title><link href="https://x.test/1"/></entry></feed>`;
  assert.equal(toPlain((await toJson(atom, 'rss')).value).items[0].link, 'https://x.test/1');
  assert.ok(CONV_FORMATS.every((f) => f.read && f.write));
});

test('XML toolkit', async () => {
  const f = formatXml(SAMPLE_XML);
  assert.ok(f.includes('\n    <author>Gambardella, Matthew</author>'));
  assert.ok(f.includes('<!-- A small book list -->'));
  const m = minifyXml(f);
  assert.ok(!m.includes('\n'));
  assert.equal(minifyXml(formatXml(m)), m);
  assert.ok(formatXml('<a><![CDATA[ <x> ]]></a>').includes('<![CDATA[ <x> ]]>'));
  assert.equal(await validateXml(SAMPLE_XML), null);
  const bad = await validateXml('<a>\n<b></a>');
  assert.equal(bad?.line, 2);
  const x = await runXPath(SAMPLE_XML, '//book[price > 10]/author/text()');
  assert.deepEqual(x.items, ['Gambardella, Matthew']);
  assert.equal((await runXPath(SAMPLE_XML, 'count(//book)')).items[0], '2');
  assert.deepEqual((await runXPath(SAMPLE_XML, '//dc:title/text()')).items, ["XML Developer's Guide", 'Midnight Rain']);
  await assert.rejects(runXPath('<!DOCTYPE a [<!ENTITY x "y">]><a>&x;</a>', '/a'), /refused/);
  const ok = await validateXsd(SAMPLE_XML, SAMPLE_XSD);
  assert.equal(ok.valid, true, JSON.stringify(ok.errors));
  const ko = await validateXsd(SAMPLE_XML.replace('44.95', 'lots'), SAMPLE_XSD);
  assert.equal(ko.valid, false);
  assert.ok(ko.errors[0].message.includes('lots'));
  const soap = await inspectSoap('<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Header><Auth/></soap:Header><soap:Body><GetPrice><Item>Apple</Item></GetPrice></soap:Body></soap:Envelope>');
  assert.deepEqual(soap, { kind: 'soap', version: '1.1', headers: ['Auth'], body: ['GetPrice'], fault: null });
  const wsdl = await inspectSoap('<definitions xmlns="http://schemas.xmlsoap.org/wsdl/" targetNamespace="urn:x"><message name="In"><part name="p" element="tns:Req"/></message><portType name="PT"><operation name="Op"><input message="tns:In"/></operation></portType><service name="S"><port name="P" binding="tns:B"><soap:address xmlns:soap="http://schemas.xmlsoap.org/wsdl/soap/" location="https://x.test/s"/></port></service></definitions>');
  assert.equal(wsdl?.kind, 'wsdl');
  assert.equal((wsdl as { operations: { name: string }[] }).operations[0].name, 'Op');
  assert.equal((wsdl as { services: { ports: { address: string }[] }[] }).services[0].ports[0].address, 'https://x.test/s');
});

test('YAML toolkit', async () => {
  const src = 'b: 1   # keep me\na:\n    - x\n    - y\n';
  const f = await formatYaml(src);
  assert.ok(f.includes('# keep me'));
  assert.ok(f.includes('a:\n  - x'));
  assert.ok((await sortYamlKeys(src)).startsWith('a:'));
  const dup = await checkYaml('a: 1\na: 2\n');
  assert.ok(dup.issues.some((i) => /unique|duplicate/i.test(i.message)), JSON.stringify(dup.issues));
  const tabs = await checkYaml('a:\n\tb: 1\n');
  assert.ok(tabs.issues.length > 0);
  const m = await minifyYaml(src);
  assert.equal(m.text.trim(), '{ b: 1, a: [ x, y ] }');
  assert.ok(m.notes.some((n) => n.includes('Comments')));
  await assert.rejects(minifyYaml('a: !Ref Foo\n'), /custom tags/);
  const bomb = await checkYaml('a: &a ["x","x"]\nb: &b [*a,*a,*a,*a,*a,*a,*a,*a,*a]\nc: &c [*b,*b,*b,*b,*b,*b,*b,*b,*b]\nd: &d [*c,*c,*c,*c,*c,*c,*c,*c,*c]\ne: &e [*d,*d,*d,*d,*d,*d,*d,*d,*d]\nf: [*e,*e,*e,*e,*e,*e,*e,*e,*e]\n');
  void bomb; // parsing is fine; expansion is capped:
  await assert.rejects(toJson('a: &a ["x","x"]\nb: &b [*a,*a,*a,*a,*a,*a,*a,*a,*a]\nc: &c [*b,*b,*b,*b,*b,*b,*b,*b,*b]\nd: &d [*c,*c,*c,*c,*c,*c,*c,*c,*c]\ne: [*d,*d,*d,*d,*d,*d,*d,*d,*d]\n', 'yaml'), /alias|Excessive/i);
  const compose = await validateConfig('services:\n  web:\n    image: nginx\n    portz: ["80:80"]\n  db:\n    environment: {A: 1}\n');
  assert.equal(compose[0].kind, 'compose');
  assert.equal(compose[0].valid, false);
  assert.ok(compose[0].issues.some((i) => i.message.includes('Unknown key')), JSON.stringify(compose[0].issues));
  assert.ok(compose[0].issues.some((i) => i.pointer.includes('/services/db')));
  const k8s = await validateConfig('apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: web\nspec:\n  selector: {matchLabels: {app: web}}\n  template:\n    spec:\n      containers:\n        - name: web\n          image: nginx\n          ports: [{containerPort: 80}]\n---\napiVersion: v1\nkind: Service\nmetadata: {name: Bad_Name}\nspec:\n  ports: [{port: 99999}]\n');
  assert.equal(k8s[0].valid, true, JSON.stringify(k8s[0].issues));
  assert.equal(k8s[1].valid, false);
});

test('code formatting never runs code', async () => {
  (globalThis as Record<string, unknown>).__ran = false;
  const js = await formatCode('globalThis.__ran=true;function f(a,b){return a+b}', 'javascript');
  assert.equal((globalThis as Record<string, unknown>).__ran, false);
  assert.ok(js.includes('function f(a, b) {'));
  assert.ok((await formatCode('const x:number=1', 'typescript')).includes('const x: number = 1;'));
  assert.ok((await formatCode('const a=<div className="x">{y}</div>', 'jsx')).includes('<div className="x">{y}</div>'));
  assert.ok((await formatCode('a{color:red;b{c:d}}', 'scss')).includes('  color: red;'));
  assert.ok((await formatCode('<div><p>hi</p></div>', 'html')).includes('<p>hi</p>'));
  assert.ok((await formatCode('query{a{b}}', 'graphql')).includes('query {'));
  assert.ok((await formatCode('#  Title\n*  item', 'markdown')).startsWith('# Title'));
  assert.ok((await formatCode('select a,b from t where x=1', 'sql', { sqlDialect: 'postgresql' })).includes('SELECT\n  a,\n  b\nFROM'));
  await assert.rejects(formatCode('function (', 'javascript'), /./);
  const toml = await formatToml('# top\ntitle="x"   # c\n[ owner ]\nname   =  "Tom"\n[[items]]\nid=1\n');
  assert.equal(toml, '# top\ntitle = "x" # c\n\n[owner]\nname = "Tom"\n\n[[items]]\nid = 1\n');
  const curl = formatCurl(`curl -X POST 'https://api.test/v1?a=1&b=2' -H "Content-Type: application/json" --data '{"a":"it'\\''s"}' -s`);
  assert.equal(curl, `curl \\\n  'https://api.test/v1?a=1&b=2' \\\n  -X POST \\\n  -H 'Content-Type: application/json' \\\n  --data '{"a":"it'\\''s"}' \\\n  -s\n`);
});

test('escape and unescape round trip for every mode', () => {
  const s = `He said "it's" <b>&</b>, 50% \\ path\nnext\ttab ✓ 😀 $x`;
  for (const m of ESCAPE_MODES) {
    const e = escapeText(s, m.id, { wrap: true });
    assert.equal(unescapeText(e, m.id), s, `${m.id}: ${e}`);
  }
  assert.equal(escapeText('a.b*c', 'regex'), 'a\\.b\\*c');
  assert.equal(escapeText("O'Brien", 'sql'), "'O''Brien'");
  assert.equal(escapeText('a,b', 'csv'), '"a,b"');
  assert.equal(escapeText('x', 'csharp', { verbatim: true }), '@"x"');
  assert.equal(unescapeText('&eacute;&copy;&#x1F600;', 'html'), '&eacute;©😀');
});

test('encode and decode round trip; JWT is decoded, not verified', async () => {
  const s = 'Héllo, wörld ✓ 😀';
  for (const c of CODECS) {
    if (c.decodeOnly) continue;
    const e = await encodeWith(s, c.id);
    assert.equal(await decodeWith(e, c.id), s, c.id);
  }
  assert.equal(await encodeWith('hi', 'hex'), '68 69');
  assert.equal(await decodeWith('0x68 0x69', 'hex'), 'hi');
  assert.equal(await encodeWith('A', 'binary'), '01000001');
  const jwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';
  const out = await decodeWith(jwt, 'jwt');
  assert.ok(out.includes('"name": "John Doe"'));
  assert.ok(out.includes('NOT verified'));
  assert.ok((await decodeWith('a\u200bé', 'utf8')).includes('ZERO WIDTH SPACE'));
  await assert.rejects(decodeWith('%E0%A4%A', 'url'), /hex digits/);
});

test('structural diff, JSON Patch and Merge Patch', () => {
  const a = parseValue('{"name":"A","n":1,"tags":["x","y"],"items":[{"id":1,"v":1},{"id":2,"v":2}],"meta":{"at":"t1"}}');
  const b = parseValue('{"name":"B","n":"1","tags":["y","x"],"items":[{"id":2,"v":3},{"id":1,"v":1},{"id":3,"v":0}],"meta":{"at":"t2"},"extra":true}');
  const byIndex = diffValues(a, b);
  assert.ok(byIndex.changes.some((c) => c.kind === 'type' && c.pointer === '/n'));
  assert.ok(byIndex.changes.some((c) => c.kind === 'added' && c.pointer === '/extra'));
  const byKey = diffValues(a, b, { arrays: 'key', ignore: ['meta.at'] });
  const kinds = byKey.changes.map((c) => `${c.kind} ${c.pointer}`);
  assert.ok(kinds.includes('changed /items/1/v'), kinds.join('; '));
  assert.ok(kinds.includes('added /items/2'));
  assert.ok(!kinds.some((k) => k.includes('/meta')));
  const unordered = diffValues(a, b, { arrays: 'unordered' });
  assert.ok(!unordered.changes.some((c) => c.pointer.startsWith('/tags')));
  assert.ok(diffValues(a, a).equal);
  assert.ok(diffValues(parseValue('{"x":"ABC"}'), parseValue('{"x":"abc"}'), { ignoreCase: true }).equal);
  // patch round trip, including LCS inserts
  for (const [x, y] of [
    [a, b],
    [parseValue('[1,2,3,4,5]'), parseValue('[1,9,3,5,6]')],
    [parseValue('{"a":[]}'), parseValue('{"a":[{"b":1}],"c":null}')],
    [parseValue('[{"a":1}]'), parseValue('[{"a":2},{"a":1}]')],
  ]) {
    const p = makePatch(x, y);
    assert.ok(deepEqual(applyPatch(x, p), y), stringify(p as never));
    const mp = makeMergePatch(x, y);
    if (!Array.isArray(x)) assert.ok(deepEqual(applyMergePatch(x, mp), y) || stringify(y).includes('null'), 'merge patch');
  }
  const ins = makePatch(parseValue('[1,2,3]'), parseValue('[1,2,9,3]'));
  assert.equal(ins.length, 1);
  assert.deepEqual(toPlain(ins as never), [{ op: 'add', path: '/2', value: 9 }]);
  const ops = readPatch(parseValue('[{"op":"test","path":"/n","value":1},{"op":"move","from":"/name","path":"/title"},{"op":"copy","from":"/tags","path":"/t2"}]'));
  const r = applyPatch(a, ops);
  assert.equal(toPlain(r).title, 'A');
  assert.deepEqual(toPlain(r).t2, ['x', 'y']);
  assert.throws(() => applyPatch(a, readPatch(parseValue('[{"op":"test","path":"/n","value":2}]'))), /Test failed/);
  assert.throws(() => readPatch(parseValue('[{"op":"nope","path":"/"}]')), /Unknown op/);
  // RFC 7386 example
  const target = parseValue('{"a":"b","c":{"d":"e","f":"g"}}');
  assert.deepEqual(toPlain(applyMergePatch(target, parseValue('{"a":"z","c":{"f":null}}'))), { a: 'z', c: { d: 'e' } });
});

test('transforms', () => {
  const v = parseValue('{"items":[{"id":1,"userName":"a","price":"10","card_number":"4111 1111 1111 1111","email":"ada@x.io","meta":{"k":1}},{"id":1,"userName":"a","price":"10","card_number":"4111 1111 1111 1111","email":"ada@x.io","meta":{"k":1}},{"id":2,"userName":"b","price":"250","password":"s3cret","note":""}]}');
  const flat = runTransform('flatten', parseValue('{"a":{"b":1,"c":[1,2]}}'));
  assert.deepEqual(toPlain(flat.value), { 'a.b': 1, 'a.c.0': 1, 'a.c.1': 2 });
  assert.deepEqual(toPlain(runTransform('unflatten', flat.value).value), { a: { b: 1, c: [1, 2] } });
  assert.equal(toPlain(runTransform('dedupe', v).value).items.length, 2);
  assert.equal(toPlain(runTransform('filter', v, { expr: '@.id == 2' }).value).items.length, 1);
  assert.deepEqual(toPlain(runTransform('extract', v, { path: '$.items[*].id' }).value), [1, 1, 2]);
  const cast = toPlain(runTransform('cast', v, { to: 'auto', path: 'price' }).value);
  assert.equal(cast.items[2].price, 250);
  assert.equal(toPlain(runTransform('casing', v, { case: 'snake' }).value).items[0].user_name, 'a');
  const masked = toPlain(runTransform('mask', v, { style: 'partial' }).value);
  assert.equal(masked.items[0].card_number, '***************1111');
  assert.equal(masked.items[0].email, 'a**@x.io');
  assert.notEqual(masked.items[2].password, 's3cret');
  const sorted = toPlain(runTransform('sort-items', v, { field: 'price', desc: true }).value);
  assert.equal(sorted.items[0].id, 2);
  assert.deepEqual(Object.keys(toPlain(runTransform('sort-keys', parseValue('{"b":1,"a":2,"item10":0,"item2":0}')).value)), ['a', 'b', 'item2', 'item10']);
  assert.deepEqual(toPlain(runTransform('merge', parseValue('{"a":{"x":1},"l":[1]}'), { other: '{"a":{"y":2},"l":[2]}', arrays: 'concat' }).value), { a: { x: 1, y: 2 }, l: [1, 2] });
  assert.equal(Object.keys(toPlain(runTransform('split', v, { by: 'field', field: 'userName' }).value)).length, 2);
  assert.equal(toPlain(runTransform('split', v, { by: 'size', size: 2 }).value).length, 2);
  assert.ok(!('note' in toPlain(runTransform('clean', v).value).items[2]));
  assert.deepEqual(Object.keys(toPlain(runTransform('rename', parseValue('{"a":1,"b":2}'), { map: 'a: z' }).value)), ['z', 'b']);
  assert.deepEqual(Object.keys(toPlain(runTransform('pick', parseValue('[{"a":1,"b":2}]'), { mode: 'drop', fields: 'b' }).value)[0]), ['a']);
  // big numbers survive casting
  assert.equal(runTransform('cast', parseValue('{"n":"12345678901234567890"}'), { to: 'number' }).value && (runTransform('cast', parseValue('{"n":"12345678901234567890"}'), { to: 'number' }).value as Record<string, Value>).n, 12345678901234567890n);
  assert.ok(TRANSFORMS.length >= 14);
});

test('schema: infer, validate, sample, compare', async () => {
  const data = parseValue('[{"id":1,"email":"a@b.co","tags":["x"]},{"id":2,"email":"c@d.co"}]');
  const s = inferSchema(data, { examplesList: true, formats: true });
  assert.deepEqual(s.required, ['id', 'email']);
  assert.equal((s.properties as Record<string, { format?: string }>).email.format, 'email');
  const r = await validateWithSchema(parseValue('{"id":"x"}'), adopt(s));
  assert.equal(r.valid, false);
  assert.ok(r.issues.some((i) => i.pointer === '/id'));
  assert.ok(r.issues.some((i) => /email/.test(i.message)));
  for (const d of ['4', '7', '2019-09', '2020-12'] as const) {
    const sch = inferSchema(parseValue('{"a":1}'), { draft: d });
    assert.ok((await validateWithSchema(parseValue('{"a":2}'), adopt(sch))).valid, d);
  }
  const withRef = parseValue('{"$defs":{"p":{"type":"object","required":["n"],"properties":{"n":{"type":"integer","minimum":1}}}},"type":"array","items":{"$ref":"#/$defs/p"}}');
  assert.equal((await validateWithSchema(parseValue('[{"n":0}]'), withRef)).valid, false);
  await assert.rejects(validateWithSchema(parseValue('"aaaa"'), parseValue('{"pattern":"(a+)+$"}')), /nested repeats/);
  const sample = sampleFromSchema(toPlain(withRef), { items: 3 });
  assert.equal((sample as Value[]).length, 3);
  assert.ok((await validateWithSchema(sample, withRef)).valid);
  const fancy = parseValue('{"type":"object","required":["code","mail","when"],"properties":{"code":{"type":"string","pattern":"^[A-Z]{3}-\\\\d{4}$"},"mail":{"type":"string","format":"email"},"when":{"type":"string","format":"date-time"},"n":{"type":"integer","minimum":10,"maximum":20},"e":{"enum":["a","b"]}}}');
  const fs = sampleFromSchema(toPlain(fancy), { fake: ({ format }) => (format === 'email' ? 'real@person.test' : undefined) });
  assert.ok((await validateWithSchema(fs, fancy)).valid, stringify(fs));
  assert.equal(toPlain(fs).mail, 'real@person.test');
  const changes = diffSchemas(
    { type: 'object', required: ['a'], properties: { a: { type: ['string', 'null'] }, b: { type: 'integer', maximum: 10 }, c: { enum: ['x', 'y'] } } },
    { type: 'object', required: ['a', 'd'], additionalProperties: false, properties: { a: { type: 'string' }, b: { type: 'number', maximum: 5 }, c: { enum: ['x'] }, d: { type: 'string' } } },
  );
  const msgs = changes.map((c) => `${c.impact}: ${c.message}`);
  for (const m of ['Type "null" is no longer allowed', 'maximum changed from 10 to 5', 'Allowed value "y" was removed', 'New required property "d"', 'Extra properties are no longer allowed']) assert.ok(msgs.some((x) => x.startsWith('breaking') && x.includes(m)), `${m} in ${msgs.join('; ')}`);
  assert.ok(msgs.some((x) => x.startsWith('safe') && x.includes('"number"')));
});
