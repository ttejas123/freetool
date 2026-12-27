/*
 * JSON Schema validation with @cfworker/json-schema (MIT): an interpreter, so schemas are never
 * turned into code. Drafts 4, 7, 2019-09 and 2020-12. Only local references ($ref to "#/…" or to
 * $defs / definitions, and to schemas added by id) are followed; nothing is fetched.
 * Regular expressions in "pattern" are checked first for nested repeats that could hang.
 */
import { toPlain, type Value } from '../value';
import type { Draft } from './infer';

export interface SchemaIssue {
  /** JSON Pointer into the data. */
  pointer: string;
  keyword: string;
  schemaPath: string;
  message: string;
}

export interface ValidationReport {
  valid: boolean;
  draft: Draft;
  issues: SchemaIssue[];
  warnings: string[];
}

/** The draft a schema asks for in $schema, or null. */
export const draftOf = (schema: Value): Draft | null => {
  const s = (schema as Record<string, unknown> | null)?.['$schema'];
  if (typeof s !== 'string') return null;
  if (s.includes('2020-12')) return '2020-12';
  if (s.includes('2019-09')) return '2019-09';
  if (s.includes('draft-07')) return '7';
  if (s.includes('draft-06')) return '7';
  if (s.includes('draft-04')) return '4';
  return null;
};

/** Problems in the schema itself that the validator would not catch, or that are unsafe. */
export const lintSchema = (schema: unknown): string[] => {
  const out: string[] = [];
  const seen = new Set<unknown>();
  const walk = (s: unknown, path: string, depth: number) => {
    if (!s || typeof s !== 'object' || seen.has(s)) return;
    if (depth > 200) {
      out.push('The schema is nested more than 200 levels deep.');
      return;
    }
    seen.add(s);
    const o = s as Record<string, unknown>;
    if (typeof o.$ref === 'string' && !o.$ref.startsWith('#') && !/^[\w.-]+(#.*)?$/.test(o.$ref)) out.push(`${path || '#'}: $ref "${o.$ref}" points outside this schema. Remote references are not fetched; add the schema in the "Referenced schemas" box.`);
    if (typeof o.pattern === 'string') {
      if (o.pattern.length > 1000) out.push(`${path}/pattern is longer than 1000 characters.`);
      if (/\((?:[^()\\]|\\.)*[+*}](?:[^()\\]|\\.)*\)\s*[+*{]/.test(o.pattern)) out.push(`${path}/pattern "${o.pattern}" has nested repeats that can take very long on some text.`);
      try {
        new RegExp(o.pattern, 'u');
      } catch {
        out.push(`${path}/pattern is not a valid regular expression.`);
      }
    }
    for (const k of Object.keys(o)) if (o[k] && typeof o[k] === 'object') walk(o[k], `${path}/${k}`, depth + 1);
  };
  walk(schema, '', 0);
  return out;
};

const plainMessage = (e: { keyword: string; error: string }) =>
  e.error
    .replace(/^Instance /, 'Value ')
    .replace(/does not match pattern/, 'does not match the pattern')
    .replace(/Property "(.+?)" does not match additional properties schema\./, 'The key "$1" is not allowed here.');

export const validateWithSchema = async (data: Value, schema: Value, o: { draft?: Draft; extra?: Value[] } = {}): Promise<ValidationReport> => {
  const { Validator } = await import('@cfworker/json-schema');
  const s = toPlain(schema, { protoObjects: true });
  if (typeof s !== 'boolean' && (!s || typeof s !== 'object' || Array.isArray(s))) throw new Error('A schema is an object (or true / false)');
  const draft = o.draft ?? draftOf(schema) ?? '2020-12';
  const warnings = lintSchema(s);
  if (warnings.some((w) => w.includes('nested repeats'))) throw new Error(`${warnings.find((w) => w.includes('nested repeats'))} Simplify it before validating.`);
  const v = new Validator(s as never, draft, false);
  for (const x of o.extra ?? []) {
    const p = toPlain(x, { protoObjects: true }) as Record<string, unknown>;
    if (p && typeof p === 'object') v.addSchema(p as never, typeof p.$id === 'string' ? p.$id : undefined);
  }
  const r = v.validate(toPlain(data, { protoObjects: true }));
  // the validator lists the failing parent checks too; keep the most specific ones
  const issues: SchemaIssue[] = r.errors
    .filter((e) => !['properties', 'items', 'allOf', '$ref', 'prefixItems', 'additionalProperties', 'unevaluatedProperties'].includes(e.keyword) || r.errors.length === 1)
    .map((e) => ({ pointer: e.instanceLocation.replace(/^#/, ''), keyword: e.keyword, schemaPath: e.keywordLocation, message: plainMessage(e) }));
  if (!issues.length && !r.valid) issues.push(...r.errors.map((e) => ({ pointer: e.instanceLocation.replace(/^#/, ''), keyword: e.keyword, schemaPath: e.keywordLocation, message: plainMessage(e) })));
  return { valid: r.valid, draft, issues: issues.slice(0, 500), warnings };
};
