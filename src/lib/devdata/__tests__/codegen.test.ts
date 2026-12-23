/* Generated code: model inference, and validity checks with real parsers where available. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { parseValue } from '../json/parse';
import { buildModel } from '../codegen/model';
import { CODE_TARGETS, generateCode } from '../codegen';
import { prettierCheck } from '../codefmt';
import { validateWithSchema } from '../schema/validate';
import { adopt } from '../value';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const SAMPLE = parseValue(`{
  "id": 12345678901234567890,
  "user-name": "ada",
  "class": "admin",
  "score": 9.5,
  "active": true,
  "tags": ["a", "b"],
  "nested": {"x": 1, "y": null},
  "items": [{"sku": "A1", "qty": 2, "price": 3.5}, {"sku": "B2", "qty": 1, "note": "gift"}],
  "empty": [],
  "mixed": [1, "two"],
  "nothing": null,
  "2fa": false
}`);

test('model: optional, nullable, big and merged item types', () => {
  const m = buildModel(SAMPLE, { rootName: 'Order' });
  const root = m.objects[m.objects.length - 1];
  assert.equal(root.name, 'Order');
  const f = (n: string) => root.fields.find((x) => x.json === n)!;
  assert.deepEqual(f('id').type, { k: 'prim', p: 'integer', big: true, wide: true });
  assert.equal(f('nothing').nullable, true);
  const item = m.objects.find((o) => o.name === 'Item')!;
  assert.ok(item, m.objects.map((o) => o.name).join());
  assert.equal(item.fields.find((x) => x.json === 'note')!.optional, true);
  assert.equal(item.fields.find((x) => x.json === 'sku')!.optional, false);
  assert.equal(item.fields.find((x) => x.json === 'qty')!.type.k, 'prim');
  const nested = m.objects.find((o) => o.name === 'Nested')!;
  assert.equal(nested.fields.find((x) => x.json === 'y')!.nullable, true);
  assert.equal(f('mixed').type.k, 'array');
  assert.ok(m.notes.length >= 1);
});

const tsCheck = (code: string, extra = '') => {
  const file = 'gen.ts';
  const src = extra + code;
  const host = ts.createCompilerHost({});
  const orig = host.getSourceFile;
  host.getSourceFile = (name: string, lang: unknown) => (name === file ? ts.createSourceFile(file, src, ts.ScriptTarget.ES2022, true) : orig.call(host, name, lang));
  const prog = ts.createProgram([file], { strict: true, noEmit: true, target: ts.ScriptTarget.ES2022, experimentalDecorators: true, skipLibCheck: true, types: [] }, host);
  return ts
    .getPreEmitDiagnostics(prog)
    .filter((d: { file?: { fileName: string } }) => d.file?.fileName === file)
    .map((d: { messageText: unknown }) => ts.flattenDiagnosticMessageText(d.messageText, '\n'));
};

test('TypeScript output type-checks and accepts the sample', () => {
  for (const style of ['interface', 'type'] as const) {
    const { code } = generateCode(SAMPLE, 'typescript', { rootName: 'Order', tsStyle: style });
    const errs = tsCheck(code + `\nconst sample: Order = ${JSON.stringify({ ...JSON.parse(JSON.stringify(SAMPLE, (_k, v) => (typeof v === 'bigint' ? 1 : v))) })};\nvoid sample;`);
    assert.deepEqual(errs, [], code);
  }
});

test('NestJS / Zod / Mongoose: TypeScript syntax is valid', () => {
  for (const id of ['nestjs', 'zod3', 'zod4', 'mongoose']) {
    const { code } = generateCode(SAMPLE, id, { rootName: 'Order' });
    const sf = ts.createSourceFile('x.ts', code, ts.ScriptTarget.ES2022, true);
    const diags = (sf as unknown as { parseDiagnostics: { messageText: string }[] }).parseDiagnostics;
    assert.equal(diags.length, 0, `${id}: ${diags.map((d) => d.messageText).join('; ')}\n${code}`);
  }
});

test('PropTypes, Flow and GraphQL parse with Prettier', async () => {
  for (const [id, lang] of [
    ['proptypes', 'javascript'],
    ['graphql', 'graphql'],
  ] as const) {
    const { code } = generateCode(SAMPLE, id, { rootName: 'Order' });
    assert.equal(await prettierCheck(code, lang), null, code);
  }
  const flow = generateCode(SAMPLE, 'flow', { rootName: 'Order' }).code;
  const prettier = await import('prettier/standalone');
  const plugins = [await import('prettier/plugins/flow'), await import('prettier/plugins/estree')];
  await prettier.format(flow, { parser: 'flow', plugins: plugins as never });
});

test('Python and Pydantic output is valid Python', { skip: spawnSync('python3', ['--version']).status !== 0 && 'python3 not installed' }, () => {
  for (const id of ['python', 'pydantic']) {
    const { code } = generateCode(SAMPLE, id, { rootName: 'Order' });
    const r = spawnSync('python3', ['-I', '-c', 'import ast,sys; ast.parse(sys.stdin.read())'], { input: code, encoding: 'utf8' });
    assert.equal(r.status, 0, `${id}: ${r.stderr}\n${code}`);
    if (id === 'python') {
      // dataclasses run without third-party packages: load the sample through from_dict
      const run = spawnSync('python3', ['-I', '-c', `import json,sys\nsrc=sys.stdin.read()\nexec(compile(src,'gen','exec'))\no=Order.from_dict(json.loads(${JSON.stringify(JSON.stringify(JSON.parse(JSON.stringify(SAMPLE, (_k, v) => (typeof v === 'bigint' ? Number(v) : v)))))}))\nprint(o.items[1].note, o.nested.y)`], { input: code, encoding: 'utf8' });
      assert.equal(run.status, 0, run.stderr);
      assert.equal(run.stdout.trim(), 'gift None');
    }
  }
});

test('JSON Schema output validates the sample; OpenAPI is valid YAML', async () => {
  const s = generateCode(SAMPLE, 'jsonschema', { rootName: 'Order', draft: '2020-12' }).code;
  const r = await validateWithSchema(SAMPLE, parseValue(s));
  assert.ok(r.valid, JSON.stringify(r.issues));
  const { parse } = await import('yaml');
  const api = parse(generateCode(SAMPLE, 'openapi', { rootName: 'Order' }).code);
  assert.equal(api.openapi, '3.1.0');
  assert.ok(api.components.schemas.Order.properties['user-name']);
  // the generated component schema accepts the sample
  const comp = { ...api.components.schemas.Order, $defs: undefined };
  const defs = JSON.parse(JSON.stringify(api.components.schemas).replace(/#\/components\/schemas\//g, '#/$defs/'));
  const v = await validateWithSchema(SAMPLE, adopt({ ...JSON.parse(JSON.stringify(comp).replace(/#\/components\/schemas\//g, '#/$defs/')), $defs: defs }), { draft: '2020-12' });
  assert.ok(v.valid, JSON.stringify(v.issues));
});

test('SQL schemas format with sql-formatter', async () => {
  const { format } = await import('sql-formatter');
  for (const [id, lang] of [
    ['postgres', 'postgresql'],
    ['mysql', 'mysql'],
  ]) {
    const code = generateCode(SAMPLE, id, { rootName: 'Order' }).code;
    assert.ok(code.includes('CREATE TABLE'));
    format(code, { language: lang as never });
    assert.ok(/NUMERIC|DECIMAL\(65,0\)/.test(code), 'big integers get an exact column type');
  }
});

test('every target produces code with the root type and handles odd keys', () => {
  for (const t of CODE_TARGETS) {
    const { code } = generateCode(SAMPLE, t.id, { rootName: 'Order' });
    assert.ok(code.length > 40, t.id);
    if (!['jsonschema'].includes(t.id)) assert.ok(code.includes('Order') || code.includes('order'), `${t.id} names the root type`);
    // the JSON key with a dash must be mapped, not used as a bare identifier
    if (['go', 'rust', 'java', 'csharp', 'kotlin', 'swift', 'pydantic', 'crystal', 'dart', 'haskell', 'elm'].includes(t.id)) assert.ok(code.includes('"user-name"'), `${t.id} maps "user-name"`);
    if (t.id !== 'openapi') assert.ok(!/\buser-name\s*[:;=]/.test(code.replace(/"user-name"/g, '')), `${t.id} has no invalid identifier`);
  }
  // naming conventions
  assert.ok(generateCode(SAMPLE, 'typescript', { naming: 'camel' }).code.includes('userName'));
  assert.ok(generateCode(SAMPLE, 'typescript', { naming: 'snake' }).code.includes('user_name'));
  assert.ok(generateCode(SAMPLE, 'go', {}).code.includes('UserName'));
  assert.ok(generateCode(SAMPLE, 'python', {}).code.includes('user_name'));
  // all optional
  assert.ok(generateCode(SAMPLE, 'typescript', { optional: 'all' }).code.includes('score?:'));
  // reserved words escaped
  assert.ok(generateCode(SAMPLE, 'python', {}).code.includes('class_:'));
  assert.ok(generateCode(SAMPLE, 'kotlin', {}).code.includes('`class`'), generateCode(SAMPLE, 'kotlin', {}).code);
  // a list as the root
  const list = generateCode(parseValue('[{"a":1},{"a":2,"b":"x"}]'), 'typescript', { rootName: 'Rows' }).code;
  assert.ok(list.includes('export type Rows = RowsItem[];') || /export type Rows = \w+\[\];/.test(list), list);
});
