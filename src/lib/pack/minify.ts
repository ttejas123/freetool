/*
 * Optimisation before compression: safe minifiers and redundancy analysis.
 *
 * Every minifier parses its input first and refuses (with the parser's message) instead of
 * guessing: JSON through the studio's exact parser (numbers keep every digit), XML through the
 * XML toolkit's tokenizer, CSS through csso, JavaScript through terser. HTML is handled
 * conservatively: comments and whitespace between tags only, never inside <pre>, <textarea>,
 * <script> or <style>. Nothing runs automatically; the saving is always shown separately so it is
 * never mixed up with the compression ratio. Code is parsed, never executed.
 */
import { parseValue } from '@/lib/devdata/json/parse';
import { minifyXml } from '@/lib/devdata/xml';
import { PackError } from './limits';

export type MinifyKind = 'json' | 'xml' | 'html' | 'css' | 'js' | 'whitespace';

export const MINIFIERS: { id: MinifyKind; name: string; note: string }[] = [
  { id: 'json', name: 'JSON', note: 'Removes whitespace. Keys, order and every number digit are kept.' },
  { id: 'xml', name: 'XML', note: 'Removes whitespace between tags and comments. Text, CDATA and attributes are kept.' },
  { id: 'html', name: 'HTML (conservative)', note: 'Removes comments and whitespace between tags; <pre>, <textarea>, <script> and <style> are left alone.' },
  { id: 'css', name: 'CSS', note: 'csso: whitespace, comments and safe structural merges.' },
  { id: 'js', name: 'JavaScript', note: 'terser. "Whitespace only" keeps names and logic; mangling renames local variables.' },
  { id: 'whitespace', name: 'Whitespace', note: 'Line endings, trailing spaces and runs of blank lines.' },
];

export interface MinifyOptions {
  /** JS: rename local variables. */
  mangle?: boolean;
  /** JS: apply terser's safe compress transforms (dead code, constant folding). */
  compress?: boolean;
  /** XML/HTML: keep comments. */
  keepComments?: boolean;
  /** Whitespace: which normalisations to apply. */
  lf?: boolean;
  trimTrailing?: boolean;
  collapseBlank?: boolean;
  tabsToSpaces?: number;
}

export interface MinifyResult {
  output: string;
  before: number;
  after: number;
  saved: number;
  ms: number;
  notes: string[];
}

const bytes = (s: string) => new TextEncoder().encode(s).length;

/** Removes whitespace outside strings; every token (numbers included) is kept byte for byte. */
export const minifyJsonText = (src: string): string => {
  let out = '';
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === '"') {
      let j = i + 1;
      while (j < n && src[j] !== '"') j += src[j] === '\\' ? 2 : 1;
      out += src.slice(i, j + 1);
      i = j + 1;
    } else if (c === ' ' || c === '\n' || c === '\r' || c === '\t' || c === '\uFEFF') i++;
    else {
      out += c;
      i++;
    }
  }
  return out;
};

/** Conservative HTML minify. */
export const minifyHtml = (src: string, keepComments = false): string => {
  const raw = /<(pre|textarea|script|style)\b[\s\S]*?<\/\1\s*>/gi;
  const keep: string[] = [];
  let s = src.replace(raw, (m) => {
    keep.push(m);
    return `\u0000${keep.length - 1}\u0000`;
  });
  if (!keepComments) s = s.replace(/<!--(?!\[if|<!|>)[\s\S]*?-->/g, '');
  s = s
    .replace(/>\s+</g, (m) => (/\n/.test(m) ? '><' : '> <'))
    .replace(/[ \t]*\r?\n[ \t\r\n]*/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
  // eslint-disable-next-line no-control-regex -- placeholder markers
  return s.replace(/\u0000(\d+)\u0000/g, (_, i: string) => keep[Number(i)]);
};

export const normalizeWhitespace = (s: string, o: MinifyOptions = {}): string => {
  let t = s;
  if (o.lf !== false) t = t.replace(/\r\n?/g, '\n');
  if (o.tabsToSpaces) t = t.replace(/\t/g, ' '.repeat(o.tabsToSpaces));
  if (o.trimTrailing !== false) t = t.replace(/[ \t]+$/gm, '');
  if (o.collapseBlank !== false) t = t.replace(/\n{3,}/g, '\n\n');
  return t;
};

export const minify = async (src: string, kind: MinifyKind, o: MinifyOptions = {}): Promise<MinifyResult> => {
  const t0 = performance.now();
  const notes: string[] = [];
  let output = src;
  try {
    switch (kind) {
      case 'json':
        parseValue(src, 'json');
        output = minifyJsonText(src);
        break;
      case 'xml':
        output = minifyXml(src, { keepComments: o.keepComments });
        break;
      case 'html':
        output = minifyHtml(src, o.keepComments);
        notes.push('Whitespace inside inline elements can matter for layout; check the page after minifying.');
        break;
      case 'css': {
        const { minify: csso } = await import('csso');
        output = csso(src, { restructure: false }).css;
        break;
      }
      case 'js': {
        const { minify: terser } = await import('terser');
        const r = await terser(src, { mangle: !!o.mangle, compress: o.compress ? { passes: 1 } : false, format: { comments: false } });
        output = r.code ?? '';
        if (o.mangle) notes.push('Local names were renamed: stack traces and debugging change.');
        if (o.compress) notes.push('Code was restructured (constant folding, dead code removal); behaviour is preserved by terser but test it.');
        break;
      }
      case 'whitespace':
        output = normalizeWhitespace(src, o);
        break;
    }
  } catch (e) {
    const m = (e as Error).message ?? String(e);
    const where = (e as { line?: number; col?: number }).line ? ` (line ${(e as { line: number }).line}, column ${(e as { col: number }).col})` : '';
    throw new PackError(`This is not valid ${MINIFIERS.find((x) => x.id === kind)!.name}${where}: ${m.slice(0, 200)}`);
  }
  const before = bytes(src);
  const after = bytes(output);
  return { output, before, after, saved: before ? (1 - after / before) * 100 : 0, ms: performance.now() - t0, notes };
};

/** Guess which minifier fits a text. */
export const guessMinifier = (s: string): MinifyKind => {
  const t = s.trimStart();
  if (/^[[{]/.test(t)) {
    try {
      parseValue(s, 'json');
      return 'json';
    } catch {
      /* not JSON */
    }
  }
  if (/^<!doctype html|^<html|<(div|body|head|p|span)\b/i.test(t)) return 'html';
  if (/^<\?xml|^</.test(t)) return 'xml';
  if (/^[^{}]*\{[^}]*:[^}]*;?\s*\}/.test(t) && !/\b(function|const|let|var|=>|return)\b/.test(t)) return 'css';
  if (/\b(function|const|let|var|=>|return|import|export)\b/.test(t)) return 'js';
  return 'whitespace';
};

/* ---------------- redundancy analysis ---------------- */

export interface RedundancyReport {
  lines: number;
  distinctLines: number;
  /** Bytes taken by lines that already appeared earlier. */
  duplicateLineBytes: number;
  topLines: { line: string; count: number; bytes: number }[];
  /** Share of 16-byte windows seen before (0–1): high means long repeats a compressor will find. */
  repeatedWindows: number;
  topSubstrings: { text: string; count: number }[];
  whitespaceBytes: number;
  advice: string[];
}

export const analyzeRedundancy = (text: string, maxScan = 4_000_000): RedundancyReport => {
  const s = text.length > maxScan ? text.slice(0, maxScan) : text;
  const lines = s.split(/\r?\n/);
  const counts = new Map<string, number>();
  for (const l of lines) counts.set(l, (counts.get(l) ?? 0) + 1);
  let dup = 0;
  const top: RedundancyReport['topLines'] = [];
  for (const [line, count] of counts) {
    if (count > 1 && line.trim()) {
      const b = bytes(line) + 1;
      dup += b * (count - 1);
      top.push({ line: line.length > 120 ? `${line.slice(0, 117)}…` : line, count, bytes: b * count });
    }
  }
  top.sort((a, b) => b.bytes - a.bytes);
  // repeated 16-char windows, sampled with a step to stay fast on large text
  const W = 16;
  const step = Math.max(1, Math.floor(s.length / 500_000));
  const seen = new Map<string, number>();
  let windows = 0;
  let repeats = 0;
  for (let i = 0; i + W <= s.length; i += step) {
    const w = s.substr(i, W);
    windows++;
    const n = seen.get(w);
    if (n) repeats++;
    if (seen.size < 2_000_000 || n) seen.set(w, (n ?? 0) + 1);
  }
  const subs = [...seen.entries()]
    .filter(([w, n]) => n > 2 && w.trim().length > 6)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 400);
  // drop windows that are shifts of a better one
  const topSubstrings: { text: string; count: number }[] = [];
  for (const [w, n] of subs) {
    if (topSubstrings.some((t) => t.text.includes(w.slice(2, 14)))) continue;
    topSubstrings.push({ text: w, count: n });
    if (topSubstrings.length >= 10) break;
  }
  const ws = (s.match(/[ \t\r\n]/g) ?? []).length;
  const advice: string[] = [];
  const total = bytes(s) || 1;
  if (dup / total > 0.2) advice.push(`${((dup / total) * 100).toFixed(0)}% of the bytes are lines repeated earlier. Compressors handle this well; removing duplicates only makes sense if they are not meaningful (logs often are).`);
  if (ws / total > 0.25) advice.push(`${((ws / total) * 100).toFixed(0)}% is whitespace. Minifying first usually helps fast algorithms (LZ4, Snappy) more than strong ones (Brotli, Zstandard high levels).`);
  if (windows && repeats / windows > 0.6) advice.push('Long repeats are common: high compression ratios are likely with any LZ-based algorithm.');
  if (windows && repeats / windows < 0.05 && s.length > 4096) advice.push('Almost no repeats were found: the data may already be compressed, encrypted or random, and compression will save little.');
  if (text.length > maxScan) advice.push(`Only the first ${(maxScan / 1e6).toFixed(0)} million characters were analysed.`);
  return { lines: lines.length, distinctLines: counts.size, duplicateLineBytes: dup, topLines: top.slice(0, 10), repeatedWindows: windows ? repeats / windows : 0, topSubstrings, whitespaceBytes: ws, advice };
};
