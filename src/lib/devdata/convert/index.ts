/*
 * Conversions between JSON and other formats.
 *
 *   Tree formats keep the document's shape: YAML (yaml), XML (fast-xml-parser), TOML (smol-toml),
 *   MessagePack, BSON and CBOR (the Data Converter's encoders), RSS / Atom (own mapping).
 *   Table formats go through the Data Converter engine (CSV, TSV, Excel, Parquet, SQL, HTML and
 *   Markdown tables), so types, big numbers and every loss are handled the same way there.
 *
 * Each result lists what could not be kept. Nothing is converted silently.
 */
import { DataError, limits } from '@/lib/data/limits';
import { decodeText } from '@/lib/data/encoding';
import { adopt, isStruct, struct, toPlain, type Value } from '../value';
import { parseDocument } from '../json/parse';
import { stringify } from '../json/stringify';
import { parseJsonl, toJsonl } from '../json/jsonl';

export type ConvFormat = 'json' | 'jsonl' | 'yaml' | 'xml' | 'toml' | 'csv' | 'tsv' | 'xlsx' | 'parquet' | 'sql' | 'html' | 'markdown' | 'rss' | 'msgpack' | 'bson' | 'cbor';

export interface ConvFormatInfo {
  id: ConvFormat;
  name: string;
  ext: string;
  mime: string;
  binary: boolean;
  /** Can be read into JSON. */
  read: boolean;
  /** Can be written from JSON. */
  write: boolean;
  /** Monaco language for text output. */
  lang: string;
  /** What JSON → this format may lose (shown before converting). */
  lossy: string | null;
  /** What this format → JSON may lose. */
  lossyIn: string | null;
}

export const CONV_FORMATS: ConvFormatInfo[] = [
  { id: 'json', name: 'JSON', ext: 'json', mime: 'application/json', binary: false, read: true, write: true, lang: 'json', lossy: null, lossyIn: null },
  { id: 'jsonl', name: 'JSON Lines', ext: 'jsonl', mime: 'application/x-ndjson', binary: false, read: true, write: true, lang: 'json', lossy: 'Needs a list: each item becomes one line. A single object becomes one line.', lossyIn: null },
  { id: 'yaml', name: 'YAML', ext: 'yaml', mime: 'application/yaml', binary: false, read: true, write: true, lang: 'yaml', lossy: null, lossyIn: 'Comments, anchors and tags are not kept; anchors are expanded.' },
  { id: 'xml', name: 'XML', ext: 'xml', mime: 'application/xml', binary: false, read: true, write: true, lang: 'xml', lossy: 'XML has no number, true/false or null types: everything becomes text. Lists become repeated elements; an empty list disappears.', lossyIn: 'Attributes become "@name" keys and mixed text "#text". Values are text unless "Detect numbers" is on. Comments and processing instructions are dropped.' },
  { id: 'toml', name: 'TOML', ext: 'toml', mime: 'application/toml', binary: false, read: true, write: true, lang: 'ini', lossy: 'TOML has no null: null values are left out. The top level must be an object (a list is wrapped as "items").', lossyIn: 'Comments are not kept. Dates become ISO text.' },
  { id: 'csv', name: 'CSV', ext: 'csv', mime: 'text/csv', binary: false, read: true, write: true, lang: 'plaintext', lossy: 'A table: nested objects become "a.b" columns or JSON text, and every value becomes text.', lossyIn: 'Numbers, true/false and dates are detected from the text.' },
  { id: 'tsv', name: 'TSV', ext: 'tsv', mime: 'text/tab-separated-values', binary: false, read: true, write: true, lang: 'plaintext', lossy: 'A table: nested objects become "a.b" columns or JSON text, and every value becomes text.', lossyIn: 'Numbers, true/false and dates are detected from the text.' },
  { id: 'xlsx', name: 'Excel', ext: 'xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', binary: true, read: true, write: true, lang: 'plaintext', lossy: 'A sheet: nested values become text. Excel keeps 15 significant digits, so longer numbers are written as text. At most 1,048,576 rows.', lossyIn: 'The first sheet; formulas become their values.' },
  { id: 'parquet', name: 'Parquet', ext: 'parquet', mime: 'application/vnd.apache.parquet', binary: true, read: true, write: true, lang: 'plaintext', lossy: 'Columns of one type each: nested values are stored as JSON text.', lossyIn: null },
  { id: 'sql', name: 'SQL', ext: 'sql', mime: 'application/sql', binary: false, read: true, write: true, lang: 'sql', lossy: 'CREATE TABLE and INSERT statements: nested values become JSON text.', lossyIn: 'INSERT statements of one table are read; other statements are skipped.' },
  { id: 'html', name: 'HTML table', ext: 'html', mime: 'text/html', binary: false, read: true, write: true, lang: 'html', lossy: 'A table: nested values become text.', lossyIn: 'The first <table>; cells are text, numbers are detected.' },
  { id: 'markdown', name: 'Markdown table', ext: 'md', mime: 'text/markdown', binary: false, read: true, write: true, lang: 'markdown', lossy: 'A table: nested values become text.', lossyIn: 'The first table; cells are text, numbers are detected.' },
  { id: 'rss', name: 'RSS / Atom', ext: 'xml', mime: 'application/rss+xml', binary: false, read: true, write: true, lang: 'xml', lossy: 'An RSS 2.0 feed from a list of items: title, link, description, pubDate, guid, author and category are used; other fields are left out.', lossyIn: 'Feed and item fields become keys; namespaced extensions keep their prefix.' },
  { id: 'msgpack', name: 'MessagePack', ext: 'msgpack', mime: 'application/vnd.msgpack', binary: true, read: true, write: true, lang: 'plaintext', lossy: 'Long decimals become text (MessagePack has no decimal type).', lossyIn: null },
  { id: 'bson', name: 'BSON', ext: 'bson', mime: 'application/bson', binary: true, read: true, write: true, lang: 'plaintext', lossy: 'The top level must be an object (a list becomes one document per item). Integers past 64 bits and decimals past 34 digits become text.', lossyIn: 'ObjectIds become hex text, dates ISO text, Long values exact integers.' },
  { id: 'cbor', name: 'CBOR', ext: 'cbor', mime: 'application/cbor', binary: true, read: true, write: true, lang: 'plaintext', lossy: null, lossyIn: 'Unknown tags keep their content and are noted.' },
];

export const convInfo = (id: ConvFormat) => CONV_FORMATS.find((f) => f.id === id)!;

export interface ConvertOptions {
  indent?: number;
  /** XML in: turn "12" and "true" into numbers and yes/no. */
  xmlTypes?: boolean;
  xmlRoot?: string;
  xmlItem?: string;
  /** CSV out: flatten nested objects into "a.b" columns (else JSON text). */
  flatten?: boolean;
  delimiter?: string;
  /** Prefix cells starting with = + - @ so spreadsheets do not run them (CSV injection). */
  formulaGuard?: boolean;
  table?: string;
  dialect?: 'postgres' | 'mysql' | 'sqlite';
  feedTitle?: string;
  feedLink?: string;
}

export interface ConvertOut {
  text?: string;
  bytes?: Uint8Array;
  notes: string[];
  rows?: number;
}

const XML_DANGER = /<!ENTITY|<!DOCTYPE[^>]*\[/i;

/* ---------------- JSON → format ---------------- */

const toBytesView = (t: string) => new TextEncoder().encode(t);

export const fromJson = async (v: Value, to: ConvFormat, o: ConvertOptions = {}): Promise<ConvertOut> => {
  const notes: string[] = [];
  const indent = o.indent ?? 2;
  switch (to) {
    case 'json':
      return { text: stringify(v, { indent }), notes };
    case 'jsonl': {
      if (!Array.isArray(v)) notes.push('The document is not a list, so it was written as one line.');
      return { text: toJsonl(Array.isArray(v) ? v : [v]), notes };
    }
    case 'yaml': {
      const { stringify: y } = await import('yaml');
      return { text: y(toYamlValue(v), { indent: Math.max(2, indent), lineWidth: 0, aliasDuplicateObjects: false }), notes };
    }
    case 'xml': {
      const hasEmptyList = (x: Value): boolean => (Array.isArray(x) ? !x.length || x.some(hasEmptyList) : isStruct(x) ? Object.values(x).some(hasEmptyList) : false);
      const { XMLBuilder } = await import('fast-xml-parser');
      const root = o.xmlRoot || 'root';
      const item = o.xmlItem || 'item';
      const fixKeys = (x: Value): unknown => {
        if (Array.isArray(x)) return x.map(fixKeys);
        if (isStruct(x)) {
          const out: Record<string, unknown> = {};
          for (const k of Object.keys(x)) {
            const name = k.startsWith('@_') || k === '#text' ? k : xmlName(k);
            if (name !== k) notes.push(`The key "${k}" is not a valid XML name; written as <${name}>.`);
            Object.defineProperty(out, name, { value: fixKeys(x[k]), enumerable: true, writable: true, configurable: true });
          }
          return out;
        }
        return typeof x === 'bigint' ? x.toString() : x === null ? '' : toPlain(x, { big: 'string' });
      };
      let body = fixKeys(v);
      if (Array.isArray(body)) body = { [item]: body };
      else if (!body || typeof body !== 'object') body = { '#text': body };
      if (hasEmptyList(v)) notes.push('Empty lists have no XML form and were left out.');
      if (hasNull(v)) notes.push('null values were written as empty elements.');
      const b = new XMLBuilder({ ignoreAttributes: false, attributeNamePrefix: '@_', textNodeName: '#text', format: indent > 0, indentBy: ' '.repeat(indent || 2), suppressEmptyNode: false, processEntities: true });
      return { text: `<?xml version="1.0" encoding="UTF-8"?>\n${b.build({ [xmlName(root)]: body })}`.trimEnd() + '\n', notes: [...new Set(notes)].slice(0, 20) };
    }
    case 'toml': {
      const { stringify: t } = await import('smol-toml');
      let nulls = 0;
      const strip = (x: Value): unknown => {
        if (Array.isArray(x)) return x.filter((y) => (y === null ? (nulls++, false) : true)).map(strip);
        if (isStruct(x)) {
          const out: Record<string, unknown> = {};
          for (const k of Object.keys(x)) {
            if (x[k] === null) nulls++;
            else Object.defineProperty(out, k, { value: strip(x[k]), enumerable: true, writable: true, configurable: true });
          }
          return out;
        }
        if (typeof x === 'bigint') return x >= -(2n ** 63n) && x < 2n ** 63n ? x : (notes.push('Integers past 64 bits were written as text.'), x.toString());
        return toPlain(x, { big: 'string' });
      };
      let body = strip(v);
      if (Array.isArray(body) || !body || typeof body !== 'object') {
        body = { items: body };
        notes.push('TOML needs an object at the top, so the document was wrapped as "items".');
      }
      if (nulls) notes.push(`${nulls} null ${nulls === 1 ? 'value was' : 'values were'} left out (TOML has no null).`);
      try {
        return { text: t(body as Record<string, unknown>) + '\n', notes };
      } catch (e) {
        throw new DataError(`This cannot be written as TOML: ${(e as Error).message}`);
      }
    }
    case 'rss':
      return { text: toRss(v, o, notes), notes };
    case 'msgpack': {
      const { encodeMsgpackValue } = await import('@/lib/data/writers/binfmt');
      const r = await encodeMsgpackValue(v);
      return { bytes: r.bytes, notes: r.losses.map((l) => `${l.message} (${l.count}×)`) };
    }
    case 'cbor': {
      const { encodeCborValue } = await import('@/lib/data/writers/binfmt');
      return { bytes: encodeCborValue(v), notes };
    }
    case 'bson': {
      const { encodeBsonDoc } = await import('@/lib/data/writers/binfmt');
      const docs: Value[] = Array.isArray(v) ? v : [v];
      const parts: Uint8Array[] = [];
      const ln: string[] = [];
      for (const d of docs) {
        if (!isStruct(d)) throw new DataError('BSON stores objects. This document (or one of its items) is not an object.');
        const r = await encodeBsonDoc(d);
        parts.push(r.bytes);
        ln.push(...r.losses.map((l) => l.message));
      }
      if (Array.isArray(v)) notes.push(`Written as ${docs.length} BSON documents one after another (as mongodump does).`);
      const out = new Uint8Array(parts.reduce((s, x) => s + x.length, 0));
      let p = 0;
      for (const x of parts) out.set(x, (p += x.length) - x.length);
      return { bytes: out, notes: [...notes, ...new Set(ln)] };
    }
    default:
      return tableOut(v, to, o);
  }
};

const hasNull = (v: Value): boolean => v === null || (Array.isArray(v) ? v.some(hasNull) : isStruct(v) ? Object.keys(v).some((k) => hasNull(v[k])) : false);

const xmlName = (k: string) => {
  let n = k.replace(/[^\w.-]/g, '_');
  if (!/^[A-Za-z_]/.test(n)) n = `_${n}`;
  if (/^xml/i.test(n)) n = `_${n}`;
  return n;
};

/** Values for the YAML writer: big numbers as YAML numbers with every digit. */
const toYamlValue = (v: Value): unknown => {
  if (Array.isArray(v)) return v.map(toYamlValue);
  if (isStruct(v)) {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v)) Object.defineProperty(out, k, { value: toYamlValue(v[k]), enumerable: true, writable: true, configurable: true });
    return out;
  }
  if (typeof v === 'bigint') return v;
  return toPlain(v, { big: 'number' });
};

/* ---------------- tables through the Data Converter ---------------- */

const DATA_ID: Partial<Record<ConvFormat, import('@/lib/data/formats').FormatId>> = { csv: 'csv', tsv: 'tsv', xlsx: 'xlsx', parquet: 'parquet', sql: 'sql', html: 'html', markdown: 'markdown' };

const tableOut = async (v: Value, to: ConvFormat, o: ConvertOptions): Promise<ConvertOut> => {
  const id = DATA_ID[to];
  if (!id) throw new DataError(`${convInfo(to).name} cannot be written.`);
  const [{ readData, writeData }, { defaultRead, defaultWrite }] = await Promise.all([import('@/lib/data/io'), import('@/lib/data/options')]);
  const json = stringify(v, { indent: 0 });
  const read = await readData(toBytesView(json), 'data.json', { ...defaultRead(), types: { on: false, dates: false } }, limits());
  let ds = read.dataset;
  if (o.flatten !== false && (to === 'csv' || to === 'tsv' || to === 'xlsx' || to === 'markdown' || to === 'html')) {
    const { flatten } = await import('@/lib/data/transform');
    ds = flatten(ds);
  }
  const w = await writeData(ds, id, {
    ...defaultWrite(),
    formulaGuard: o.formulaGuard ?? true,
    delimiter: o.delimiter ?? ',',
    table: o.table || 'data',
    dialect: o.dialect ?? 'postgres',
    indent: o.indent ?? 2,
  });
  const notes = w.losses.map((l) => `${l.column ? `${l.column}: ` : ''}${l.message}${l.count > 1 ? ` (${l.count.toLocaleString('en')}×)` : ''}`);
  if (read.dataset.meta.warnings.length) notes.push(...read.dataset.meta.warnings);
  const binary = convInfo(to).binary;
  return binary ? { bytes: w.bytes, notes, rows: w.rows } : { text: new TextDecoder().decode(w.bytes), notes, rows: w.rows };
};

/* ---------------- format → JSON ---------------- */

export interface ToJsonResult {
  value: Value;
  notes: string[];
}

export const toJson = async (input: string | Uint8Array, from: ConvFormat, o: ConvertOptions = {}): Promise<ToJsonResult> => {
  const l = limits();
  const text = () => (typeof input === 'string' ? input : decodeText(input).text);
  const bytes = () => (typeof input === 'string' ? toBytesView(input) : input);
  const notes: string[] = [];
  switch (from) {
    case 'json': {
      const r = parseDocument(text(), { mode: 'json5' });
      if (!r.ok) throw new DataError(r.error!.message, r.error!.line, r.error!.column);
      return { value: r.value!, notes };
    }
    case 'jsonl': {
      const r = parseJsonl(text());
      if (r.errors.length) notes.push(`${r.errors.length} lines could not be read (first: line ${r.errors[0].lineNo}, ${r.errors[0].message}).`);
      return { value: r.values, notes };
    }
    case 'yaml': {
      const { parseAllDocuments } = await import('yaml');
      const docs = parseAllDocuments(text(), { uniqueKeys: true, intAsBigInt: true, prettyErrors: true });
      const arr = Array.isArray(docs) ? docs : [docs];
      const errs = arr.flatMap((d) => d.errors);
      if (errs.length) {
        const e = errs[0];
        throw new DataError(e.message.split('\n')[0], e.linePos?.[0].line, e.linePos?.[0].col);
      }
      const values = arr.map((d) => adopt(fixBig(d.toJS({ maxAliasCount: 1000 })), l.depth));
      if (values.length > 1) notes.push(`${values.length} YAML documents became a list.`);
      return { value: values.length === 1 ? values[0] : values, notes };
    }
    case 'xml': {
      const t = text();
      if (XML_DANGER.test(t)) throw new DataError('This XML declares entities in a DOCTYPE. They are refused, because they can read files or expand without limit (XXE, "billion laughs"). Remove the DOCTYPE to convert it.');
      const { XMLParser, XMLValidator } = await import('fast-xml-parser');
      const ok = XMLValidator.validate(t);
      if (ok !== true) throw new DataError(ok.err.msg, ok.err.line, ok.err.col);
      const p = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', textNodeName: '#text', parseTagValue: !!o.xmlTypes, parseAttributeValue: !!o.xmlTypes, ignoreDeclaration: true, ignorePiTags: true, processEntities: true, htmlEntities: false, trimValues: true, numberParseOptions: { hex: false, leadingZeros: false, skipLike: /^[+-]?\d{16,}/ } });
      return { value: adopt(p.parse(t), l.depth), notes };
    }
    case 'toml': {
      const { parseTomlValue } = await import('@/lib/data/readers/binfmt');
      return { value: await parseTomlValue(text(), l.depth), notes };
    }
    case 'rss':
      return { value: await fromRss(text()), notes };
    case 'msgpack': {
      const { decodeMsgpackValues } = await import('@/lib/data/readers/binfmt');
      const items = await decodeMsgpackValues(bytes(), l.depth);
      if (!items.length) throw new DataError('This MessagePack data is empty.');
      if (items.length > 1) notes.push(`${items.length} MessagePack values became a list.`);
      return { value: items.length === 1 ? items[0] : items, notes };
    }
    case 'cbor': {
      const { decodeCbor } = await import('@/lib/data/readers/binfmt');
      const r = decodeCbor(bytes(), l.depth);
      if (!r.items.length) throw new DataError('This CBOR data is empty.');
      return { value: r.items.length === 1 ? r.items[0] : r.items, notes: [...notes, ...r.notes] };
    }
    case 'bson': {
      const { decodeBsonDocs } = await import('@/lib/data/readers/binfmt');
      const docs = await decodeBsonDocs(bytes(), l.depth);
      if (!docs.length) throw new DataError('This BSON data is empty.');
      return { value: docs.length === 1 ? docs[0] : docs, notes };
    }
    case 'html':
    case 'markdown': {
      const { readHtmlTable, readMarkdownTable } = await import('./tables');
      return { value: from === 'html' ? await readHtmlTable(text()) : readMarkdownTable(text()), notes };
    }
    default: {
      const id = DATA_ID[from];
      if (!id) throw new DataError(`${convInfo(from).name} cannot be read.`);
      const [{ readData, writeData }, { defaultRead, defaultWrite }] = await Promise.all([import('@/lib/data/io'), import('@/lib/data/options')]);
      const r = await readData(bytes(), `data.${convInfo(from).ext}`, { ...defaultRead(), format: id }, l);
      const w = await writeData(r.dataset, 'json', { ...defaultWrite(), indent: 0 });
      const p = parseDocument(new TextDecoder().decode(w.bytes));
      if (!p.ok) throw new DataError('The table could not be turned into JSON.');
      notes.push(...r.dataset.meta.warnings);
      return { value: p.value!, notes };
    }
  }
};

/** yaml with intAsBigInt gives bigint for every integer; small ones become numbers again. */
const fixBig = (x: unknown): unknown => {
  if (typeof x === 'bigint') return Number.isSafeInteger(Number(x)) ? Number(x) : x;
  if (Array.isArray(x)) return x.map(fixBig);
  if (x instanceof Map) return new Map([...x].map(([k, v]) => [k, fixBig(v)]));
  if (x && typeof x === 'object' && !(x instanceof Date) && !(x instanceof Uint8Array)) {
    const o: Record<string, unknown> = Object.create(null);
    for (const k of Object.keys(x)) o[k] = fixBig((x as Record<string, unknown>)[k]);
    return o;
  }
  return x;
};

/* ---------------- RSS / Atom ---------------- */

const fromRss = async (t: string): Promise<Value> => {
  if (XML_DANGER.test(t)) throw new DataError('This feed declares entities in a DOCTYPE, which are refused for safety.');
  const { XMLParser } = await import('fast-xml-parser');
  const p = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', textNodeName: '#text', parseTagValue: false, processEntities: true, htmlEntities: true, isArray: (name) => name === 'item' || name === 'entry' || name === 'category' });
  const doc = p.parse(t) as Record<string, any>;
  const out = struct();
  if (doc.rss?.channel) {
    const ch = doc.rss.channel;
    for (const k of Object.keys(ch)) if (k !== 'item') out[k] = adopt(ch[k]);
    out.items = adopt(ch.item ?? []);
    return out;
  }
  if (doc.feed) {
    const f = doc.feed;
    for (const k of Object.keys(f)) if (k !== 'entry' && !k.startsWith('@_')) out[k] = adopt(f[k]);
    out.items = adopt(
      (f.entry ?? []).map((e: Record<string, any>) => {
        const link = Array.isArray(e.link) ? e.link.find((x: any) => !x['@_rel'] || x['@_rel'] === 'alternate')?.['@_href'] : e.link?.['@_href'];
        return { ...e, link: link ?? e.link };
      }),
    );
    return out;
  }
  if (doc['rdf:RDF']) {
    const r = doc['rdf:RDF'];
    out.channel = adopt(r.channel);
    out.items = adopt(r.item ?? []);
    return out;
  }
  throw new DataError('This is not an RSS or Atom feed (no <rss>, <feed> or <rdf:RDF>).');
};

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const toRss = (v: Value, o: ConvertOptions, notes: string[]): string => {
  let items: Value[] = [];
  let title = o.feedTitle || 'Feed';
  let link = o.feedLink || 'https://example.com/';
  let description = '';
  if (Array.isArray(v)) items = v;
  else if (isStruct(v)) {
    const list = ['items', 'item', 'entries', 'posts', 'articles'].map((k) => v[k]).find(Array.isArray);
    if (!list) throw new DataError('RSS needs a list of items (or an object with "items").');
    items = list;
    if (typeof v.title === 'string') title = v.title;
    if (typeof v.link === 'string') link = v.link;
    if (typeof v.description === 'string') description = v.description;
  } else throw new DataError('RSS needs a list of items.');
  const KNOWN = ['title', 'link', 'description', 'pubDate', 'guid', 'author', 'category', 'comments'];
  const dropped = new Set<string>();
  const body = items
    .map((it) => {
      if (!isStruct(it)) return '';
      const get = (...ks: string[]) => {
        for (const k of ks) {
          const x = it[k];
          if (typeof x === 'string' || typeof x === 'number') return String(x);
        }
        return '';
      };
      for (const k of Object.keys(it)) if (!KNOWN.includes(k) && !['url', 'summary', 'content', 'date', 'published', 'id', 'name'].includes(k)) dropped.add(k);
      const parts = [
        ['title', get('title', 'name')],
        ['link', get('link', 'url')],
        ['description', get('description', 'summary', 'content')],
        ['pubDate', (() => {
          const d = get('pubDate', 'date', 'published');
          const t = Date.parse(d);
          return d && !Number.isNaN(t) ? new Date(t).toUTCString() : d;
        })()],
        ['guid', get('guid', 'id')],
        ['author', get('author')],
        ['category', get('category')],
      ].filter(([, x]) => x);
      return `    <item>\n${parts.map(([k, x]) => `      <${k}>${esc(x)}</${k}>`).join('\n')}\n    </item>`;
    })
    .filter(Boolean)
    .join('\n');
  if (dropped.size) notes.push(`Fields RSS has no place for were left out: ${[...dropped].slice(0, 10).join(', ')}.`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0">\n  <channel>\n    <title>${esc(title)}</title>\n    <link>${esc(link)}</link>\n    <description>${esc(description || title)}</description>\n${body}\n  </channel>\n</rss>\n`;
};

/** Format of an uploaded file by extension. */
export const convFormatFromName = (name: string): ConvFormat | null => {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  const map: Record<string, ConvFormat> = { json: 'json', json5: 'json', jsonc: 'json', jsonl: 'jsonl', ndjson: 'jsonl', yaml: 'yaml', yml: 'yaml', xml: 'xml', rss: 'rss', atom: 'rss', toml: 'toml', csv: 'csv', tsv: 'tsv', tab: 'tsv', xlsx: 'xlsx', xls: 'xlsx', parquet: 'parquet', sql: 'sql', html: 'html', htm: 'html', md: 'markdown', markdown: 'markdown', msgpack: 'msgpack', mpk: 'msgpack', bson: 'bson', cbor: 'cbor' };
  return map[ext] ?? null;
};
