/*
 * Case changes. Writing cases keep your lines and spacing; code cases turn each line into one name,
 * so a list of labels becomes a list of variables.
 */

export type CaseId =
  | 'sentence'
  | 'lower'
  | 'upper'
  | 'title'
  | 'capitalized'
  | 'camel'
  | 'pascal'
  | 'snake'
  | 'kebab'
  | 'constant'
  | 'dot'
  | 'path'
  | 'alternating'
  | 'inverse'
  | 'reverse';

/** Words where title case keeps them small (unless first or last). */
const MINOR = new Set(
  'a an and as at but by en for from if in into nor of off on onto or per so the to up via vs with yet'.split(' '),
);

const capFirst = (w: string) => (w ? w.charAt(0).toUpperCase() + w.slice(1) : w);

/** Splits "XMLHttpRequest v2_final-name" into XML, Http, Request, v2, final, name. */
export const words = (line: string) =>
  line.replace(/['’]/g, '').match(/\p{Lu}+(?=\p{Lu}\p{Ll})|\p{Lu}?\p{Ll}+\p{N}*|\p{Lu}+\p{N}*|\p{N}+|\p{L}+/gu) ?? [];

const perLine = (text: string, fn: (line: string) => string) => text.split('\n').map(fn).join('\n');
const joinWords = (sep: string, upper = false) => (text: string) =>
  perLine(text, (l) => words(l).map((w) => (upper ? w.toUpperCase() : w.toLowerCase())).join(sep));

export const toUpperCase = (s: string) => s.toUpperCase();
export const toLowerCase = (s: string) => s.toLowerCase();

export const toSentenceCase = (s: string) =>
  s
    .toLowerCase()
    .replace(/(^\s*|[.!?]\s+|\n\s*)(\p{L})/gu, (_, pre, ch) => pre + ch.toUpperCase())
    .replace(/(^|[^\p{L}])i(?=[^\p{L}]|$)/gu, '$1I')
    .replace(/(^|[^\p{L}])i(['’])/gu, '$1I$2');

/** Every word starts with a capital. */
export const toCapitalizedCase = (s: string) => s.toLowerCase().replace(/(?<=^|[\s\-(["“‘/]|(?:^|\s)')\p{L}/gu, (ch) => ch.toUpperCase());

/** Headline style: small words like "of" and "the" stay small, except at the start, the end, or after a colon. */
export const toTitleCase = (s: string) =>
  perLine(s, (line) => {
    const parts = line.toLowerCase().split(/(\s+)/);
    const idx = parts.map((p, i) => (p.trim() ? i : -1)).filter((i) => i >= 0);
    const first = idx[0];
    const last = idx[idx.length - 1];
    return parts
      .map((p, i) => {
        if (!p.trim()) return p;
        const bare = p.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');
        const prev = idx[idx.indexOf(i) - 1];
        const afterColon = prev !== undefined && /[:.!?]$/.test(parts[prev]);
        if (i !== first && i !== last && !afterColon && MINOR.has(bare)) return p;
        return p.replace(/\p{L}/u, (c) => c.toUpperCase()).replace(/-(\p{L})/gu, (_, c) => '-' + c.toUpperCase());
      })
      .join('');
  });

export const toCamelCase = (s: string) =>
  perLine(s, (l) =>
    words(l)
      .map((w, i) => (i === 0 ? w.toLowerCase() : capFirst(w.toLowerCase())))
      .join(''),
  );
export const toPascalCase = (s: string) => perLine(s, (l) => words(l).map((w) => capFirst(w.toLowerCase())).join(''));
export const toSnakeCase = joinWords('_');
export const toKebabCase = joinWords('-');
export const toConstantCase = joinWords('_', true);
export const toDotCase = joinWords('.');
export const toPathCase = joinWords('/');

export const toAlternatingCase = (s: string) => {
  let n = 0;
  return s.replace(/\p{L}/gu, (c) => (n++ % 2 ? c.toUpperCase() : c.toLowerCase()));
};
export const toInverseCase = (s: string) => s.replace(/\p{L}/gu, (c) => (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase()));
/** Reverses by characters people see, so emoji and accents stay whole. */
export const reverseText = (s: string) => {
  const seg = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
  return (seg ? Array.from(seg.segment(s), (x) => x.segment) : Array.from(s)).reverse().join('');
};

export const CONVERT: Record<CaseId, (s: string) => string> = {
  sentence: toSentenceCase,
  lower: toLowerCase,
  upper: toUpperCase,
  title: toTitleCase,
  capitalized: toCapitalizedCase,
  camel: toCamelCase,
  pascal: toPascalCase,
  snake: toSnakeCase,
  kebab: toKebabCase,
  constant: toConstantCase,
  dot: toDotCase,
  path: toPathCase,
  alternating: toAlternatingCase,
  inverse: toInverseCase,
  reverse: reverseText,
};

/** Tidy spaces: one space between words, no spaces at line ends, at most one empty line. */
export const cleanSpaces = (s: string) =>
  s
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

export const removeEmptyLines = (s: string) =>
  s
    .split('\n')
    .filter((l) => l.trim())
    .join('\n');

export const stats = (s: string) => ({
  characters: Array.from(s).length,
  words: s.match(/\S+/g)?.length ?? 0,
  lines: s ? s.split('\n').length : 0,
  paragraphs: s.split(/\n\s*\n/).filter((p) => p.trim()).length,
});

export const uniqueLines = (s: string) => Array.from(new Set(s.split('\n'))).join('\n');
export const sortLines = (s: string) =>
  s
    .split('\n')
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true }))
    .join('\n');

/** Extra counts for the Counts panel. */
export const moreStats = (s: string) => {
  const words = s.match(/\S+/g)?.length ?? 0;
  const minutes = (n: number) => (n === 0 ? '0 min' : n < 1 ? 'under 1 min' : `${Math.round(n)} min`);
  return {
    noSpaces: Array.from(s.replace(/\s/g, '')).length,
    sentences: s.split(/[.!?]+(?:\s|$)/).filter((x) => /\p{L}|\p{N}/u.test(x)).length,
    reading: minutes(words / 230),
    speaking: minutes(words / 150),
  };
};
