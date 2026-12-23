/*
 * Every heavy job the studio can hand to its worker, by name. The worker (and the page, when
 * workers are unavailable) calls these with unpacked arguments; results travel back packed
 * (see wire.ts). Libraries load on first use.
 */
import type { Value } from './value';
import { parseDocument, type JsonMode, type ParseOptions } from './json/parse';
import { stringify, type StringifyOptions } from './json/stringify';
import { repairJson } from './json/repair';
import { parseJsonl, toJsonl } from './json/jsonl';
import { docStats } from './json/stats';

export const OPS = {
  /** mode "auto": strict JSON first, then JSONC, then JSON5 (errors are reported as strict JSON). */
  parse: (text: string, o: Omit<ParseOptions, 'mode'> & { mode?: JsonMode | 'auto'; stats?: boolean }) => {
    let mode: JsonMode = o.mode === 'auto' || !o.mode ? 'json' : o.mode;
    let r = parseDocument(text, { ...o, mode });
    if (o.mode === 'auto' && !r.ok) {
      for (const m of ['jsonc', 'json5'] as const) {
        const r2 = parseDocument(text, { ...o, mode: m });
        if (r2.ok) {
          r = r2;
          mode = m;
          break;
        }
      }
    }
    const stats = o.stats && r.ok && r.value !== undefined ? docStats(r.value, text, r.duplicates) : null;
    return { ...r, stats, mode };
  },
  stringify: (v: Value, o: StringifyOptions) => stringify(v, o),
  repair: (text: string) => repairJson(text),
  parseJsonl: (text: string) => parseJsonl(text),
  toJsonl: (values: Value[]) => toJsonl(values),
  stats: (v: Value, text: string) => docStats(v, text),
  query: async (engine: import('./query/engines').QueryEngine, q: string, doc: Value, o: import('./query/engines').QueryOptions) => (await import('./query/engines')).runQuery(engine, q, doc, o),
  codegen: async (doc: Value, target: string, o: Partial<import('./codegen/types').GenOptions>) => {
    const r = (await import('./codegen')).generateCode(doc, target, o);
    return { code: r.code, notes: r.notes };
  },
  fromJson: async (v: Value, to: import('./convert').ConvFormat, o: import('./convert').ConvertOptions) => (await import('./convert')).fromJson(v, to, o),
  toJson: async (input: string | Uint8Array, from: import('./convert').ConvFormat, o: import('./convert').ConvertOptions) => (await import('./convert')).toJson(input, from, o),
  diff: async (a: Value, b: Value, o: import('./compare/diff').DiffOptions) => (await import('./compare/diff')).diffValues(a, b, o),
  makePatch: async (a: Value, b: Value) => (await import('./compare/diff')).makePatch(a, b),
  applyPatch: async (doc: Value, patch: Value) => {
    const d = await import('./compare/diff');
    return d.applyPatch(doc, d.readPatch(patch));
  },
  makeMergePatch: async (a: Value, b: Value) => {
    const d = await import('./compare/diff');
    return { patch: d.makeMergePatch(a, b), limits: d.mergePatchLimits(a, b) };
  },
  applyMergePatch: async (doc: Value, patch: Value) => (await import('./compare/diff')).applyMergePatch(doc, patch),
  transform: async (id: string, v: Value, params: Record<string, string | number | boolean>) => (await import('./transform/ops')).runTransform(id, v, params),
  inferSchema: async (doc: Value, o: import('./schema/infer').InferOptions) => (await import('./schema/infer')).inferSchema(doc, o),
  validate: async (data: Value, schema: Value, o: { draft?: import('./schema/infer').Draft }) => {
    const s = await import('./schema/validate');
    return { ...(await s.validateWithSchema(data, schema, o)), lint: s.lintSchema(schema) };
  },
  diffSchemas: async (a: unknown, b: unknown) => (await import('./schema/diff')).diffSchemas(a, b),
};

export type OpName = keyof typeof OPS;
export type OpArgs<K extends OpName> = Parameters<(typeof OPS)[K]>;
export type OpResult<K extends OpName> = Awaited<ReturnType<(typeof OPS)[K]>>;
