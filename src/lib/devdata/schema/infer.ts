/*
 * JSON Schema from example data. Only what the data shows is written: types, properties, which
 * keys every example has (required), and list item shapes. Formats (email, date-time, uuid…),
 * enums and numeric ranges are guesses, so they are off unless asked for and marked as inferred.
 */
import { isStruct, kindOf, type Value } from '../value';

export type Draft = '2020-12' | '2019-09' | '7' | '4';

export const DRAFT_URI: Record<Draft, string> = {
  '2020-12': 'https://json-schema.org/draft/2020-12/schema',
  '2019-09': 'https://json-schema.org/draft/2019-09/schema',
  '7': 'http://json-schema.org/draft-07/schema#',
  '4': 'http://json-schema.org/draft-04/schema#',
};

export interface InferOptions {
  draft?: Draft;
  title?: string;
  /** Keys present in every example are required. */
  required?: boolean;
  /** additionalProperties: false on objects. */
  closed?: boolean;
  /** Guess string formats from the values (marked in $comment). */
  formats?: boolean;
  /** A list given as the document is a list of examples of one item (root becomes the item). */
  examplesList?: boolean;
  /** Add enums for fields with few distinct short text values (at least this many examples). */
  enums?: boolean;
  /** Add min/max seen for numbers. */
  ranges?: boolean;
}

export type JsonSchema = Record<string, unknown>;

const FORMATS: [string, RegExp][] = [
  ['date-time', /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/],
  ['date', /^\d{4}-\d{2}-\d{2}$/],
  ['time', /^\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})?$/],
  ['email', /^[^\s@]+@[^\s@]+\.[^\s@]+$/],
  ['uuid', /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i],
  ['uri', /^[a-z][a-z\d+.-]*:\/\/\S+$/i],
  ['ipv4', /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/],
];

const typeName = (v: Value): string => {
  const k = kindOf(v);
  return k === 'binary' || k === 'date' ? 'string' : k;
};

export const inferSchema = (doc: Value, o: InferOptions = {}): JsonSchema => {
  const draft = o.draft ?? '2020-12';
  const req = o.required ?? true;
  const merge = (values: Value[]): JsonSchema => {
    const types = new Set<string>();
    const objs: Record<string, Value>[] = [];
    const items: Value[] = [];
    const strings: string[] = [];
    const nums: number[] = [];
    let arrays = 0;
    for (const v of values) {
      const t = typeName(v);
      types.add(t);
      if (t === 'object') objs.push(v as Record<string, Value>);
      else if (t === 'array') {
        arrays++;
        items.push(...(v as Value[]));
      } else if (t === 'string') strings.push(String(v));
      else if (t === 'number' || t === 'integer') nums.push(Number(v));
    }
    // integer and number together are number
    if (types.has('integer') && types.has('number')) types.delete('integer');
    const s: JsonSchema = {};
    const list = [...types];
    if (list.length === 1) s.type = list[0];
    else if (list.length > 1) s.type = list;
    if (objs.length) {
      const keys: string[] = [];
      for (const ob of objs) for (const k of Object.keys(ob)) if (!keys.includes(k)) keys.push(k);
      const props: Record<string, JsonSchema> = Object.create(null);
      for (const k of keys) Object.defineProperty(props, k, { value: merge(objs.filter((ob) => Object.prototype.hasOwnProperty.call(ob, k)).map((ob) => ob[k])), enumerable: true });
      s.properties = props;
      if (req) {
        const r = keys.filter((k) => objs.every((ob) => Object.prototype.hasOwnProperty.call(ob, k)));
        if (r.length) s.required = r;
      }
      if (o.closed) s.additionalProperties = false;
    }
    if (arrays) {
      if (items.length) s.items = merge(items);
      else if (draft === '4' || draft === '7') s.items = {};
    }
    if (strings.length && o.formats) {
      const f = FORMATS.find(([, re]) => strings.every((x) => re.test(x)));
      if (f) {
        s.format = f[0];
        s.$comment = 'format inferred from the examples';
      }
    }
    if (strings.length >= 5 && o.enums) {
      const distinct = [...new Set(strings)];
      if (distinct.length <= Math.max(2, Math.floor(strings.length / 3)) && distinct.length <= 12 && distinct.every((x) => x.length <= 40)) s.enum = distinct.sort();
    }
    if (nums.length && o.ranges) {
      s.minimum = Math.min(...nums);
      s.maximum = Math.max(...nums);
    }
    return s;
  };
  const root = o.examplesList && Array.isArray(doc) ? merge(doc) : merge([doc]);
  const out: JsonSchema = { $schema: DRAFT_URI[draft] };
  if (o.title) out.title = o.title;
  return Object.assign(out, root);
};
