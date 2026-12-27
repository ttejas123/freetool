/* JSON, JSON Lines, YAML and XML. Numbers keep every digit; nesting is kept. */
import type { Column, Dataset } from '../dataset';
import { LossLog } from '../loss';
import type { WriteOptions, WriteResult } from '../options';
import { Decimal, LocalDate, TimeOfDay, Timestamp, entries, isStruct, jsonText, toBase64, type Struct, type Value } from '../value';
import { nonFinite, recordOf, textOf, utf8 } from './common';

const SAFE = 9007199254740991n;

/** Notes shared by JSON and JSON Lines. */
const jsonNotes = (ds: Dataset, o: WriteOptions, log: LossLog) => {
  const scan = (c: Column) => {
    let big = 0;
    let dates = 0;
    let bin = 0;
    const walk = (v: Value, depth: number) => {
      if (depth > 64 || v === null) return;
      if (typeof v === 'bigint' && (v > SAFE || v < -SAFE)) big++;
      else if (v instanceof Decimal && !v.fitsFloat()) big++;
      else if (v instanceof LocalDate || v instanceof Timestamp || v instanceof TimeOfDay) dates++;
      else if (v instanceof Uint8Array) bin++;
      else if (Array.isArray(v)) v.forEach((x) => walk(x, depth + 1));
      else if (isStruct(v)) for (const [, x] of entries(v)) walk(x, depth + 1);
    };
    c.values.forEach((v) => walk(v, 0));
    if (big && o.bigAsText) log.add('text', c.name, 'Numbers too large for JavaScript written as "text"', undefined, big);
    if (dates) log.add('text', c.name, 'Dates and times written as ISO 8601 text (JSON has no date type)', undefined, dates);
    if (bin) log.add('text', c.name, 'Binary data written as base64 text', undefined, bin);
    const nf = nonFinite(c);
    if (nf) log.add('changed', c.name, 'NaN and Infinity are not allowed in JSON and were written as null', undefined, nf);
  };
  ds.columns.forEach(scan);
};

export const writeJson = (ds: Dataset, o: WriteOptions): WriteResult => {
  const log = new LossLog();
  jsonNotes(ds, o, log);
  const ind = Math.max(0, Math.min(8, o.indent));
  const parts: string[] = [];
  for (let i = 0; i < ds.rows; i++) parts.push((ind ? ' '.repeat(ind) : '') + jsonText(recordOf(ds, i, o.nest), ind, o.bigAsText, 1));
  const text = ds.rows ? (ind ? `[\n${parts.join(',\n')}\n]\n` : `[${parts.join(',')}]`) : '[]';
  return { bytes: utf8(text), rows: ds.rows, losses: log.list() };
};

export const writeJsonl = (ds: Dataset, o: WriteOptions): WriteResult => {
  const log = new LossLog();
  jsonNotes(ds, o, log);
  const lines: string[] = [];
  for (let i = 0; i < ds.rows; i++) lines.push(jsonText(recordOf(ds, i, o.nest), 0, o.bigAsText));
  return { bytes: utf8(lines.join('\n') + (lines.length ? '\n' : '')), rows: ds.rows, losses: log.list() };
};

/* ---------- YAML ---------- */

const PLAIN = /^[A-Za-z_][\w ./@-]*$/;
const RESERVED = /^(true|false|yes|no|on|off|y|n|null|~|-?\.inf|\.nan)$/i;
const NUMBERISH = /^[-+]?(\d[\d_]*(\.\d*)?|\.\d+)([eE][-+]?\d+)?$|^0x[0-9a-f]+$|^0o[0-7]+$/i;
const DATEISH = /^\d{4}-\d{2}-\d{2}/;

const yamlKey = (k: string) => (PLAIN.test(k) && !RESERVED.test(k) && !/[ ]$/.test(k) ? k : JSON.stringify(k));
const yamlString = (s: string) => {
  if (s === '' || !PLAIN.test(s) || RESERVED.test(s) || NUMBERISH.test(s) || DATEISH.test(s) || s.includes(': ') || s.includes(' #') || s.endsWith(' ') || s.endsWith(':')) return JSON.stringify(s);
  return s;
};

const yamlScalar = (v: Value): string => {
  if (v === null) return 'null';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') return Number.isNaN(v) ? '.nan' : v === Infinity ? '.inf' : v === -Infinity ? '-.inf' : Number.isInteger(v) && !Object.is(v, -0) ? String(v) : String(v).includes('.') || /e/.test(String(v)) ? String(v) : `${v}.0`;
  if (typeof v === 'bigint') return String(v);
  if (v instanceof Decimal) {
    const s = v.toString();
    return s.includes('.') ? s : `${s}.0`;
  }
  if (v instanceof LocalDate || v instanceof Timestamp) return v.toString();
  if (v instanceof TimeOfDay) return JSON.stringify(v.toString());
  if (v instanceof Uint8Array) return v.length ? `!!binary ${toBase64(v)}` : '!!binary ""';
  return yamlString(v as string);
};

const yamlOf = (v: Value, indent: number, depth: number): string => {
  const pad = ' '.repeat(indent * depth);
  if (Array.isArray(v)) {
    if (!v.length) return '[]';
    return v
      .map((x) => {
        if ((Array.isArray(x) && x.length) || (isStruct(x) && entries(x).length)) {
          const inner = yamlOf(x, indent, depth + 1);
          return `${pad}- ${inner.trimStart()}`;
        }
        return `${pad}- ${yamlOf(x, indent, depth + 1)}`;
      })
      .join('\n');
  }
  if (isStruct(v)) {
    const e = entries(v);
    if (!e.length) return '{}';
    return e
      .map(([k, x]) => {
        if ((Array.isArray(x) && x.length) || (isStruct(x) && entries(x).length)) return `${pad}${yamlKey(k)}:\n${yamlOf(x, indent, depth + 1)}`;
        return `${pad}${yamlKey(k)}: ${yamlOf(x, indent, depth + 1)}`;
      })
      .join('\n');
  }
  return yamlScalar(v);
};

export const writeYaml = (ds: Dataset, o: WriteOptions): WriteResult => {
  const log = new LossLog();
  const records: Struct[] = [];
  for (let i = 0; i < ds.rows; i++) records.push(recordOf(ds, i, o.nest));
  const text = records.length ? yamlOf(records, 2, 0) + '\n' : '[]\n';
  return { bytes: utf8(text), rows: ds.rows, losses: log.list() };
};

/* ---------- XML ---------- */

// eslint-disable-next-line no-control-regex -- these control characters are exactly what XML 1.0 forbids
const BAD_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
const xmlEsc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const xmlName = (s: string) => {
  let n = s.replace(/[^\w.-]/g, '_');
  if (!/^[A-Za-z_]/.test(n) || /^xml/i.test(n)) n = `_${n}`;
  return n;
};

export const writeXml = (ds: Dataset, o: WriteOptions): WriteResult => {
  const log = new LossLog();
  const ind = Math.max(0, Math.min(8, o.indent));
  const nl = ind ? '\n' : '';
  const clean = (s: string, col: string) => {
    const t = s.replace(BAD_XML, '');
    if (t.length !== s.length) log.add('changed', col, 'Characters XML cannot hold (control characters) were removed', s);
    return xmlEsc(t);
  };
  // column names → element names
  for (const c of ds.columns) if (xmlName(c.name) !== c.name && !c.name.includes('.')) log.add('changed', c.name, `Column name written as <${xmlName(c.name)}> (XML names cannot have spaces or start with a digit)`);
  let nulls = 0;
  const node = (name: string, v: Value, depth: number, col: string): string => {
    const pad = ind ? ' '.repeat(ind * depth) : '';
    const tag = xmlName(name);
    if (v === null) {
      nulls++;
      return `${pad}<${tag}/>`;
    }
    if (Array.isArray(v)) {
      if (!v.length) {
        log.add('changed', col, 'Empty lists written as empty elements, the same as empty cells');
        return `${pad}<${tag}/>`;
      }
      return `${pad}<${tag}>${nl}${v.map((x) => node('item', x, depth + 1, col)).join(nl)}${nl}${pad}</${tag}>`;
    }
    if (isStruct(v)) {
      const e = entries(v);
      if (!e.length) {
        log.add('changed', col, 'Empty objects written as empty elements, the same as empty cells');
        return `${pad}<${tag}/>`;
      }
      return `${pad}<${tag}>${nl}${e.map(([k, x]) => node(k, x, depth + 1, col)).join(nl)}${nl}${pad}</${tag}>`;
    }
    const text = v instanceof Uint8Array ? toBase64(v) : textOf(v, { ...o, decimalSep: '.', dateStyle: 'iso', timeSep: 'T' }, log, col);
    if (v instanceof Uint8Array) log.add('text', col, 'Binary data written as base64 text');
    return `${pad}<${tag}>${clean(text, col)}</${tag}>`;
  };
  const root = xmlName(o.xmlRoot || 'rows');
  const row = xmlName(o.xmlRow || 'row');
  const parts: string[] = [];
  for (let i = 0; i < ds.rows; i++) {
    const rec = recordOf(ds, i, o.nest);
    const pad = ind ? ' '.repeat(ind) : '';
    parts.push(`${pad}<${row}>${nl}${entries(rec)
      .map(([k, x]) => node(k, x, 2, k))
      .join(nl)}${nl}${pad}</${row}>`);
  }
  if (nulls) log.add('changed', undefined, 'Empty cells written as empty elements, the same as empty text', undefined, nulls);
  const text = `<?xml version="1.0" encoding="UTF-8"?>\n<${root}>${nl}${parts.join(nl)}${nl}</${root}>\n`;
  return { bytes: utf8(text), rows: ds.rows, losses: log.list() };
};
