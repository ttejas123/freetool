import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareText, inlineDiff, foldRows, changeBlocks, unifiedPatch, applyTextPatch, readPatch, mergeTwoWay, smartGranularity, sentences } from '../text';
import { defaultRules, compileRules, lineKey, stripComments, keysEqual, PRESETS, withPreset } from '../rules';
import { CompareError } from '../rules';
import { codeChanges, detectLang, langFromName, outline } from '../code';

const R = (o: Partial<ReturnType<typeof defaultRules>> = {}) => ({ ...defaultRules(), ...o });

test('identical, empty and completely different texts', () => {
  const same = compareText('a\nb\n', 'a\nb\n');
  assert.equal(same.stats.identical, true);
  assert.equal(same.stats.exact, true);
  assert.equal(same.stats.similarity, 100);
  const empty = compareText('', '');
  assert.equal(empty.rows.length, 0);
  assert.equal(empty.stats.identical, true);
  const oneEmpty = compareText('', 'x\ny');
  assert.equal(oneEmpty.stats.added, 2);
  assert.equal(oneEmpty.stats.similarity, 0);
  const diff = compareText('alpha\nbeta', 'gamma\ndelta');
  assert.equal(diff.stats.identical, false);
  assert.equal(diff.stats.same, 0);
});

test('changed lines pair up; added and removed lines stay apart', () => {
  const r = compareText('Flat white 180\nCold brew 200\nChai 90', 'Flat white 180\nCold brew 220\nIced latte 210\nChai 90');
  assert.deepEqual(r.rows.map((x) => x.type), ['same', 'change', 'add', 'same']);
  assert.equal(r.rows[1].left!.n, 2);
  assert.equal(r.rows[2].right!.n, 3);
  assert.equal(r.stats.changed, 1);
  assert.equal(r.stats.added, 1);
});

test('ignored differences are marked, never shown as plain equal', () => {
  const r = compareText('Hello World\n  indented', 'hello   world\nindented', { rules: R({ case: true, whitespace: true, indentation: true }) });
  assert.equal(r.stats.identical, true);
  assert.equal(r.stats.exact, false);
  assert.equal(r.stats.ignored, 2);
  assert.ok(r.rows.every((x) => x.ignored));
  // each side still shows its own text
  assert.equal(r.rows[0].left!.text, 'Hello World');
  assert.equal(r.rows[0].right!.text, 'hello   world');
});

test('blank lines, comments and listed lines are left out but still shown', () => {
  const r = compareText('a\n\nb\n// note\nc', 'a\nb\nc\n', { rules: R({ blankLines: true, comments: true }), lang: 'javascript' });
  assert.equal(r.stats.identical, true);
  assert.equal(r.rows.filter((x) => x.left).length, 5, 'every original line on the left is shown');
  const l = compareText('keep\nDEBUG x=1\nend', 'keep\nDEBUG x=2\nend', { rules: R({ lines: ['DEBUG'] }) });
  assert.equal(l.stats.identical, true);
});

test('timestamps, UUIDs, request IDs and numbers within a tolerance', () => {
  const a = '2024-03-10T12:34:56.123Z INFO req_id=abc123 user 550e8400-e29b-41d4-a716-446655440000 took 12.5ms';
  const b = '2025-01-01T00:00:01Z INFO req_id=zz9 user 123e4567-e89b-12d3-a456-426614174000 took 12.7ms';
  assert.equal(compareText(a, b).stats.identical, false);
  assert.equal(compareText(a, b, { rules: R({ timestamps: true, uuids: true, ids: true, tolerance: 0.5 }) }).stats.identical, true);
  assert.equal(compareText(a, b, { rules: R({ timestamps: true, uuids: true, ids: true, tolerance: 0.1 }) }).stats.identical, false);
  assert.equal(keysEqual('total 100', 'total 100.4', 0.5), true);
  assert.equal(keysEqual('total 100', 'sum 100', 0.5), false);
  const logs = withPreset(PRESETS.find((p) => p.id === 'logs')!);
  assert.equal(compareText('10:00:01 GET /a 7f9c2b1e8d4a3f6e5b7c9d0e', '11:22:33 GET /a 1a2b3c4d5e6f7a8b9c0d1e2f', { rules: logs }).stats.identical, true);
});

test('regex, words, punctuation and replacement rules; unsafe patterns refused', () => {
  assert.equal(compareText('v1.2.3 build', 'v1.2.4 build', { rules: R({ regex: ['v\\d+\\.\\d+\\.\\d+'] }) }).stats.identical, true);
  assert.equal(compareText('the cat sat', 'cat sat', { rules: R({ words: ['the'], whitespace: true }) }).stats.identical, true);
  assert.equal(compareText('Hello, world!', 'Hello world', { rules: R({ punctuation: true }) }).stats.identical, true);
  assert.equal(compareText('colour', 'color', { rules: R({ replacements: [{ find: 'colour', replace: 'color', regex: false }] }) }).stats.identical, true);
  assert.throws(() => compileRules(R({ regex: ['(a+)+$'] })), CompareError);
  assert.throws(() => compileRules(R({ regex: ['(a)\\1'] })), CompareError);
  assert.equal(lineKey('x', compileRules(R())), 'x');
});

test('line endings: equal by default, different when compared', () => {
  assert.equal(compareText('a\r\nb\r\n', 'a\nb\n').stats.identical, true);
  assert.equal(compareText('a\r\nb\r\n', 'a\nb\n', { rules: R({ lineEndings: false }) }).stats.identical, false);
});

test('line order can be ignored', () => {
  assert.equal(compareText('b\na\nc', 'c\nb\na', { rules: R({ lineOrder: true }) }).stats.identical, true);
  assert.equal(compareText('b\na\nc', 'c\nb\na').stats.identical, false);
});

test('moved blocks are found', () => {
  const block = 'function one() {\n  return 1;\n}\n';
  const rest = 'middle one\nmiddle two\nmiddle three\nmiddle four\n';
  const r = compareText(`start\n${block}${rest}end\n`, `start\n${rest}end\n${block}`);
  const moved = r.rows.filter((x) => x.move);
  assert.ok(moved.length >= 6, 'both copies of the block are marked');
  assert.equal(new Set(moved.map((x) => x.move)).size, 1);
  assert.equal(r.stats.moved, 3);
});

test('Unicode and multilingual text', () => {
  const r = compareText('नमस्ते दुनिया\nمرحبا\n漢字 😀', 'नमस्ते दुनिया!\nمرحبا\n漢字 😀👍');
  assert.equal(r.stats.changed, 2);
  const w = inlineDiff('漢字 😀', '漢字 😀👍', 'chars');
  assert.ok(w.some((p) => p.added && p.value.includes('👍')));
});

test('word, character, sentence and paragraph views', () => {
  const w = inlineDiff('the quick fox', 'the slow fox', 'words');
  assert.deepEqual(w.filter((p) => p.removed).map((p) => p.value), ['quick']);
  assert.deepEqual(w.filter((p) => p.added).map((p) => p.value), ['slow']);
  assert.deepEqual(sentences('One. Two! Three?'), ['One. ', 'Two! ', 'Three?']);
  const s = inlineDiff('One. Two. Three.', 'One. Deux. Three.', 'sentences');
  assert.equal(s.filter((p) => p.removed)[0].value.trim(), 'Two.');
  const p = inlineDiff('para one\n\npara two', 'para one\n\npara 2', 'paragraphs');
  assert.ok(p.some((x) => x.removed && x.value === 'para two'));
  assert.equal(smartGranularity('abc123', 'abd123'), 'chars');
  assert.equal(smartGranularity('a\nb\nc', 'a\nb'), 'lines');
});

test('folding keeps context around changes and navigation finds blocks', () => {
  const a = Array.from({ length: 40 }, (_, i) => `line ${i}`).join('\n');
  const b = a.replace('line 20', 'LINE 20');
  const r = compareText(a, b);
  const shown = foldRows(r.rows, 3);
  assert.deepEqual(shown.filter((x) => x.kind === 'fold').map((x) => x.count), [17, 16]);
  assert.equal(shown.filter((x) => x.kind === 'row').length, 7);
  assert.deepEqual(changeBlocks(r.rows), [20]);
  const opened = foldRows(r.rows, 3, new Set([0]));
  assert.equal(opened.filter((x) => x.kind === 'fold').length, 1);
});

test('patches: unified and git style, apply and reverse, refuse a wrong base', () => {
  const a = 'one\ntwo\nthree\n';
  const b = 'one\n2\nthree\nfour\n';
  const p = unifiedPatch(a, b, { nameA: 'f.txt', nameB: 'f.txt', git: true });
  assert.match(p, /^diff --git a\/f\.txt b\/f\.txt\n--- a\/f\.txt\n\+\+\+ b\/f\.txt\n@@ /);
  assert.equal(applyTextPatch(a, p), b);
  assert.equal(applyTextPatch(b, p, { reverse: true }), a);
  assert.throws(() => applyTextPatch('totally\ndifferent\n', p), CompareError);
  assert.throws(() => readPatch('not a patch'), CompareError);
  assert.equal(readPatch(p).info.files[0].added, 2);
  assert.equal(unifiedPatch('same', 'same'), '');
});

test('two-way merge takes the chosen side of each block', () => {
  const r = compareText('a\nold\nz\n', 'a\nnew\nz\n');
  const start = changeBlocks(r.rows)[0];
  assert.equal(mergeTwoWay(r.rows, new Map()), 'a\nnew\nz\n');
  assert.equal(mergeTwoWay(r.rows, new Map([[start, 'left']])), 'a\nold\nz\n');
  assert.equal(mergeTwoWay(r.rows, new Map([[start, 'both']])), 'a\nold\nnew\nz\n');
});

test('large input finishes and stays exact', () => {
  const a = Array.from({ length: 50_000 }, (_, i) => `row ${i} value ${i * 7}`).join('\n');
  const b = a.split('\n').map((l, i) => (i % 1000 === 0 ? l + ' changed' : l)).join('\n');
  const t = performance.now();
  const r = compareText(a, b);
  assert.equal(r.stats.changed, 50);
  assert.ok(performance.now() - t < 5000);
});

test('comments are stripped without touching strings', () => {
  assert.equal(stripComments('const u = "http://x"; // c', 'c'), 'const u = "http://x"; ');
  assert.equal(stripComments('a /* x\ny */ b', 'c'), 'a \n b');
  assert.equal(stripComments('x = 1  # note\n#!/bin/sh', 'hash'), 'x = 1  \n');
  assert.equal(stripComments('#!/bin/sh\necho 1 # c', 'hash'), '#!/bin/sh\necho 1 ');
  assert.equal(stripComments('<a><!-- c --></a>', 'html'), '<a></a>');
});

test('code: language detection and function changes from the syntax tree', async () => {
  assert.equal(detectLang('def hello(name):\n    return None\n').id, 'python');
  assert.equal(detectLang('package main\nfunc main() {\n  x := 1\n  fmt.Println(x)\n}').id, 'go');
  assert.equal(detectLang('const a: string = "x";\ninterface P { n: number }').id, 'typescript');
  assert.equal(detectLang('export default function A() { return (<div/>) }').id, 'jsx');
  assert.equal(langFromName('src/App.tsx')!.id, 'tsx');
  const a = "import { a } from 'lib-a';\nexport function keep() { return 1; }\nfunction change(x) { return x; }\nconst gone = () => 2;\nclass K { m() { return 1; } }\n";
  const b = "import { a, b } from 'lib-a';\nimport z from 'z';\nexport function keep() { return 1; }\nfunction change(x) { return x + 1; }\nconst added = async () => 3;\nclass K { m() { return 2; } }\n";
  const c = await codeChanges(a, b, 'javascript');
  assert.equal(c.method, 'syntax');
  const by = Object.fromEntries(c.symbols.map((s) => [s.name, s.change]));
  assert.equal(by.change, 'modified');
  assert.equal(by.gone, 'removed');
  assert.equal(by.added, 'added');
  assert.equal(by['K.m'], 'modified');
  assert.equal(by.keep, undefined);
  assert.deepEqual(c.importsAdded.sort(), ['lib-a: a, b', 'z: z']);
  assert.deepEqual(c.importsRemoved, ['lib-a: a']);
  const ts = await outline('interface X { a: string }\nexport const f = (x: number): number => x;\n', 'typescript');
  assert.deepEqual(ts.symbols.map((s) => s.name), ['f']);
  const cm = await codeChanges('function f() {\n  // old note\n  return 1;\n}\n', 'function f() {\n  // new note\n  return 1;\n}\n', 'javascript');
  assert.equal(cm.commentOnly, true);
  assert.equal(cm.symbols[0].change, 'comments only');
});

test('code: broken syntax falls back to patterns; other languages use patterns', async () => {
  const bad = await outline('function ok() {}\nfunction broken( {', 'javascript');
  assert.equal(bad.method, 'patterns');
  assert.ok(bad.parseError);
  assert.deepEqual(bad.symbols.map((s) => s.name), ['ok', 'broken']);
  const py = await codeChanges('import os\nclass A:\n    def m(self):\n        return 1\n\ndef f():\n    pass\n', 'import os\nimport sys\nclass A:\n    def m(self):\n        return 2\n\ndef g():\n    pass\n', 'python');
  assert.equal(py.method, 'patterns');
  const by = Object.fromEntries(py.symbols.map((s) => [s.name, s.change]));
  assert.equal(by['A.m'], 'modified');
  assert.equal(by.f, 'removed');
  assert.equal(by.g, 'added');
  assert.deepEqual(py.importsAdded, ['sys']);
});
