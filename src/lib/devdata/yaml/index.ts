/*
 * YAML toolkit with the yaml package (ISC): formatting keeps comments and document markers,
 * checks report line and column (duplicate keys, bad indentation, tabs), and aliases are capped
 * so "billion laughs" documents cannot expand without limit. Flow-style "minify" is offered only
 * when it means the same data: comments are named as dropped, and custom tags refuse it.
 */
import { DataError } from '@/lib/data/limits';
import { adopt, type Value } from '../value';
import { validateWithSchema } from '../schema/validate';
import { COMPOSE_SCHEMA, K8S_SCHEMA, detectConfig, type ConfigKind } from './schemas';

export interface YamlIssue {
  message: string;
  line: number;
  column: number;
  severity: 'error' | 'warning';
  doc: number;
}

export interface YamlFormatOptions {
  indent?: number;
  /** Wrap long text at this width (0 = never). */
  lineWidth?: number;
  sortKeys?: boolean;
  /** Indent list items under their key (key:\n  - a) instead of at the key's level. */
  indentSeq?: boolean;
  quotes?: 'plain' | 'single' | 'double';
}

const load = () => import('yaml');
const OPTS = { maxAliasCount: 100, uniqueKeys: true, prettyErrors: true, strict: true } as const;

export const checkYaml = async (text: string): Promise<{ issues: YamlIssue[]; docs: number }> => {
  const { parseAllDocuments } = await load();
  const docs = parseAllDocuments(text, OPTS);
  const list = Array.isArray(docs) ? docs : [docs];
  const issues: YamlIssue[] = [];
  list.forEach((d, i) => {
    for (const e of d.errors) issues.push({ message: e.message.split('\n')[0], line: e.linePos?.[0].line ?? 1, column: e.linePos?.[0].col ?? 1, severity: 'error', doc: i + 1 });
    for (const w of d.warnings) issues.push({ message: w.message.split('\n')[0], line: w.linePos?.[0].line ?? 1, column: w.linePos?.[0].col ?? 1, severity: 'warning', doc: i + 1 });
  });
  // tabs used for indentation are a classic mistake the parser reports vaguely
  text.split('\n').forEach((l, i) => {
    if (/^\t+/.test(l) && !issues.some((x) => x.line === i + 1)) issues.push({ message: 'Tabs cannot be used for indentation in YAML; use spaces', line: i + 1, column: 1, severity: 'error', doc: 0 });
  });
  return { issues, docs: list.length };
};

export const formatYaml = async (text: string, o: YamlFormatOptions = {}): Promise<string> => {
  const { parseAllDocuments } = await load();
  const docs = parseAllDocuments(text, OPTS);
  const list = Array.isArray(docs) ? docs : [docs];
  const err = list.flatMap((d) => d.errors)[0];
  if (err) throw new DataError(err.message.split('\n')[0], err.linePos?.[0].line, err.linePos?.[0].col);
  return list
    .map((d, i) => {
      const s = d.toString({
        indent: o.indent ?? 2,
        lineWidth: o.lineWidth ?? 0,
        indentSeq: o.indentSeq ?? true,
        singleQuote: o.quotes === 'single' ? true : o.quotes === 'double' ? false : null,
        defaultStringType: o.quotes === 'double' ? 'QUOTE_DOUBLE' : o.quotes === 'single' ? 'QUOTE_SINGLE' : 'PLAIN',
        defaultKeyType: 'PLAIN',
      });
      // keep the --- between documents
      return i === 0 && !d.directives?.docStart ? s : s.startsWith('---') ? s : `---\n${s}`;
    })
    .join('');
};

export const sortYamlKeys = async (text: string, indent = 2): Promise<string> => {
  const { parseAllDocuments, isMap, visit } = await load();
  const docs = parseAllDocuments(text, OPTS);
  const list = Array.isArray(docs) ? docs : [docs];
  for (const d of list) {
    if (d.errors.length) throw new DataError(d.errors[0].message.split('\n')[0]);
    visit(d, {
      Map(_, node) {
        if (isMap(node)) node.items.sort((a, b) => String((a.key as { value?: unknown })?.value ?? a.key).localeCompare(String((b.key as { value?: unknown })?.value ?? b.key), 'en', { numeric: true }));
      },
    });
  }
  return list.map((d, i) => (i ? `---\n${d.toString({ indent })}` : d.toString({ indent }))).join('');
};

/** Flow style on one line per document. Refused when custom tags would lose meaning. */
export const minifyYaml = async (text: string): Promise<{ text: string; notes: string[] }> => {
  const { parseAllDocuments, stringify } = await load();
  const docs = parseAllDocuments(text, OPTS);
  const list = Array.isArray(docs) ? docs : [docs];
  const err = list.flatMap((d) => d.errors)[0];
  if (err) throw new DataError(err.message.split('\n')[0], err.linePos?.[0].line, err.linePos?.[0].col);
  if (/(^|\s)!(?!!(str|int|float|bool|null|map|seq|binary|timestamp)\b)[\w!]/m.test(text)) throw new DataError('This YAML uses custom tags (!Ref, !Sub…). Minifying would change what they mean, so it is not done.');
  const notes: string[] = [];
  if (/(^|\s)#/.test(text)) notes.push('Comments were removed.');
  if (/[&*][\w-]+/.test(text) && /(^|\s)&[\w-]+/.test(text)) notes.push('Anchors and aliases were expanded.');
  const out = list.map((d) => stringify(d.toJS({ maxAliasCount: 100 }), { collectionStyle: 'flow', lineWidth: 0, aliasDuplicateObjects: false }).trim());
  return { text: out.join('\n---\n') + '\n', notes };
};

export const yamlToValues = async (text: string, maxDepth = 512): Promise<Value[]> => {
  const { parseAllDocuments } = await load();
  const docs = parseAllDocuments(text, { ...OPTS, intAsBigInt: true });
  const list = Array.isArray(docs) ? docs : [docs];
  const err = list.flatMap((d) => d.errors)[0];
  if (err) throw new DataError(err.message.split('\n')[0], err.linePos?.[0].line, err.linePos?.[0].col);
  const small = (x: unknown): unknown => (typeof x === 'bigint' && Number.isSafeInteger(Number(x)) ? Number(x) : Array.isArray(x) ? x.map(small) : x && typeof x === 'object' && !(x instanceof Date) && !(x instanceof Uint8Array) && !(x instanceof Map) ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, small(v)])) : x);
  return list.map((d) => adopt(small(d.toJS({ maxAliasCount: 100 })), maxDepth));
};

export interface ConfigReport {
  doc: number;
  kind: ConfigKind | null;
  label: string;
  valid: boolean;
  issues: { pointer: string; message: string }[];
}

/** Validates each document against the built-in Compose or Kubernetes schema it matches. */
export const validateConfig = async (text: string, force?: ConfigKind): Promise<ConfigReport[]> => {
  const values = await yamlToValues(text);
  const out: ConfigReport[] = [];
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v === null) continue;
    const kind = force ?? detectConfig(v);
    if (!kind) {
      out.push({ doc: i + 1, kind: null, label: 'Not a Compose file or Kubernetes object', valid: true, issues: [] });
      continue;
    }
    const r = await validateWithSchema(v, adopt(kind === 'compose' ? COMPOSE_SCHEMA : K8S_SCHEMA), { draft: '2020-12' });
    const label = kind === 'compose' ? 'Docker Compose' : `Kubernetes ${String((v as Record<string, unknown>).kind ?? 'object')}`;
    out.push({ doc: i + 1, kind, label, valid: r.valid, issues: r.issues.map((x) => ({ pointer: x.pointer || '/', message: x.keyword === 'propertyNames' ? `Unknown key at ${x.pointer || 'the top level'} (misspelt?)` : x.message })) });
  }
  return out;
};

export const SAMPLE_YAML = `# Docker Compose file
services:
  web:
    image: nginx:1.27
    ports:
      - "8080:80"
    depends_on:
      - api
    restart: unless-stopped
  api:
    build: ./api
    environment:
      DATABASE_URL: postgres://db:5432/app   # local only
      LOG_LEVEL: info
volumes:
  data: {}
`;
