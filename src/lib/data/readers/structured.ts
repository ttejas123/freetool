/* JSON, JSON Lines, YAML and XML readers. */
import yaml from 'js-yaml';
import { XMLParser } from 'fast-xml-parser';
import type { Dataset } from '../dataset';
import { DataError, checkCells, type Limits } from '../limits';
import { parseJson } from '../json';
import type { ReadOptions } from '../options';
import { Decimal, entries, fromBase64, isStruct, struct, type Struct, type Value } from '../value';
import { findRecords, recordsToDataset } from './tree';

const datesOnly = (o: ReadOptions) => ({ ...o.types, datesOnly: true });
const check = (ds: Dataset, l: Limits) => {
  checkCells(ds.rows, ds.columns.length, l);
  return ds;
};

/* ---------- JSON ---------- */

export const readJson = (text: string, o: ReadOptions, l: Limits): Dataset => {
  const doc = parseJson(text.replace(/^\uFEFF/, ''), { depth: l.depth });
  return check(recordsToDataset(doc, o.recordPath, 'json', datesOnly(o)), l);
};

export const readJsonl = (text: string, o: ReadOptions, l: Limits): Dataset => {
  const lines = text.replace(/^\uFEFF/, '').split('\n');
  const records: Value[] = [];
  const bad: number[] = [];
  let firstError = '';
  lines.forEach((line, i) => {
    const t = line.trim();
    if (!t) return;
    try {
      records.push(parseJson(t, { depth: l.depth }));
    } catch (e) {
      bad.push(i + 1);
      firstError ||= (e as Error).message.replace(/ \(line 1, /, ' (');
    }
  });
  if (!records.length && bad.length) throw new DataError(`No line is valid JSON. Line ${bad[0]}: ${firstError}`);
  const ds = recordsToDataset(records, o.recordPath ? o.recordPath : '', 'jsonl', datesOnly(o));
  if (bad.length) ds.meta.warnings.push(`${bad.length} line${bad.length === 1 ? ' was' : 's were'} skipped because ${bad.length === 1 ? 'it is' : 'they are'} not valid JSON (first: line ${bad[0]}, ${firstError}).`);
  return check(ds, l);
};

/* ---------- YAML ---------- */

const intType = new yaml.Type('tag:yaml.org,2002:int', {
  kind: 'scalar',
  resolve: (d: string | null) => d !== null && /^(?:[-+]?(?:0|[1-9][0-9_]*)|0x[0-9a-fA-F_]+|0o[0-7_]+)$/.test(d),
  construct: (d: string) => {
    const s = d.replace(/_/g, '');
    const neg = s.startsWith('-');
    const big = BigInt(neg || s.startsWith('+') ? s.slice(1) : s);
    const v = neg ? -big : big;
    return v >= -9007199254740991n && v <= 9007199254740991n ? Number(v) : v;
  },
  predicate: (x: unknown) => typeof x === 'bigint' || (typeof x === 'number' && Number.isInteger(x)),
  represent: (x: unknown) => String(x),
});
const floatType = new yaml.Type('tag:yaml.org,2002:float', {
  kind: 'scalar',
  resolve: (d: string | null) => d !== null && (/^[-+]?(?:\.[0-9]+|[0-9][0-9_]*(?:\.[0-9_]*)?)(?:[eE][-+]?[0-9]+)?$/.test(d) || /^[-+]?\.(?:inf|Inf|INF)$|^\.(?:nan|NaN|NAN)$/.test(d)),
  construct: (d: string) => {
    if (/inf$/i.test(d)) return d.startsWith('-') ? -Infinity : Infinity;
    if (/nan$/i.test(d)) return NaN;
    const dec = Decimal.parse(d.replace(/_/g, ''));
    if (!dec) return Number(d);
    return dec.fitsFloat() ? dec.toNumber() : dec;
  },
  predicate: (x: unknown) => x instanceof Decimal || typeof x === 'number',
  represent: (x: unknown) => String(x),
});
// YAML 1.2 JSON-like core: null, booleans, exact integers and floats; dates stay text (typed later)
// js-yaml's own binary type turns an empty value into three zero bytes; this one does not
const binaryType = new yaml.Type('tag:yaml.org,2002:binary', {
  kind: 'scalar',
  resolve: (d: string | null) => d === null || fromBase64(d) !== null,
  construct: (d: string | null) => fromBase64(d ?? '') ?? new Uint8Array(0),
  instanceOf: Uint8Array,
});
// js-yaml exports its types at run time; @types/js-yaml does not declare them
const yamlTypes = (yaml as unknown as { types: Record<'null' | 'bool', InstanceType<typeof yaml.Type>> }).types;
const SCHEMA = yaml.FAILSAFE_SCHEMA.extend({ implicit: [yamlTypes.null, yamlTypes.bool, intType, floatType], explicit: [binaryType] });

/** js-yaml objects → null-prototype structs. */
const adoptYaml = (v: unknown, depth: number, max: number): Value => {
  if (depth > max) throw new DataError(`Nested more than ${max} levels deep`);
  if (v === null || v === undefined) return null;
  if (typeof v === 'string' || typeof v === 'boolean' || typeof v === 'number' || typeof v === 'bigint' || v instanceof Decimal || v instanceof Uint8Array) return v as Value;
  if (Array.isArray(v)) return v.map((x) => adoptYaml(x, depth + 1, max));
  if (v instanceof Date) return v.toISOString();
  const o = struct();
  for (const k of Object.keys(v as object)) o[k] = adoptYaml((v as Record<string, unknown>)[k], depth + 1, max);
  return o;
};

export const readYaml = (text: string, o: ReadOptions, l: Limits): Dataset => {
  let docs: unknown[];
  try {
    docs = yaml.loadAll(text.replace(/^\uFEFF/, ''), undefined, { schema: SCHEMA, json: false });
  } catch (e) {
    const err = e as { reason?: string; mark?: { line: number; column: number }; message: string };
    throw new DataError(`This YAML has a mistake: ${err.reason ?? err.message}`, err.mark ? err.mark.line + 1 : undefined, err.mark ? err.mark.column + 1 : undefined);
  }
  const values = docs.map((d) => adoptYaml(d, 0, l.depth));
  const doc: Value = values.length === 1 ? values[0] : values;
  const ds = recordsToDataset(doc, o.recordPath, 'yaml', datesOnly(o));
  if (values.length > 1) ds.meta.details.push({ label: 'Documents', value: String(values.length) });
  return check(ds, l);
};

/* ---------- XML ---------- */

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
/** The five XML entities and numeric references; anything else stays as written. */
const decodeXml = (s: string) =>
  s.indexOf('&') < 0
    ? s
    : s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (m, e: string) => {
        if (e[0] !== '#') return ENT[e];
        const cp = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
      });

/** Attributes "@id" lose their "@" unless an element has the same name. */
const tidy = (v: unknown, depth: number): Value => {
  if (depth > 100) return null;
  if (v === null || v === undefined) return null;
  if (typeof v === 'string') return decodeXml(v);
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return v.map((x) => tidy(x, depth + 1));
  const src = v as Record<string, unknown>;
  // whitespace between child elements is layout, not data
  const keys = Object.keys(src).filter((k) => !(k === '#text' && typeof src[k] === 'string' && !(src[k] as string).trim() && Object.keys(src).length > 1));
  // an element with only text
  if (keys.length === 1 && keys[0] === '#text') return tidy(src['#text'], depth + 1);
  // <tags><item>a</item><item>b</item></tags> is a list
  if (keys.length === 1 && keys[0] === 'item') {
    const items = src.item;
    return (Array.isArray(items) ? items : [items]).map((x) => tidy(x, depth + 1));
  }
  const o: Struct = struct();
  for (const k of keys) {
    let name = k;
    if (k.startsWith('@') && !keys.includes(k.slice(1))) name = k.slice(1);
    else if (k === '#text') name = 'text';
    o[name] = tidy(src[k], depth + 1);
  }
  return o;
};

export const readXml = (text: string, o: ReadOptions, l: Limits): Dataset => {
  const body = text.replace(/^\uFEFF/, '');
  // entity declarations are never expanded (billion laughs, external entities)
  if (/<!DOCTYPE[^>]*\[[\s\S]*?<!ENTITY/i.test(body.slice(0, 1_000_000)) || /<!ENTITY/i.test(body.slice(0, 1_000_000))) {
    throw new DataError('This XML declares its own entities (<!ENTITY>). They are not read, for safety. Remove the DOCTYPE section and try again.');
  }
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@',
    textNodeName: '#text',
    parseTagValue: false,
    parseAttributeValue: false,
    processEntities: false,
    htmlEntities: false,
    ignoreDeclaration: true,
    ignorePiTags: true,
    trimValues: false,
    commentPropName: false,
    maxNestedTags: l.depth,
  });
  let raw: unknown;
  try {
    raw = parser.parse(body, true);
  } catch (e) {
    const m = /Line\s*:?\s*(\d+)/i.exec((e as Error).message);
    const bad = /"(__proto__|constructor|prototype)" is a reserved/.exec((e as Error).message);
    if (bad) throw new DataError(`This XML uses the name "${bad[1]}", which is refused because it can be used to attack the page. Rename that element or attribute and try again.`);
    throw new DataError(`This XML has a mistake: ${(e as Error).message.replace(/\s*Line.*$/is, '')}`, m ? Number(m[1]) : undefined);
  }
  const doc = tidy(raw, 0);
  // the records are the repeated element (auto) or the one at the path
  let path = o.recordPath.trim().replace(/\//g, '.');
  if (!path && isStruct(doc)) {
    const top = entries(doc);
    if (top.length === 1 && isStruct(top[0][1])) {
      const inner = entries(top[0][1] as Struct).find(([, x]) => Array.isArray(x));
      if (inner) path = `${top[0][0]}.${inner[0]}`;
    }
  }
  if (!path) path = findRecords(doc, '').at;
  const ds = recordsToDataset(doc, path, 'xml', { ...o.types, emptyIsNull: true });
  return check(ds, l);
};
