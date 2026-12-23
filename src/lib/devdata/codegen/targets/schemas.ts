/* JSON Schema, OpenAPI, GraphQL SDL, Prisma, PostgreSQL and MySQL. */
import { stringify } from '../../json/stringify';
import { inferSchema } from '../../schema/infer';
import { adopt, type Value } from '../../value';
import { fieldName, ident, kw, uniqueNames, type Model, type ObjDef, type TypeRef } from '../model';
import type { GenOptions } from '../types';

export const jsonSchema = (_m: Model, o: GenOptions, doc: Value): string =>
  stringify(adopt(inferSchema(doc, { draft: o.draft ?? '2020-12', title: o.rootName, required: o.optional !== 'all' })), { indent: 2 }) + '\n';

/** OpenAPI 3.1 components (its schemas are JSON Schema 2020-12). */
export const openapi = (m: Model, o: GenOptions): string => {
  const ref = (n: string) => ({ $ref: `#/components/schemas/${n}` });
  const sch = (t: TypeRef): Record<string, unknown> => {
    switch (t.k) {
      case 'prim':
        if (t.p === 'integer') return t.big ? { type: 'integer', description: 'larger than 64 bits in the examples' } : { type: 'integer', format: t.wide ? 'int64' : 'int32' };
        if (t.p === 'number') return { type: 'number', format: 'double' };
        return t.p === 'any' ? {} : { type: t.p };
      case 'object':
        return ref(t.name);
      case 'array':
        return { type: 'array', items: sch(t.of) };
      case 'union':
        return { anyOf: t.of.map(sch) };
    }
  };
  const withNull = (s: Record<string, unknown>, nullable: boolean) => {
    if (!nullable) return s;
    if (!Object.keys(s).length) return s; // any value, null included
    if (typeof s.type === 'string') return { ...s, type: [s.type, 'null'] };
    return { anyOf: [s, { type: 'null' }] };
  };
  const schemas: Record<string, unknown> = {};
  for (const ob of m.objects) {
    const props: Record<string, unknown> = {};
    for (const f of ob.fields) props[f.json] = withNull(sch(f.type), f.nullable);
    const req = ob.fields.filter((f) => !f.optional).map((f) => f.json);
    schemas[ob.name] = { type: 'object', properties: props, ...(req.length ? { required: req } : {}) };
  }
  if (m.root.k !== 'object') schemas[m.rootName] = withNull(sch(m.root), m.rootNullable);
  const rootRef = m.root.k === 'object' ? m.root.name : m.rootName;
  const doc = {
    openapi: '3.1.0',
    info: { title: `${o.rootName} API`, version: '1.0.0' },
    paths: {
      [`/${o.rootName.toLowerCase()}`]: {
        get: {
          summary: `Get ${o.rootName}`,
          responses: { '200': { description: 'OK', content: { 'application/json': { schema: ref(rootRef) } } } },
        },
      },
    },
    components: { schemas },
  };
  return toYamlLite(doc);
};

/** Small YAML writer for the OpenAPI document (plain data only). */
const toYamlLite = (v: unknown, pad = ''): string => {
  const scalar = (x: unknown) => {
    if (x === null) return 'null';
    if (typeof x === 'string') return /^[\w./ -]+$/.test(x) && !/^(true|false|null|yes|no|on|off|\d.*|-.*|.*:\s.*|\s.*|.*\s)$/i.test(x) && x !== '' ? x : JSON.stringify(x);
    return String(x);
  };
  if (Array.isArray(v)) {
    if (!v.length) return '[]';
    return v.map((x) => (x && typeof x === 'object' && Object.keys(x).length ? `${pad}- ${toYamlLite(x, pad + '  ').trimStart()}` : `${pad}- ${x && typeof x === 'object' ? (Array.isArray(x) ? '[]' : '{}') : scalar(x)}`)).join('\n');
  }
  if (v && typeof v === 'object') {
    const keys = Object.keys(v);
    if (!keys.length) return '{}';
    return keys
      .map((k) => {
        const x = (v as Record<string, unknown>)[k];
        const key = /^[\w$/.-]+$/.test(k) && !/^\d/.test(k) ? k : JSON.stringify(k);
        if (x && typeof x === 'object' && (Array.isArray(x) ? x.length : Object.keys(x).length)) return `${pad}${key}:\n${toYamlLite(x, pad + '  ')}`;
        return `${pad}${key}: ${x && typeof x === 'object' ? (Array.isArray(x) ? '[]' : '{}') : scalar(x)}`;
      })
      .join('\n');
  }
  return scalar(v);
};
export const _yaml = toYamlLite;

/* ---------------- GraphQL ---------------- */
export const graphql = (m: Model, o: GenOptions): string => {
  let json = false;
  let notes = '';
  const gt = (t: TypeRef): string => {
    switch (t.k) {
      case 'prim':
        if (t.p === 'integer' && (t.wide || t.big)) {
          notes = '# Int in GraphQL is 32-bit; integers larger than that use Float here (or add a custom scalar such as BigInt).\n';
          return 'Float';
        }
        return t.p === 'string' ? 'String' : t.p === 'integer' ? 'Int' : t.p === 'number' ? 'Float' : t.p === 'boolean' ? 'Boolean' : ((json = true), 'JSON');
      case 'object':
        return t.name;
      case 'array':
        return `[${gt(t.of)}]`;
      case 'union':
        json = true;
        return 'JSON';
    }
  };
  const RES = kw('type query mutation subscription fragment on schema scalar enum input interface union directive extend implements');
  const types = m.objects.map((ob) => {
    const ns = uniqueNames(ob.fields.map((f) => ident(fieldName(f.json, o.naming === 'auto' ? 'camel' : o.naming), RES).replace(/^__/, '_')));
    const fields = ob.fields.map((f, i) => `  ${ns[i]}: ${gt(f.type)}${f.optional || f.nullable ? '' : '!'}${f.json !== ns[i] ? ` # "${f.json.replace(/[\r\n]/g, ' ')}"` : ''}`).join('\n');
    return `type ${ob.name} {\n${fields || '  _empty: Boolean'}\n}`;
  });
  const q = m.root.k === 'object' ? `\ntype Query {\n  ${m.root.name.charAt(0).toLowerCase()}${m.root.name.slice(1)}: ${m.root.name}\n}\n` : m.root.k === 'array' ? `\ntype Query {\n  items: ${gt(m.root)}\n}\n` : '';
  return `${notes}${json ? 'scalar JSON\n\n' : ''}${types.join('\n\n')}\n${q}`;
};

/* ---------------- Prisma ---------------- */
export const prisma = (m: Model, o: GenOptions): string => {
  const PRES = kw('model enum type datasource generator');
  const pt = (t: TypeRef): string => {
    switch (t.k) {
      case 'prim':
        return t.p === 'string' ? 'String' : t.p === 'integer' ? (t.wide || t.big ? 'BigInt' : 'Int') : t.p === 'number' ? (t.big ? 'Decimal' : 'Float') : t.p === 'boolean' ? 'Boolean' : 'Json';
      case 'array':
        return t.of.k === 'prim' && t.of.p !== 'any' ? `${pt(t.of)}[]` : 'Json';
      default:
        return 'Json';
    }
  };
  const rootObj: ObjDef | undefined = m.root.k === 'object' ? m.objects[m.objects.length - 1] : m.root.k === 'array' && m.root.of.k === 'object' ? m.objects.find((x) => x.name === (m.root as { of: { name: string } }).of.name) : undefined;
  if (!rootObj) return '// Prisma models need an object or a list of objects.\n';
  const ns = uniqueNames(rootObj.fields.map((f) => ident(fieldName(f.json, o.naming === 'auto' ? 'camel' : o.naming), PRES)));
  const hasId = rootObj.fields.some((f) => f.json === 'id');
  const lines = rootObj.fields.map((f, i) => {
    const t = pt(f.type);
    const opt = (f.optional || f.nullable) && !t.endsWith('[]') ? '?' : '';
    const attrs = [f.json === 'id' ? '@id' : '', f.json !== ns[i] ? `@map(${JSON.stringify(f.json)})` : ''].filter(Boolean).join(' ');
    return `  ${ns[i]} ${t}${f.json === 'id' ? '' : opt}${attrs ? ` ${attrs}` : ''}`;
  });
  const notes = [
    !hasId ? '// The examples have no "id" field; Prisma needs one, so an auto-increment id was added. Change it if your data has another key.' : '',
    rootObj.fields.some((f) => pt(f.type) === 'Json') ? '// Nested objects and lists of objects are Json columns. Split them into related models if you query them often.' : '',
    rootObj.fields.some((f) => pt(f.type).endsWith('[]')) ? '// Lists of plain values (String[], Int[]) need PostgreSQL or CockroachDB.' : '',
  ].filter(Boolean);
  return `${notes.join('\n')}${notes.length ? '\n\n' : ''}model ${rootObj.name} {\n${hasId ? '' : '  id Int @id @default(autoincrement())\n'}${lines.join('\n')}\n}\n`;
};

/* ---------------- SQL ---------------- */
const sqlSchema = (m: Model, o: GenOptions, dialect: 'postgres' | 'mysql'): string => {
  const q = (s: string) => (dialect === 'mysql' ? `\`${s.replace(/`/g, '``')}\`` : `"${s.replace(/"/g, '""')}"`);
  const st = (t: TypeRef): string => {
    if (t.k === 'prim') {
      if (t.p === 'string') return 'TEXT';
      if (t.p === 'integer') return t.big ? (dialect === 'mysql' ? 'DECIMAL(65,0)' : 'NUMERIC') : t.wide ? 'BIGINT' : dialect === 'mysql' ? 'INT' : 'INTEGER';
      if (t.p === 'number') return t.big ? (dialect === 'mysql' ? 'DECIMAL(65,30)' : 'NUMERIC') : dialect === 'mysql' ? 'DOUBLE' : 'DOUBLE PRECISION';
      if (t.p === 'boolean') return 'BOOLEAN';
    }
    return dialect === 'mysql' ? 'JSON' : 'JSONB';
  };
  const tables: string[] = [];
  const rootObj = m.root.k === 'object' ? m.objects[m.objects.length - 1] : m.root.k === 'array' && m.root.of.k === 'object' ? m.objects.find((x) => x.name === (m.root as { of: { name: string } }).of.name) : undefined;
  if (!rootObj) return '-- A table needs an object or a list of objects.\n';
  const tname = fieldName(rootObj.name, 'snake');
  const cols = uniqueNames(rootObj.fields.map((f) => fieldName(f.json, o.naming === 'keep' ? 'keep' : 'snake') || 'col'));
  const lines = rootObj.fields.map((f, i) => `  ${q(cols[i])} ${st(f.type)}${f.optional || f.nullable ? '' : ' NOT NULL'}${f.json === 'id' ? ' PRIMARY KEY' : ''}`);
  const nested = rootObj.fields.filter((f) => st(f.type) === 'JSON' || st(f.type) === 'JSONB').map((f) => f.json);
  tables.push(`CREATE TABLE ${q(tname)} (\n${lines.join(',\n')}\n);`);
  const note = nested.length ? `-- Nested values (${nested.join(', ')}) are stored as ${dialect === 'mysql' ? 'JSON' : 'JSONB'} columns.\n` : '';
  const pk = rootObj.fields.some((f) => f.json === 'id') ? '' : '-- No "id" field in the examples, so no primary key was set.\n';
  return `${note}${pk}${tables.join('\n\n')}\n`;
};
export const postgres = (m: Model, o: GenOptions) => sqlSchema(m, o, 'postgres');
export const mysql = (m: Model, o: GenOptions) => sqlSchema(m, o, 'mysql');
