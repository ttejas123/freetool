/*
 * Ignore and normalisation rules. The original text is never changed: each line gets a comparison
 * key, and the views always show the original line. Lines whose keys match but whose text differs
 * are reported as "equal after rules", never as plain equal.
 */
import { patternProblem } from '@/lib/data/safeRegex';

/** A problem with the person's input (a bad pattern, a file that cannot be read): shown as is. */
export class CompareError extends Error {}

export const safeRegex = (pattern: string, flags: string): RegExp => {
  const problem = patternProblem(pattern, flags);
  if (problem) throw new CompareError(problem);
  return new RegExp(pattern, flags);
};

/** Why a pattern typed by the person cannot be used (too long, slow constructs, invalid), or null. */
export const patternProblemOf = (pattern: string) => patternProblem(pattern, 'gu');

export interface Replacement {
  find: string;
  replace: string;
  regex: boolean;
}

export interface Rules {
  /** Any run of spaces and tabs counts as one space; spaces at the ends of lines are ignored. */
  whitespace: boolean;
  blankLines: boolean;
  indentation: boolean;
  trailing: boolean;
  case: boolean;
  /** CRLF, CR and LF count as the same (on by default). */
  lineEndings: boolean;
  punctuation: boolean;
  comments: boolean;
  /** Compare the lines as a sorted list (for lists where order does not matter). */
  lineOrder: boolean;
  /** Words removed before comparing (whole words, case-sensitive unless `case` is on). */
  words: string[];
  /** Lines containing any of these texts are left out of the comparison. */
  lines: string[];
  /** Text matching these patterns is removed before comparing. */
  regex: string[];
  timestamps: boolean;
  uuids: boolean;
  /** Request, session, trace and correlation IDs, and long hex tokens. */
  ids: boolean;
  /** Numbers closer than this are equal (null: exact). */
  tolerance: number | null;
  replacements: Replacement[];
}

export const defaultRules = (): Rules => ({
  whitespace: false,
  blankLines: false,
  indentation: false,
  trailing: false,
  case: false,
  lineEndings: true,
  punctuation: false,
  comments: false,
  lineOrder: false,
  words: [],
  lines: [],
  regex: [],
  timestamps: false,
  uuids: false,
  ids: false,
  tolerance: null,
  replacements: [],
});

export interface Preset {
  id: string;
  name: string;
  hint: string;
  rules: Partial<Rules>;
}

export const PRESETS: Preset[] = [
  { id: 'logs', name: 'Application logs', hint: 'Times, IDs, UUIDs and spacing ignored', rules: { timestamps: true, uuids: true, ids: true, whitespace: true, blankLines: true } },
  { id: 'api', name: 'API responses', hint: 'IDs, UUIDs, times and spacing ignored', rules: { timestamps: true, uuids: true, ids: true, whitespace: true, blankLines: true, trailing: true } },
  { id: 'code', name: 'Source code', hint: 'Indentation, trailing spaces and blank lines ignored', rules: { indentation: true, trailing: true, blankLines: true } },
  { id: 'config', name: 'Configuration files', hint: 'Comments, spacing and blank lines ignored', rules: { comments: true, whitespace: true, blankLines: true, trailing: true } },
];

/** Rules with only the given changes (presets add to the defaults, not to each other). */
export const withPreset = (p: Preset): Rules => ({ ...defaultRules(), ...p.rules });

/** True when no rule would change any line (line endings are always normalised for display). */
export const isPlain = (r: Rules) => {
  const d = defaultRules();
  return (Object.keys(d) as (keyof Rules)[]).every((k) => k === 'lineEndings' || JSON.stringify(r[k]) === JSON.stringify(d[k]));
};

/** Names of the rules that are on, for reports and the "equal after rules" note. */
export const activeRuleNames = (r: Rules): string[] => {
  const out: string[] = [];
  if (r.whitespace) out.push('spacing');
  if (r.blankLines) out.push('blank lines');
  if (r.indentation) out.push('indentation');
  if (r.trailing) out.push('trailing spaces');
  if (r.case) out.push('capitals');
  if (!r.lineEndings) out.push('line endings compared');
  if (r.punctuation) out.push('punctuation');
  if (r.comments) out.push('comments');
  if (r.lineOrder) out.push('line order');
  if (r.words.length) out.push(`${r.words.length} word${r.words.length > 1 ? 's' : ''}`);
  if (r.lines.length) out.push(`lines containing ${r.lines.length} text${r.lines.length > 1 ? 's' : ''}`);
  if (r.regex.length) out.push(`${r.regex.length} pattern${r.regex.length > 1 ? 's' : ''}`);
  if (r.timestamps) out.push('timestamps');
  if (r.uuids) out.push('UUIDs');
  if (r.ids) out.push('request and session IDs');
  if (r.tolerance !== null) out.push(`numbers within ${r.tolerance}`);
  if (r.replacements.length) out.push(`${r.replacements.length} replacement${r.replacements.length > 1 ? 's' : ''}`);
  return out;
};

/* ---------------- patterns ---------------- */

// ISO 8601 and common log formats: 2024-03-10T12:34:56.789Z, 2024-03-10 12:34:56,789, 10/Mar/2024:12:34:56 +0000, Mar 10 12:34:56, 12:34:56.789
const TIMESTAMP =
  /\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:[.,]\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})?\b|\b\d{1,2}\/[A-Z][a-z]{2}\/\d{4}:\d{2}:\d{2}:\d{2}(?: [+-]\d{4})?|\b[A-Z][a-z]{2} +\d{1,2} \d{2}:\d{2}:\d{2}\b|\b\d{4}-\d{2}-\d{2}\b|\b\d{2}:\d{2}:\d{2}(?:[.,]\d{1,9})?\b|\b1[5-9]\d{8}(?:\d{3})?\b/g;
const UUID = /\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b/g;
// key=value or "key": "value" for id-like keys, then bare long hex / base64-ish tokens
const ID_KEYED = /\b((?:request|req|session|sess|trace|span|correlation|corr|transaction|txn|x-request|x-correlation|x-trace)[-_ ]?id|sid|rid|tid|pid)(["']?\s*[:=]\s*["']?)([\w.-]{3,})/gi;
const ID_TOKEN = /\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{16,}\b/gi;
const NUMBER = /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
const PUNCT = /[\p{P}\p{S}]/gu;

export const TIMESTAMP_PLACEHOLDER = '⟨time⟩';
export const UUID_PLACEHOLDER = '⟨uuid⟩';
export const ID_PLACEHOLDER = '⟨id⟩';
export const NUMBER_PLACEHOLDER = '⟨n⟩';

/* ---------------- comments ---------------- */

export type CommentStyle = 'c' | 'hash' | 'sql' | 'html' | 'none';

/** Comment style for a language id (see code.ts). */
export const commentStyle = (lang?: string): CommentStyle => {
  if (!lang) return 'c';
  if (['python', 'ruby', 'bash', 'yaml', 'toml', 'ini', 'perl', 'r', 'dockerfile', 'makefile', 'properties', 'env'].includes(lang)) return 'hash';
  if (lang === 'sql') return 'sql';
  if (lang === 'html' || lang === 'xml' || lang === 'markdown') return 'html';
  if (lang === 'json' || lang === 'csv' || lang === 'text') return 'none';
  return 'c';
};

/**
 * Removes comments, keeping line breaks so line numbers still match. Strings are respected for the
 * C family (quotes, backticks) so "http://x" is not cut. Block comments that span lines leave the
 * lines empty.
 */
export const stripComments = (text: string, style: CommentStyle): string => {
  if (style === 'none') return text;
  if (style === 'html') return text.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ''));
  let out = '';
  let i = 0;
  const n = text.length;
  const lineMark = style === 'hash' ? '#' : style === 'sql' ? '--' : '//';
  while (i < n) {
    const c = text[i];
    if (c === '"' || c === "'" || (c === '`' && style === 'c')) {
      // copy a string literal
      const q = c;
      out += c;
      i++;
      while (i < n && text[i] !== q && text[i] !== '\n') {
        if (text[i] === '\\' && i + 1 < n) {
          out += text[i] + text[i + 1];
          i += 2;
          continue;
        }
        out += text[i++];
      }
      if (i < n && text[i] === q) out += text[i++];
      continue;
    }
    if (text.startsWith(lineMark, i) && !(style === 'hash' && i > 0 && /[\w$]/.test(text[i - 1]) && text[i - 1] !== ' ')) {
      // shebang lines (#!) stay
      if (style === 'hash' && text[i + 1] === '!' && i === 0) {
        out += c;
        i++;
        continue;
      }
      while (i < n && text[i] !== '\n') i++;
      continue;
    }
    if ((style === 'c' || style === 'sql') && text.startsWith('/*', i)) {
      const end = text.indexOf('*/', i + 2);
      const stop = end < 0 ? n : end + 2;
      out += text.slice(i, stop).replace(/[^\n]/g, '');
      i = stop;
      continue;
    }
    out += c;
    i++;
  }
  return out;
};

/* ---------------- normalisation ---------------- */

export interface Compiled {
  rules: Rules;
  regex: RegExp[];
  words: RegExp | null;
  replacements: { re: RegExp | null; find: string; replace: string }[];
  linesLower: string[];
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Checks and compiles the rules once; throws a readable error for an unsafe or invalid pattern. */
export const compileRules = (r: Rules): Compiled => {
  const flags = r.case ? 'gi' : 'g';
  const words = r.words.map((w) => w.trim()).filter(Boolean);
  return {
    rules: r,
    regex: r.regex.filter((p) => p.trim()).map((p) => safeRegex(p, flags)),
    words: words.length ? new RegExp(`(?<![\\p{L}\\p{N}_])(?:${words.map(escapeRe).join('|')})(?![\\p{L}\\p{N}_])`, r.case ? 'giu' : 'gu') : null,
    replacements: r.replacements.filter((x) => x.find).map((x) => ({ re: x.regex ? safeRegex(x.find, flags) : null, find: x.find, replace: x.replace })),
    linesLower: r.lines.map((l) => l.trim()).filter(Boolean).map((l) => (r.case ? l.toLowerCase() : l)),
  };
};

/** Cells longer than this skip the pattern rules (they still get the simple rules). */
const MAX_PATTERN_LINE = 100_000;

/** The comparison key of one line, or null when the line is left out of the comparison. */
export const lineKey = (line: string, c: Compiled): string | null => {
  const r = c.rules;
  let s = line;
  if (c.linesLower.length) {
    const probe = r.case ? s.toLowerCase() : s;
    if (c.linesLower.some((l) => probe.includes(l))) return null;
  }
  if (s.length <= MAX_PATTERN_LINE) {
    for (const x of c.replacements) s = x.re ? s.replace(x.re, x.replace) : s.split(x.find).join(x.replace);
    for (const re of c.regex) s = s.replace(re, '');
    if (r.timestamps) s = s.replace(TIMESTAMP, TIMESTAMP_PLACEHOLDER);
    if (r.uuids) s = s.replace(UUID, UUID_PLACEHOLDER);
    if (r.ids) s = s.replace(ID_KEYED, (_m, k: string, sep: string) => `${k}${sep}${ID_PLACEHOLDER}`).replace(ID_TOKEN, ID_PLACEHOLDER);
    if (c.words) s = s.replace(c.words, '');
  }
  if (r.case) s = s.toLowerCase();
  if (r.punctuation) s = s.replace(PUNCT, '');
  if (r.indentation) s = s.replace(/^[ \t]+/, '');
  if (r.trailing) s = s.replace(/[ \t]+$/, '');
  if (r.whitespace) s = s.replace(/[ \t\u00a0\u3000]+/g, ' ').trim();
  if (!r.lineEndings) s = s.replace(/\r$/, '⏎');
  if (r.blankLines && !s.trim()) return null;
  return s;
};

/** Numbers in a key, for tolerance checks. */
export const numbersIn = (s: string) => (s.match(NUMBER) ?? []).map(Number);

/** Two keys are equal, or equal apart from numbers that differ by no more than the tolerance. */
export const keysEqual = (a: string, b: string, tolerance: number | null): boolean => {
  if (a === b) return true;
  if (tolerance === null) return false;
  if (a.replace(NUMBER, NUMBER_PLACEHOLDER) !== b.replace(NUMBER, NUMBER_PLACEHOLDER)) return false;
  const na = numbersIn(a);
  const nb = numbersIn(b);
  return na.length === nb.length && na.every((x, i) => Math.abs(x - nb[i]) <= tolerance + 1e-12);
};

/** Splits text into lines, keeping a CR at the end of a line when line endings are compared. */
export const splitLines = (text: string, keepCR = false): string[] => {
  if (!text) return [];
  const parts = keepCR ? text.split('\n') : text.split(/\r\n|\r|\n/);
  if (parts[parts.length - 1] === '') parts.pop();
  return parts;
};

export interface Prepared {
  /** Original lines, as shown. */
  lines: string[];
  /** Keys of the lines that take part, with the index of their original line. */
  keys: string[];
  index: number[];
  /** Original lines left out (blank or matching "ignore lines"). */
  skipped: number;
}

/** Original lines and their comparison keys. Comments are stripped per line style before keys are made. */
export const prepareText = (text: string, c: Compiled, commentLang?: string): Prepared => {
  const r = c.rules;
  const lines = splitLines(text, !r.lineEndings);
  const source = r.comments ? splitLines(stripComments(lines.join('\n'), commentStyle(commentLang)), !r.lineEndings) : lines;
  const keys: string[] = [];
  const index: number[] = [];
  let skipped = 0;
  for (let i = 0; i < lines.length; i++) {
    const src = source[i] ?? '';
    // a line that held only a comment is left out, like a blank line
    if (r.comments && !src.trim() && lines[i].trim()) {
      skipped++;
      continue;
    }
    const k = lineKey(src, c);
    if (k === null) {
      skipped++;
      continue;
    }
    keys.push(k);
    index.push(i);
  }
  if (r.lineOrder) {
    const order = keys.map((_, i) => i).sort((x, y) => (keys[x] < keys[y] ? -1 : keys[x] > keys[y] ? 1 : x - y));
    return { lines, keys: order.map((i) => keys[i]), index: order.map((i) => index[i]), skipped };
  }
  return { lines, keys, index, skipped };
};
