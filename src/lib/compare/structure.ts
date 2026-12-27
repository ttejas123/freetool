/*
 * Structured comparison for JSON, YAML, XML, TOML and .env files. Each side is parsed safely into
 * the same value tree, then compared by meaning with lib/devdata/compare (JSON Studio's engine):
 * keys by name, lists by position, by a key field or ignoring order, paths to ignore, numeric
 * tolerance. Null, missing, "", 0 and false stay different. Line numbers are kept for every path so
 * the page can jump to the change.
 *
 * Safety: XML entity declarations are refused (no XXE, no expansion), YAML aliases are capped and
 * only the core schema is used (no custom constructors), and nesting depth is limited.
 */
import { diffValues, makePatch, makeMergePatch, mergePatchLimits, type Change, type ArrayMode, type PatchOp } from '@/lib/devdata/compare/diff';
import { parseDocument } from '@/lib/devdata/json/parse';
import { parsePointer, toJsPath } from '@/lib/devdata/json/pointer';
import { adopt, isStruct, kindOf, preview, struct, type Value } from '@/lib/devdata/value';
import { tokenizeXml } from '@/lib/devdata/xml';
import { CompareError } from './rules';

export type StructFormat = 'json' | 'yaml' | 'xml' | 'toml' | 'env';

export class ParseFailure extends CompareError {
  constructor(
    message: string,
    public line: number,
    public column: number,
    public side?: 'left' | 'right',
  ) {
    super(message);
  }
}

export interface Parsed {
  value: Value;
  /** JSON Pointer → 1-based line where the value starts. */
  lines: Map<string, number>;
  warnings: string[];
  /** YAML documents in the file. */
  docs?: number;
}

const MAX_DEPTH = 256;

/** Offsets where each line starts, for binary-search line lookups (one scan per text). */
const lineStarts = (text: string) => {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) starts.push(i + 1);
  return starts;
};
const lineAt = (starts: number[], off: number) => {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= off) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
};

/* ---------------- JSON ---------------- */

const parseJson = (text: string): Parsed => {
  const r = parseDocument(text, { mode: 'jsonc', positions: true, maxDepth: MAX_DEPTH });
  if (!r.ok || r.value === undefined) {
    const e = r.error;
    throw new ParseFailure(e ? e.message : 'This is not valid JSON.', e?.line ?? 1, e?.column ?? 1);
  }
  const lines = new Map<string, number>();
  const starts = lineStarts(text);
  for (const [ptr, pos] of r.positions ?? []) lines.set(ptr, lineAt(starts, pos.key ?? pos.value));
  const warnings = r.duplicates.map((d) => `Key "${d.key}" appears twice at ${d.pointer || 'the top level'}; the last value is used`);
  return { value: r.value, lines, warnings };
};

/* ---------------- YAML ---------------- */

type YNode = { range?: [number, number, number]; items?: YNode[]; key?: YNode; value?: YNode | null; toString?: () => string } | null;

const yamlLines = (node: YNode, ptr: string, text: string, out: Map<string, number>, starts: number[], depth = 0) => {
  if (!node || depth > MAX_DEPTH) return;
  const lineOf = (off: number) => lineAt(starts, off);
  if (node.range && !out.has(ptr)) out.set(ptr, lineOf(node.range[0]));
  if (!node.items) return;
  node.items.forEach((it, i) => {
    if (it && 'key' in it && it.key !== undefined) {
      const k = String((it.key as { value?: unknown })?.value ?? it.key?.toString?.() ?? '');
      const child = `${ptr}/${k.replace(/~/g, '~0').replace(/\//g, '~1')}`;
      if (it.key?.range) out.set(child, lineOf(it.key.range[0]));
      yamlLines(it.value ?? null, child, text, out, starts, depth + 1);
    } else yamlLines(it, `${ptr}/${i}`, text, out, starts, depth + 1);
  });
};

const parseYaml = async (text: string): Promise<Parsed> => {
  const { parseAllDocuments } = await import('yaml');
  const all = parseAllDocuments(text, { uniqueKeys: true, strict: true });
  const docs = (Array.isArray(all) ? all : [all]).filter((d) => d.contents !== null || d.errors.length);
  for (const d of docs) {
    const e = d.errors[0];
    if (e) throw new ParseFailure(e.message.split('\n')[0], e.linePos?.[0].line ?? 1, e.linePos?.[0].col ?? 1);
  }
  const values = docs.map((d) => adopt(d.toJS({ maxAliasCount: 100 }), MAX_DEPTH));
  const starts = lineStarts(text);
  const lines = new Map<string, number>();
  const warnings = docs.flatMap((d) => d.warnings.map((w) => w.message.split('\n')[0]));
  if (values.length <= 1) {
    if (docs[0]) yamlLines(docs[0].contents as YNode, '', text, lines, starts);
    return { value: values[0] ?? null, lines, warnings, docs: values.length };
  }
  docs.forEach((d, i) => yamlLines(d.contents as YNode, `/${i}`, text, lines, starts));
  return { value: values, lines, warnings, docs: values.length };
};

/* ---------------- XML ---------------- */

export interface XmlOptions {
  /** Compare elements by namespace URI and local name, not by the prefix written. */
  namespaces?: boolean;
  /** Trim spaces around text (on by default). */
  trimText?: boolean;
}

const decodeXml = (s: string) =>
  s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(lt|gt|amp|quot|apos));/gi, (m, hex: string, dec: string, name: string) => {
    if (hex) return String.fromCodePoint(parseInt(hex, 16));
    if (dec) return String.fromCodePoint(parseInt(dec, 10));
    return ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" } as Record<string, string>)[name.toLowerCase()] ?? m;
  });

const ATTR = /([^\s=/>]+)\s*=\s*("([^"]*)"|'([^']*)')/g;

interface XEl {
  name: string;
  attrs: [string, string][];
  children: XEl[];
  text: string;
  line: number;
}

/** Elements with their attributes and children; XML that is not well-formed is refused with its line. */
const xmlTree = (text: string, o: XmlOptions): XEl => {
  if (/<!ENTITY/i.test(text)) throw new ParseFailure('This XML declares entities (<!ENTITY …>). They are refused because they can read local files or expand without limit (XXE, "billion laughs").', 1, 1);
  let toks: ReturnType<typeof tokenizeXml>;
  try {
    toks = tokenizeXml(text);
  } catch (e) {
    throw new ParseFailure((e as Error).message, 1, 1);
  }
  const ns = o.namespaces !== false;
  const root: XEl = { name: '', attrs: [], children: [], text: '', line: 1 };
  const stack: { el: XEl; scope: Map<string, string> }[] = [{ el: root, scope: new Map([['xml', 'http://www.w3.org/XML/1998/namespace']]) }];
  let offset = 0;
  let line = 1;
  const resolve = (qname: string, scope: Map<string, string>, isAttr: boolean) => {
    if (!ns) return qname;
    const i = qname.indexOf(':');
    const prefix = i > 0 ? qname.slice(0, i) : '';
    const local = i > 0 ? qname.slice(i + 1) : qname;
    // attributes without a prefix have no namespace
    if (!prefix && isAttr) return local;
    const uri = scope.get(prefix);
    if (prefix && uri === undefined) throw new ParseFailure(`The prefix "${prefix}" is used without a namespace declaration`, line, 1);
    return uri ? `{${uri}}${local}` : local;
  };
  for (const t of toks) {
    const here = line;
    for (let k = 0; k < t.s.length; k++) if (t.s.charCodeAt(k) === 10) line++;
    offset += t.s.length;
    const top = stack[stack.length - 1];
    if (t.t === 'text' || t.t === 'cdata') {
      top.el.text += t.t === 'cdata' ? t.s.slice(9, -3) : decodeXml(t.s);
      continue;
    }
    if (t.t === 'open') {
      if (stack.length > MAX_DEPTH) throw new ParseFailure(`Nesting deeper than ${MAX_DEPTH} levels`, here, 1);
      const scope = new Map(top.scope);
      const raw: [string, string][] = [];
      for (const m of t.s.matchAll(ATTR)) {
        const [, name, , dq, sq] = m;
        const val = decodeXml(dq ?? sq ?? '');
        if (name === 'xmlns') scope.set('', val);
        else if (name.startsWith('xmlns:')) scope.set(name.slice(6), val);
        raw.push([name, val]);
      }
      const attrs = raw.filter(([n]) => !ns || (n !== 'xmlns' && !n.startsWith('xmlns:'))).map(([n, v]) => [resolve(n, scope, true), v] as [string, string]);
      const el: XEl = { name: resolve(t.name, scope, false), attrs, children: [], text: '', line: here };
      top.el.children.push(el);
      if (!t.self) stack.push({ el, scope });
      continue;
    }
    if (t.t === 'close') {
      if (stack.length <= 1) throw new ParseFailure(`Closing tag </${t.name}> has no opening tag`, here, 1);
      const open = stack.pop()!;
      if (resolve(t.name, open.scope, false) !== open.el.name) throw new ParseFailure(`Closing tag </${t.name}> does not match the open element`, here, 1);
    }
    // comments, processing instructions, declaration and DOCTYPE (without entities) carry no data
  }
  if (stack.length > 1) throw new ParseFailure(`The element <${stack[stack.length - 1].el.name.replace(/^\{[^}]*\}/, '')}> is never closed`, line, 1);
  const elements = root.children;
  if (elements.length !== 1) throw new ParseFailure(elements.length ? 'An XML document has exactly one root element' : 'No XML elements were found', 1, 1);
  void offset;
  return elements[0];
};

/** Element → value: attributes as "@name", repeated children as lists, text as "#text" (or the value itself). */
const xmlValue = (el: XEl, ptr: string, lines: Map<string, number>, o: XmlOptions): Value => {
  lines.set(ptr, el.line);
  const text = o.trimText === false ? el.text : el.text.trim();
  if (!el.attrs.length && !el.children.length) return text;
  const out = struct();
  for (const [n, v] of el.attrs) out[`@${n}`] = v;
  const groups = new Map<string, XEl[]>();
  for (const c of el.children) groups.set(c.name, [...(groups.get(c.name) ?? []), c]);
  for (const [name, list] of groups) {
    const key = name.replace(/~/g, '~0').replace(/\//g, '~1');
    out[name] = list.map((c, i) => xmlValue(c, `${ptr}/${key}/${i}`, lines, o));
  }
  if (text) out['#text'] = text;
  return out;
};

const parseXml = (text: string, o: XmlOptions = {}): Parsed => {
  const lines = new Map<string, number>();
  const root = xmlTree(text, o);
  const v = struct();
  v[root.name] = [xmlValue(root, `/${root.name.replace(/~/g, '~0').replace(/\//g, '~1')}/0`, lines, o)];
  return { value: v, lines, warnings: [] };
};

/**
 * XML children are lists so one <item> and two <item>s compare cleanly. Where both sides hold at
 * most one, the list is replaced by the element itself for readable paths (a.b, not a[0].b[0]).
 */
const collapseXml = (a: Value, b: Value, la: Map<string, number>, lb: Map<string, number>): [Value, Value] => {
  const remap = (m: Map<string, number>, from: string, to: string) => {
    for (const [k, v] of [...m]) if (k === from || k.startsWith(from + '/')) {
        m.delete(k);
        m.set(to + k.slice(from.length), v);
      }
  };
  const walk = (x: Value | undefined, y: Value | undefined, ptr: string): [Value | undefined, Value | undefined] => {
    if (!isStruct(x ?? null) && !isStruct(y ?? null)) return [x, y];
    const xs = isStruct(x ?? null) ? (x as Record<string, Value>) : null;
    const ys = isStruct(y ?? null) ? (y as Record<string, Value>) : null;
    const ox = xs ? struct() : x;
    const oy = ys ? struct() : y;
    const keys = new Set([...(xs ? Object.keys(xs) : []), ...(ys ? Object.keys(ys) : [])]);
    for (const k of keys) {
      const vx = xs?.[k];
      const vy = ys?.[k];
      const seg = `${ptr}/${k.replace(/~/g, '~0').replace(/\//g, '~1')}`;
      if (!k.startsWith('@') && k !== '#text' && (Array.isArray(vx) || vx === undefined) && (Array.isArray(vy) || vy === undefined) && (vx as Value[] | undefined)?.length !== 0 && ((vx as Value[] | undefined)?.length ?? 0) <= 1 && ((vy as Value[] | undefined)?.length ?? 0) <= 1) {
        remap(la, `${seg}/0`, seg);
        remap(lb, `${seg}/0`, seg);
        const [cx, cy] = walk((vx as Value[] | undefined)?.[0], (vy as Value[] | undefined)?.[0], seg);
        if (xs && cx !== undefined) (ox as Record<string, Value>)[k] = cx;
        if (ys && cy !== undefined) (oy as Record<string, Value>)[k] = cy;
        continue;
      }
      if (Array.isArray(vx) || Array.isArray(vy)) {
        const ax = Array.isArray(vx) ? vx : undefined;
        const ay = Array.isArray(vy) ? vy : undefined;
        const n = Math.max(ax?.length ?? 0, ay?.length ?? 0);
        const rx: Value[] = [];
        const ry: Value[] = [];
        for (let i = 0; i < n; i++) {
          const [cx, cy] = walk(ax?.[i], ay?.[i], `${seg}/${i}`);
          if (ax && i < ax.length) rx.push(cx as Value);
          if (ay && i < ay.length) ry.push(cy as Value);
        }
        if (xs && vx !== undefined) (ox as Record<string, Value>)[k] = ax ? rx : vx;
        if (ys && vy !== undefined) (oy as Record<string, Value>)[k] = ay ? ry : vy;
        continue;
      }
      const [cx, cy] = walk(vx, vy, seg);
      if (xs && vx !== undefined) (ox as Record<string, Value>)[k] = cx as Value;
      if (ys && vy !== undefined) (oy as Record<string, Value>)[k] = cy as Value;
    }
    return [ox, oy];
  };
  const [x, y] = walk(a, b, '');
  return [x ?? null, y ?? null];
};

/* ---------------- TOML and .env ---------------- */

const parseToml = async (text: string): Promise<Parsed> => {
  const { parse, TomlError } = await import('smol-toml');
  try {
    return { value: adopt(parse(text), MAX_DEPTH), lines: new Map(), warnings: [] };
  } catch (e) {
    if (e instanceof TomlError) throw new ParseFailure(e.message.split('\n')[0], e.line, e.column);
    throw new ParseFailure((e as Error).message, 1, 1);
  }
};

/** KEY=value lines (comments with #, optional "export", quoted values). Later keys win, with a warning. */
const parseEnv = (text: string): Parsed => {
  const value = struct();
  const lines = new Map<string, number>();
  const warnings: string[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const l = raw.trim();
    if (!l || l.startsWith('#') || l.startsWith(';') || /^\[.*\]$/.test(l)) return;
    const m = /^(?:export\s+)?([^=:\s]+)\s*[=:]\s*(.*)$/.exec(l);
    if (!m) throw new ParseFailure(`Line ${i + 1} is not KEY=value`, i + 1, 1);
    let v = m[2];
    const q = /^(["'])(.*)\1$/.exec(v);
    if (q) v = q[1] === '"' ? q[2].replace(/\\n/g, '\n').replace(/\\"/g, '"') : q[2];
    else v = v.replace(/\s+#.*$/, '');
    if (Object.hasOwn(value, m[1])) warnings.push(`${m[1]} is set twice; the last value is used`);
    value[m[1]] = v;
    lines.set(`/${m[1].replace(/~/g, '~0').replace(/\//g, '~1')}`, i + 1);
  });
  return { value, lines, warnings };
};

/* ---------------- detection ---------------- */

/** Best guess of a structured format from the text (null when it is not one). */
export const sniffStructured = (text: string): StructFormat | null => {
  const t = text.trimStart();
  if (!t) return null;
  if (/^\[[\w."' -]+\]\s*$/m.test(t.split('\n')[0]) && /^[\w.-]+\s*=/m.test(t)) return 'toml';
  if (t[0] === '{' || t[0] === '[') return 'json';
  if (t[0] === '<') return /^<(?:\?xml|[A-Za-z_][\w:.-]*[\s>/])/.test(t) && !/^<!doctype html|^<html\b/i.test(t) ? 'xml' : null;
  const lines = t.split('\n').slice(0, 50).filter((l) => l.trim() && !l.trim().startsWith('#'));
  if (lines.length && lines.every((l) => /^(?:export\s+)?[A-Z_][A-Z0-9_]*=/.test(l.trim()))) return 'env';
  if (/^\[[\w.-]+\]\s*$/m.test(t) && /^[\w.-]+\s*=\s*\S/m.test(t)) return 'toml';
  if (/^---\s*$/m.test(t) || lines.some((l) => /^[\w"'.-]+:\s/.test(l) || /^\s*-\s+\S/.test(l))) return 'yaml';
  return null;
};

export const parseStructured = async (text: string, format: StructFormat, xml: XmlOptions = {}): Promise<Parsed> => {
  if (!text.trim()) return { value: null, lines: new Map(), warnings: ['Empty'] };
  switch (format) {
    case 'json':
      return parseJson(text);
    case 'yaml':
      return parseYaml(text);
    case 'xml':
      return parseXml(text, xml);
    case 'toml':
      return parseToml(text);
    case 'env':
      return parseEnv(text);
  }
};

/* ---------------- presets ---------------- */

export interface StructPreset {
  id: string;
  name: string;
  hint: string;
  ignore: string[];
  arrays?: ArrayMode;
  arrayKey?: string;
}

export const STRUCT_PRESETS: StructPreset[] = [
  { id: 'api', name: 'API responses', hint: 'Lists matched by id; request IDs and times ignored', arrays: 'key', ignore: ['**.requestId', '**.request_id', '**.traceId', '**.trace_id', '**.timestamp', '**.createdAt', '**.updatedAt', '**.created_at', '**.updated_at', '**.etag'] },
  {
    id: 'k8s',
    name: 'Kubernetes',
    hint: 'Server-set fields and status ignored; documents matched by kind and name',
    arrays: 'key',
    arrayKey: 'name',
    ignore: ['**.metadata.resourceVersion', '**.metadata.uid', '**.metadata.generation', '**.metadata.creationTimestamp', '**.metadata.managedFields', '**.metadata.selfLink', '**.status', '/**/metadata/annotations/kubectl.kubernetes.io~1last-applied-configuration', '/**/metadata/annotations/deployment.kubernetes.io~1revision'],
  },
  { id: 'env', name: 'Environment config', hint: 'Keys compared by name; build and version stamps ignored', ignore: ['VERSION', 'BUILD_NUMBER', 'BUILD_ID', 'GIT_COMMIT', 'GIT_SHA', '**.version', '**.build'] },
];

/** Kubernetes and Compose files with several documents: keyed by kind and name so their order does not matter. */
export const keyDocuments = (v: Value, lines?: Map<string, number>): Value => {
  if (!Array.isArray(v) || !v.length || !v.every((d) => isStruct(d) && typeof d.kind === 'string' && isStruct(d.metadata ?? null) && typeof (d.metadata as Record<string, Value>).name === 'string')) return v;
  const out = struct();
  const moves: [string, string][] = [];
  (v as Record<string, Value>[]).forEach((d, i) => {
    const md = d.metadata as Record<string, Value>;
    let key = [d.kind as string, typeof md.namespace === 'string' ? md.namespace : '', md.name as string].filter(Boolean).join('/');
    if (out[key] !== undefined) key = `${key} (${i + 1})`;
    out[key] = d;
    moves.push([`/${i}`, `/${key.replace(/~/g, '~0').replace(/\//g, '~1')}`]);
  });
  if (lines) {
    const old = [...lines];
    lines.clear();
    for (const [k, l] of old) {
      const m = moves.find(([from]) => k === from || k.startsWith(from + '/'));
      lines.set(m ? m[1] + k.slice(m[0].length) : k, l);
    }
  }
  return out;
};

/* ---------------- compare ---------------- */

export interface StructOptions {
  arrays?: ArrayMode;
  arrayKey?: string;
  ignore?: string[];
  tolerance?: number;
  ignoreCase?: boolean;
  /** "1" equals 1 and "true" equals true. */
  looseTypes?: boolean;
  /** Report objects whose keys are in a different order (as notes, or as changes when on). */
  keyOrder?: boolean;
  /** Match YAML documents by kind and name. */
  keyDocs?: boolean;
  xml?: XmlOptions;
  maxChanges?: number;
}

export interface StructChange extends Change {
  /** Readable path: a.b[0].c */
  path: string;
  lineA?: number;
  lineB?: number;
  /** "number → string" for type changes. */
  types?: string;
}

export interface StructResult {
  format: StructFormat;
  changes: StructChange[];
  counts: { added: number; removed: number; changed: number; type: number };
  equal: boolean;
  truncated: boolean;
  /** Objects whose keys are the same but in another order. */
  keyOrder: string[];
  left: Parsed;
  right: Parsed;
}

const readable = (ptr: string) => toJsPath(parsePointer(ptr).map((s) => (/^\d+$/.test(s) ? Number(s) : s)));

/** Pointers of objects with the same keys in a different order. */
const keyOrderChanges = (a: Value, b: Value, ptr = '', out: string[] = [], depth = 0): string[] => {
  if (depth > MAX_DEPTH || out.length > 1000) return out;
  if (isStruct(a) && isStruct(b)) {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    const common = ka.filter((k) => Object.hasOwn(b, k));
    const order = kb.filter((k) => Object.hasOwn(a, k));
    if (common.join('\u0000') !== order.join('\u0000')) out.push(ptr);
    for (const k of common) keyOrderChanges(a[k], b[k], `${ptr}/${k.replace(/~/g, '~0').replace(/\//g, '~1')}`, out, depth + 1);
  } else if (Array.isArray(a) && Array.isArray(b)) for (let i = 0; i < Math.min(a.length, b.length); i++) keyOrderChanges(a[i], b[i], `${ptr}/${i}`, out, depth + 1);
  return out;
};

const parseSide = async (text: string, format: StructFormat, side: 'left' | 'right', xml?: XmlOptions) => {
  try {
    return await parseStructured(text, format, xml);
  } catch (e) {
    if (e instanceof ParseFailure) {
      e.side = side;
      throw e;
    }
    throw new ParseFailure((e as Error).message, 1, 1, side);
  }
};

export const compareStructured = async (a: string, b: string, format: StructFormat, o: StructOptions = {}): Promise<StructResult> => {
  const left = await parseSide(a, format, 'left', o.xml);
  const right = await parseSide(b, format, 'right', o.xml);
  let va = left.value;
  let vb = right.value;
  if (format === 'xml') [va, vb] = collapseXml(va, vb, left.lines, right.lines);
  if (o.keyDocs && format === 'yaml') {
    va = keyDocuments(va, left.lines);
    vb = keyDocuments(vb, right.lines);
  }
  const r = diffValues(va, vb, { arrays: o.arrays, arrayKey: o.arrayKey, ignore: o.ignore, tolerance: o.tolerance, ignoreCase: o.ignoreCase, looseTypes: o.looseTypes, maxChanges: o.maxChanges ?? 20_000 });
  const lineFor = (m: Map<string, number>, ptr: string) => {
    let p = ptr;
    while (true) {
      const l = m.get(p);
      if (l !== undefined) return l;
      if (!p) return undefined;
      p = p.slice(0, p.lastIndexOf('/'));
    }
  };
  const changes: StructChange[] = r.changes.map((c) => ({
    ...c,
    path: readable(c.toPointer ?? c.pointer),
    lineA: c.kind === 'added' ? undefined : lineFor(left.lines, c.pointer),
    lineB: c.kind === 'removed' ? undefined : lineFor(right.lines, c.toPointer ?? c.pointer),
    types: c.kind === 'type' ? `${kindOf(c.from ?? null)} → ${kindOf(c.to ?? null)}` : undefined,
  }));
  const order = keyOrderChanges(va, vb);
  return {
    format,
    changes,
    counts: { ...r.counts },
    equal: r.equal && (!o.keyOrder || !order.length),
    truncated: r.truncated,
    keyOrder: order,
    left: { ...left, value: va },
    right: { ...right, value: vb },
  };
};

/** RFC 6902 JSON Patch that turns the left value into the right one. */
export const jsonPatch = (r: StructResult): PatchOp[] => makePatch(r.left.value, r.right.value);

/** RFC 7386 Merge Patch, with the reasons it cannot express the change exactly (nulls, list edits). */
export const mergePatch = (r: StructResult): { patch: Value; limits: string[] } => ({ patch: makeMergePatch(r.left.value, r.right.value), limits: mergePatchLimits(r.left.value, r.right.value) });

/* ---------------- export ---------------- */

const show = (v: Value | undefined) => (v === undefined ? '' : typeof v === 'string' ? v : preview(v, 10_000));

/** Spreadsheet formula guard for CSV cells. */
export const csvCell = (s: string) => {
  const guarded = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded;
};

export const changesToCsv = (changes: StructChange[]): string =>
  ['change,path,json_pointer,old_value,new_value,old_line,new_line', ...changes.map((c) => [c.kind === 'type' ? `type (${c.types})` : c.kind, c.path, c.toPointer ?? c.pointer, show(c.from), show(c.to), c.lineA ?? '', c.lineB ?? ''].map((x) => csvCell(String(x))).join(','))].join('\n') + '\n';

export const changesToJson = (r: StructResult): string =>
  JSON.stringify(
    {
      format: r.format,
      equal: r.equal,
      counts: r.counts,
      changes: r.changes.map((c) => ({ change: c.kind, path: c.path, pointer: c.toPointer ?? c.pointer, ...(c.from !== undefined && { old: show(c.from) }), ...(c.to !== undefined && { new: show(c.to) }), ...(c.types && { types: c.types }), ...(c.lineA && { oldLine: c.lineA }), ...(c.lineB && { newLine: c.lineB }) })),
      keyOrder: r.keyOrder.map(readable),
      truncated: r.truncated,
    },
    null,
    2,
  );
