/* Parser, writer, repair, JSON Lines, stats, pointers and edits. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import JSON5 from 'json5';
import { detectMode, parseDocument, parseValue } from '../json/parse';
import { stringify, fromStringLiteral, toStringLiteral } from '../json/stringify';
import { repairJson } from '../json/repair';
import { parseJsonl, toJsonl } from '../json/jsonl';
import { docStats } from '../json/stats';
import { getAt, toJsonPath, resolveSegments, parsePointer, allPointers } from '../json/pointer';
import { duplicateAt, insertAt, moveAt, removeAt, renameAt, setAt } from '../json/edit';
import { Decimal, isStruct, toPlain as plain, type Value } from '../value';
const toPlain = (v: Value, o: Parameters<typeof plain>[1] = {}) => plain(v, { protoObjects: true, ...o }) as any;

test('big integers and long decimals keep every digit', () => {
  const t = '{"id":12345678901234567890,"price":0.1000000000000000055511151231257827,"small":1.5,"neg":-9007199254740993}';
  const r = parseDocument(t);
  assert.ok(r.ok);
  const v = r.value as Record<string, unknown>;
  assert.equal(typeof v.id, 'bigint');
  assert.equal(v.id, 12345678901234567890n);
  assert.ok(v.price instanceof Decimal);
  assert.equal(v.small, 1.5);
  assert.equal(v.neg, -9007199254740993n);
  assert.equal(stringify(r.value!, { indent: 0 }), t);
  assert.equal(r.exactNumbers, 3);
});

test('round trip of ordinary numbers matches JSON.parse', () => {
  for (const t of ['0', '-0.5', '1e21', '1.7976931348623157e308', '5e-324', '123456789012345', '0.30000000000000004']) {
    const v = parseValue(t);
    assert.equal(Number(stringify(v)), JSON.parse(t), t);
  }
});

test('duplicate keys are reported, last wins', () => {
  const r = parseDocument('{"a":1,\n "b":{"x":1,"x":2},"a":3}');
  assert.ok(r.ok);
  assert.deepEqual(r.duplicates.map((d) => d.pointer), ['/b/x', '/a']);
  assert.equal(r.duplicates[1].line, 2);
  assert.equal((r.value as Record<string, unknown>).a, 3);
});

test('prototype pollution keys are plain data', () => {
  const v = parseValue('{"__proto__":{"polluted":true},"constructor":{"prototype":{"x":1}}}');
  assert.ok(isStruct(v));
  assert.equal(Object.getPrototypeOf(v), null);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  assert.ok(Object.keys(v).includes('__proto__'));
  const back = stringify(v, { indent: 0 });
  assert.ok(back.includes('"__proto__"'));
});

test('friendly errors with line and column', () => {
  const cases: [string, RegExp, number][] = [
    ['{"a":1,}', /trailing commas/, 1],
    ["{'a':1}", /double quotes/, 1],
    ['{a:1}', /Keys need double quotes/, 1],
    ['{"a":1 "b":2}', /Missing a comma/, 1],
    ['{"a": True}', /Python/, 1],
    ['{\n "a": [1, 2\n}', /Expected , or \]/, 3],
    ['{"a":"x\ny"}', /new line/, 1],
    ['[1,2', /never closed/, 1],
    ['{"a":1} {"b":2}', /More than one value/, 1],
    ['// hi\n{}', /Comments are not allowed/, 1],
    ['', /empty/, 1],
    ['01', /leading zeros/, 1],
  ];
  for (const [t, re, line] of cases) {
    const r = parseDocument(t);
    assert.equal(r.ok, false, t);
    assert.match(r.error!.message, re, t);
    assert.equal(r.error!.line, line, t);
  }
});

test('depth limit stops hostile nesting', () => {
  const r = parseDocument('['.repeat(5000) + ']'.repeat(5000));
  assert.equal(r.ok, false);
  assert.match(r.error!.message, /Nested more than/);
});

test('JSONC and JSON5', () => {
  const c = parseDocument('{\n // comment\n "a": 1, /* b */ "b": [1,2,],\n}', { mode: 'jsonc' });
  assert.ok(c.ok);
  const j5 = `{unquoted:'single', hex:0xFF, lead:.5, trail:5., plus:+1, inf:Infinity, str:'a\\
b', big:0x1FFFFFFFFFFFFFFF, }`;
  const r = parseDocument(j5, { mode: 'json5' });
  assert.ok(r.ok, r.error?.message);
  const v = r.value as Record<string, unknown>;
  const ref = JSON5.parse(j5);
  assert.equal(v.unquoted, ref.unquoted);
  assert.equal(v.hex, 255);
  assert.equal(v.lead, 0.5);
  assert.equal(v.trail, 5);
  assert.equal(v.plus, 1);
  assert.equal(v.inf, Infinity);
  assert.equal(v.str, 'ab');
  assert.equal(v.big, 0x1fffffffffffffffn);
  assert.equal(detectMode('{"a":1}'), 'json');
  assert.equal(detectMode('{"a":1, // x\n}'), 'jsonc');
  assert.equal(detectMode("{a:'x'}"), 'json5');
  // JSON5 output parses back with the json5 library
  const out = stringify(parseValue('{"a b":1,"c":"it\'s","d":[true,null]}'), { json5: true, indent: 2 });
  assert.deepEqual(JSON5.parse(out), { 'a b': 1, c: "it's", d: [true, null] });
  assert.ok(out.includes('c: '));
});

test('stringify options', () => {
  const v = parseValue('{"b":1,"a":{"d":[1,2,3],"c":"é"},"item10":0,"item2":0}');
  assert.equal(stringify(v, { indent: 0, sortKeys: true }), '{"a":{"c":"é","d":[1,2,3]},"b":1,"item10":0,"item2":0}');
  assert.equal(Object.keys(JSON.parse(stringify(v, { sortKeys: 'natural' }))).join(), 'a,b,item2,item10');
  assert.ok(stringify(v, { indent: 'tab' }).includes('\n\t"b"'));
  assert.ok(stringify(v, { ascii: true }).includes('\\u00e9'));
  assert.ok(stringify(v, { indent: 2, inlineArrays: 40 }).includes('[1, 2, 3]'));
  assert.equal(stringify(parseValue('{"n":99999999999999999999}'), { bigAsText: true, indent: 0 }), '{"n":"99999999999999999999"}');
});

test('string literal escape and unescape', () => {
  const t = '{"a":"he said \\"hi\\""}';
  const lit = toStringLiteral(t);
  assert.equal(fromStringLiteral(lit), t);
  assert.equal(fromStringLiteral('{\\"a\\":1}'), '{"a":1}');
  assert.equal(fromStringLiteral(JSON.stringify(JSON.stringify('{"x":1}'))), '{"x":1}');
});

test('repair fixes common mistakes and lists them', () => {
  const cases = [
    "{name: 'Ada', tags: ['a', 'b',], ok: True, n: None, // c\n}",
    '{"a":1 "b":2}',
    '[1 2 3]',
    '{"a": [1, 2',
    'callback({"a":1});',
    '```json\n{"a":1}\n```',
    '{"a": undefined, "b": NaN, "c": +5, "d": .5, "e": 0x10}',
    '{"a":1}}',
    '{"text": "line\nbreak"}',
  ];
  for (const c of cases) {
    const r = repairJson(c);
    const p = parseDocument(r.text);
    assert.ok(p.ok, `${c} → ${r.text}: ${p.error?.message}`);
    assert.ok(r.fixes.length > 0, c);
  }
  assert.deepEqual(toPlain(parseValue(repairJson("{name: 'Ada', ok: True}").text)), { name: 'Ada', ok: true });
  // strings with commas, quotes and brackets are untouched
  assert.equal(repairJson('{"a":"x, y ] } // not a comment"}').text, '{"a":"x, y ] } // not a comment"}');
});

test('JSON Lines', () => {
  const r = parseJsonl('{"a":1}\n\n{"a":2}\r\n{bad}\n[3]\n');
  assert.equal(r.values.length, 3);
  assert.equal(r.errors.length, 1);
  assert.equal(r.errors[0].lineNo, 4);
  assert.equal(r.blank, 2);
  assert.equal(toJsonl(r.values), '{"a":1}\n{"a":2}\n[3]\n');
  const big = Array.from({ length: 20000 }, (_, i) => `{"i":${i}}`).join('\n');
  let calls = 0;
  const p = parseJsonl(big, { every: 5000, onProgress: () => void calls++ });
  assert.equal(p.values.length, 20000);
  assert.ok(calls >= 3);
});

test('stats and inconsistencies', () => {
  const text = '{"items":[{"id":1,"price":10,"tag":"a"},{"id":2,"price":"12"},{"id":3,"price":null,"tag":"b"}],"n":null}';
  const r = parseDocument(text);
  const s = docStats(r.value!, text, r.duplicates);
  assert.equal(s.objects, 4);
  assert.equal(s.arrays, 1);
  assert.equal(s.properties, 10);
  assert.equal(s.maxDepth, 3);
  assert.equal(s.nulls, 2);
  assert.equal(s.bytes, text.length);
  assert.equal(s.minifiedBytes, text.length);
  const kinds = s.inconsistencies.map((i) => `${i.path} ${i.kind}`);
  assert.ok(kinds.includes('/items/[*]/price mixed-types'), kinds.join('; '));
  assert.ok(kinds.includes('/items/[*]/tag sometimes-missing'));
});

test('pointers and paths', () => {
  const v = parseValue('{"a/b":{"c~d":[10,20]},"x y":1}');
  assert.equal(getAt(v, '/a~1b/c~0d/1'), 20);
  assert.deepEqual(parsePointer('/a~1b/c~0d'), ['a/b', 'c~d']);
  assert.equal(toJsonPath(resolveSegments(v, '/a~1b/c~0d/1')!), "$['a/b']['c~d'][1]");
  assert.equal(toJsonPath(['x y']), "$['x y']");
  assert.equal(allPointers(v).length, 6);
});

test('edits are immutable and keep order', () => {
  const v = parseValue('{"a":1,"b":[1,2,3],"c":{"d":true}}');
  const v2 = setAt(v, '/c/d', false);
  assert.equal(getAt(v, '/c/d'), true);
  assert.equal(getAt(v2, '/c/d'), false);
  assert.deepEqual(toPlain(insertAt(v, '/b/1', 9)), { a: 1, b: [1, 9, 2, 3], c: { d: true } });
  assert.deepEqual(toPlain(insertAt(v, '/b/-', 4)).b, [1, 2, 3, 4]);
  assert.deepEqual(toPlain(removeAt(v, '/b/0')).b, [2, 3]);
  assert.deepEqual(Object.keys(toPlain(renameAt(v, '/b', 'list')) as object), ['a', 'list', 'c']);
  const d = duplicateAt(v, '/a');
  assert.deepEqual(Object.keys(toPlain(d.root) as object), ['a', 'a copy', 'b', 'c']);
  assert.equal(d.pointer, '/a copy');
  const mv = moveAt(v, '/b/0', 2);
  assert.deepEqual(toPlain(mv.root).b, [2, 3, 1]);
  assert.equal(mv.pointer, '/b/2');
  assert.throws(() => insertAt(v, '/a', 2), /already exists/);
  assert.throws(() => setAt(v, '/b/9', 1), /past the end/);
});
