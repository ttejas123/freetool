/*
 * Pipeline Builder steps for the JSON studio and its text tools. Each step takes the previous
 * node's text and returns text, using the same engines as the tool pages. Settings are declared
 * here so the node can show them.
 */
import { CODE_TARGETS } from './codegen';
import { CONV_FORMATS } from './convert';
import { QUERY_ENGINES } from './query/engines';
import { TRANSFORMS } from './transform/ops';
import { ESCAPE_MODES } from './text/escape';
import { CODECS } from './text/encode';
import { CODE_LANGS } from './codefmt';

export interface NodeSetting {
  key: string;
  label: string;
  type: 'select' | 'text' | 'textarea';
  options?: { value: string; label: string }[];
  default: string;
  placeholder?: string;
}

const opts = (xs: [string, string][]) => xs.map(([value, label]) => ({ value, label }));

export const DEV_NODE_SETTINGS: Record<string, NodeSetting[]> = {
  'json-formatter': [{ key: 'mode', label: 'Action', type: 'select', default: 'format2', options: opts([['format2', 'Format (2 spaces)'], ['format4', 'Format (4 spaces)'], ['minify', 'Minify'], ['repair', 'Repair, then format'], ['sort', 'Sort keys A–Z']]) }],
  'json-viewer': [{ key: 'mode', label: 'Output', type: 'select', default: 'paths', options: opts([['paths', 'Every path and value'], ['stats', 'Size and shape']]) }],
  'json-compare': [{ key: 'arrays', label: 'Lists', type: 'select', default: 'index', options: opts([['index', 'By position'], ['key', 'By id/key'], ['unordered', 'Any order']]) }],
  'json-schema': [{ key: 'draft', label: 'Draft', type: 'select', default: '2020-12', options: opts([['2020-12', '2020-12'], ['2019-09', '2019-09'], ['7', '7'], ['4', '4']]) }],
  'json-query': [
    { key: 'engine', label: 'Language', type: 'select', default: 'jsonpath', options: QUERY_ENGINES.map((e) => ({ value: e.id, label: e.name })) },
    { key: 'query', label: 'Query', type: 'text', default: '$..*', placeholder: '$.items[*].name' },
  ],
  'json-to-code': [
    { key: 'target', label: 'Language', type: 'select', default: 'typescript', options: CODE_TARGETS.map((t) => ({ value: t.id, label: t.name })) },
    { key: 'root', label: 'Root type', type: 'text', default: 'Root' },
  ],
  'json-transform': [
    { key: 'step', label: 'Step', type: 'select', default: 'flatten', options: TRANSFORMS.map((t) => ({ value: t.id, label: t.name })) },
    { key: 'params', label: 'Settings (JSON, optional)', type: 'textarea', default: '', placeholder: '{"case":"snake"}' },
  ],
  'json-converter': [{ key: 'format', label: 'To', type: 'select', default: 'yaml', options: CONV_FORMATS.filter((f) => !f.binary && f.id !== 'json').map((f) => ({ value: f.id, label: f.name })) }],
  'xml-formatter': [{ key: 'mode', label: 'Action', type: 'select', default: 'format', options: opts([['format', 'Format'], ['minify', 'Minify'], ['json', 'To JSON']]) }],
  'yaml-formatter': [{ key: 'mode', label: 'Action', type: 'select', default: 'format', options: opts([['format', 'Format'], ['sort', 'Sort keys'], ['json', 'To JSON']]) }],
  'code-formatter': [{ key: 'lang', label: 'Language', type: 'select', default: 'javascript', options: CODE_LANGS.map((l) => ({ value: l.id, label: l.name })) }],
  'escape-unescape': [
    { key: 'mode', label: 'Format', type: 'select', default: 'json', options: ESCAPE_MODES.map((m) => ({ value: m.id, label: m.name })) },
    { key: 'dir', label: 'Direction', type: 'select', default: 'escape', options: opts([['escape', 'Escape'], ['unescape', 'Unescape']]) },
  ],
  'encoder-decoder': [
    { key: 'codec', label: 'Encoding', type: 'select', default: 'base64', options: CODECS.filter((c) => c.id !== 'utf8').map((c) => ({ value: c.id, label: c.name })) },
    { key: 'dir', label: 'Direction', type: 'select', default: 'encode', options: opts([['encode', 'Encode'], ['decode', 'Decode']]) },
  ],
};

const get = (toolId: string, config: Record<string, unknown>, key: string): string => {
  const v = config[key];
  return typeof v === 'string' && v !== '' ? v : (DEV_NODE_SETTINGS[toolId]?.find((s) => s.key === key)?.default ?? '');
};

/** Runs a studio step, or returns null for tools this module does not handle. */
export const runDevNode = async (toolId: string, input: string, config: Record<string, unknown> = {}): Promise<string | null> => {
  if (!DEV_NODE_SETTINGS[toolId]) return null;
  const c = (k: string) => get(toolId, config, k);
  const { parseDocument } = await import('./json/parse');
  const { stringify } = await import('./json/stringify');
  const readJson = (t: string) => {
    const r = parseDocument(t, { mode: 'json5' });
    if (!r.ok) throw new Error(`The input is not valid JSON (line ${r.error!.line}: ${r.error!.message})`);
    return r.value!;
  };
  switch (toolId) {
    case 'json-formatter': {
      const mode = c('mode');
      let text = input;
      if (mode === 'repair') text = (await import('./json/repair')).repairJson(input).text;
      const v = readJson(text);
      return stringify(v, { indent: mode === 'minify' ? 0 : mode === 'format4' ? 4 : 2, sortKeys: mode === 'sort' });
    }
    case 'json-viewer': {
      const v = readJson(input);
      if (c('mode') === 'stats') {
        const s = (await import('./json/stats')).docStats(v, input);
        return JSON.stringify({ bytes: s.bytes, values: s.nodes, objects: s.objects, lists: s.arrays, keys: s.properties, depth: s.maxDepth, types: s.types, nulls: s.nulls }, null, 2);
      }
      const { allPointers, getAt } = await import('./json/pointer');
      const { preview } = await import('./value');
      return allPointers(v, 20000)
        .map((p) => `${p || '/'}\t${preview(getAt(v, p) as never, 120)}`)
        .join('\n');
    }
    case 'json-compare': {
      const v = readJson(input);
      if (!Array.isArray(v) || v.length !== 2) throw new Error('Compare needs a list of two documents as input: [first, second].');
      const r = (await import('./compare/diff')).diffValues(v[0], v[1], { arrays: c('arrays') as 'index' | 'key' | 'unordered' });
      return stringify(r.changes.map((x) => ({ kind: x.kind, path: x.pointer, ...(x.from !== undefined ? { from: x.from } : {}), ...(x.to !== undefined ? { to: x.to } : {}) })) as never, { indent: 2 });
    }
    case 'json-schema': {
      const s = (await import('./schema/infer')).inferSchema(readJson(input), { draft: c('draft') as '2020-12', formats: true });
      return JSON.stringify(s, null, 2);
    }
    case 'json-query': {
      const r = await (await import('./query/engines')).runQuery(c('engine') as 'jsonpath', c('query'), readJson(input), { maxResults: 100000 });
      return stringify(r.single ? (r.values[0] ?? null) : r.values, { indent: 2 });
    }
    case 'json-to-code': {
      const root = /^[A-Za-z_]\w*$/.test(c('root')) ? c('root') : 'Root';
      return (await import('./codegen')).generateCode(readJson(input), c('target'), { rootName: root }).code;
    }
    case 'json-transform': {
      const raw = c('params').trim();
      let params: Record<string, string | number | boolean> = {};
      if (raw) {
        try {
          params = JSON.parse(raw);
        } catch {
          throw new Error('The step settings are not valid JSON.');
        }
      }
      const r = (await import('./transform/ops')).runTransform(c('step'), readJson(input), params);
      return stringify(r.value, { indent: 2 });
    }
    case 'json-converter': {
      const out = await (await import('./convert')).fromJson(readJson(input), c('format') as 'yaml');
      return out.text ?? '';
    }
    case 'xml-formatter': {
      const x = await import('./xml');
      x.refuseEntities(input);
      const bad = await x.validateXml(input);
      if (bad) throw new Error(`Line ${bad.line}: ${bad.message}`);
      if (c('mode') === 'minify') return x.minifyXml(input);
      if (c('mode') === 'json') return stringify((await (await import('./convert')).toJson(input, 'xml')).value, { indent: 2 });
      return x.formatXml(input);
    }
    case 'yaml-formatter': {
      const y = await import('./yaml');
      if (c('mode') === 'sort') return y.sortYamlKeys(input);
      if (c('mode') === 'json') {
        const vs = await y.yamlToValues(input);
        return stringify(vs.length === 1 ? vs[0] : vs, { indent: 2 });
      }
      return y.formatYaml(input);
    }
    case 'code-formatter':
      return (await import('./codefmt')).formatCode(input, c('lang') as 'javascript');
    case 'escape-unescape': {
      const e = await import('./text/escape');
      return c('dir') === 'unescape' ? e.unescapeText(input, c('mode') as 'json') : e.escapeText(input, c('mode') as 'json');
    }
    case 'encoder-decoder': {
      const e = await import('./text/encode');
      return c('dir') === 'decode' || CODECS.find((x) => x.id === c('codec'))?.decodeOnly ? e.decodeWith(input, c('codec') as 'base64') : e.encodeWith(input, c('codec') as 'base64');
    }
  }
  return null;
};
