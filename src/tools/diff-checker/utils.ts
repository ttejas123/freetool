/* Diff helpers: aligned rows for line view, inline parts for word / letter view, stats and patches. */
import { createTwoFilesPatch, diffChars, diffLines, diffWords, type Change } from 'diff';

export type Granularity = 'lines' | 'words' | 'chars';

export interface DiffOptions {
  ignoreSpace: boolean;
  ignoreCase: boolean;
  ignoreBlank: boolean;
  json: boolean;
  sortLines: boolean;
}

export function formatJsonIfValid(input: string): string {
  try {
    return JSON.stringify(sortKeys(JSON.parse(input)), null, 2);
  } catch {
    return input;
  }
}

const sortKeys = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, sortKeys((v as Record<string, unknown>)[k])]));
  return v;
};

/** Kept for other callers: format JSON when asked, otherwise leave the text alone. */
export function formatInput(input: string, isJson: boolean): string {
  if (!input.trim()) return '';
  return isJson ? formatJsonIfValid(input) : input;
}

/** Text as it will be compared (JSON formatted with sorted keys, blank lines dropped, lines sorted). */
export const prepare = (t: string, o: DiffOptions) => {
  let s = t.replace(/\r\n?/g, '\n');
  if (o.json) s = formatJsonIfValid(s);
  if (o.ignoreBlank) s = s.split('\n').filter((l) => l.trim()).join('\n');
  if (o.sortLines) s = s.split('\n').sort((a, b) => a.localeCompare(b)).join('\n');
  return s;
};

export interface Side {
  n: number;
  text: string;
}
export interface Row {
  type: 'same' | 'add' | 'del' | 'change';
  left?: Side;
  right?: Side;
}

/** Share of words two lines have in common (0–1). */
const similarity = (a: string, b: string) => {
  const wa = a.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const wb = b.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  if (!wa.length || !wb.length) return a.trim() === b.trim() ? 1 : 0;
  const set = new Set(wb);
  let same = 0;
  for (const w of wa) if (set.has(w)) same++;
  return (2 * same) / (wa.length + wb.length);
};

const lines = (v: string) => {
  const l = v.split('\n');
  if (l[l.length - 1] === '') l.pop();
  return l;
};

/** Line diff as aligned rows: a removed block followed by an added block pairs up as "change" rows. */
const rawRows = (a: string, b: string, ignoreSpace: boolean): Row[] => {
  const parts: Change[] = diffLines(a, b, { ignoreWhitespace: ignoreSpace });
  const rows: Row[] = [];
  let ln = 1;
  let rn = 1;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (!p.added && !p.removed) {
      for (const t of lines(p.value)) rows.push({ type: 'same', left: { n: ln++, text: t }, right: { n: rn++, text: t } });
      continue;
    }
    if (p.removed && parts[i + 1]?.added) {
      // pair each removed line with the added line it most resembles (in order); the rest are plain adds / removes
      const del = lines(p.value);
      const add = lines(parts[i + 1].value);
      let j = 0;
      for (const d of del) {
        let best = -1;
        let score = 0.3;
        for (let k = j; k < add.length && k < j + 50; k++) {
          const sc = similarity(d, add[k]);
          if (sc > score) {
            score = sc;
            best = k;
          }
        }
        if (best < 0) {
          rows.push({ type: 'del', left: { n: ln++, text: d } });
          continue;
        }
        while (j < best) rows.push({ type: 'add', right: { n: rn++, text: add[j++] } });
        rows.push({ type: 'change', left: { n: ln++, text: d }, right: { n: rn++, text: add[j++] } });
      }
      while (j < add.length) rows.push({ type: 'add', right: { n: rn++, text: add[j++] } });
      i++;
      continue;
    }
    for (const t of lines(p.value)) rows.push(p.removed ? { type: 'del', left: { n: ln++, text: t } } : { type: 'add', right: { n: rn++, text: t } });
  }
  return rows;
};

/**
 * Aligned rows. Capitals are ignored by comparing lower-case copies; either way each side shows its
 * own original line (by line number), so "ignore spaces" doesn't show one side's spacing on both.
 */
export const lineRows = (a: string, b: string, o: DiffOptions): Row[] => {
  const la = lines(a + '\n');
  const lb = lines(b + '\n');
  const rows = o.ignoreCase ? rawRows(a.toLowerCase(), b.toLowerCase(), o.ignoreSpace) : rawRows(a, b, o.ignoreSpace);
  return rows.map((r) => ({
    ...r,
    left: r.left && { n: r.left.n, text: la[r.left.n - 1] ?? r.left.text },
    right: r.right && { n: r.right.n, text: lb[r.right.n - 1] ?? r.right.text },
  }));
};

/** Word or letter parts for one changed line, or for the whole text in word / letter view. */
export const inlineParts = (a: string, b: string, g: 'words' | 'chars', o: Pick<DiffOptions, 'ignoreCase'>): Change[] =>
  (g === 'words' ? diffWords(a, b, { ignoreCase: o.ignoreCase }) : diffChars(a, b, { ignoreCase: o.ignoreCase })) as Change[];

/** Rows with long unchanged runs folded to `context` lines on each side. */
export type Shown = Row | { type: 'fold'; count: number; at: number };
export const fold = (rows: Row[], context: number): Shown[] => {
  const out: Shown[] = [];
  let i = 0;
  while (i < rows.length) {
    if (rows[i].type !== 'same') {
      out.push(rows[i++]);
      continue;
    }
    let j = i;
    while (j < rows.length && rows[j].type === 'same') j++;
    const run = j - i;
    const head = i === 0 ? 0 : context;
    const tail = j === rows.length ? 0 : context;
    if (run > head + tail + 1) {
      for (let k = i; k < i + head; k++) out.push(rows[k]);
      out.push({ type: 'fold', count: run - head - tail, at: i + head });
      for (let k = j - tail; k < j; k++) out.push(rows[k]);
    } else for (let k = i; k < j; k++) out.push(rows[k]);
    i = j;
  }
  return out;
};

export interface DiffStats {
  added: number;
  removed: number;
  changed: number;
  same: number;
  similarity: number;
}
export const diffStats = (rows: Row[]): DiffStats => {
  const s = { added: 0, removed: 0, changed: 0, same: 0 };
  for (const r of rows) {
    if (r.type === 'add') s.added++;
    else if (r.type === 'del') s.removed++;
    else if (r.type === 'change') s.changed++;
    else s.same++;
  }
  const total = s.same * 2 + s.added + s.removed + s.changed * 2;
  return { ...s, similarity: total ? Math.round(((s.same * 2) / total) * 100) : 100 };
};

/** Unified diff ("patch") that git and other tools understand. */
export const patch = (a: string, b: string, nameA = 'original.txt', nameB = 'changed.txt') => createTwoFilesPatch(nameA, nameB, a, b, '', '', { context: 3 });

export const SAMPLE_A = `Freetool Coffee — menu
Flat white  180
Cold brew   200
Masala chai 90
Open 8 am to 8 pm
Card and UPI accepted`;
export const SAMPLE_B = `Freetool Coffee — menu
Flat white  180
Cold brew   220
Masala chai 90
Iced latte  210
Open 8 am to 10 pm
Card and UPI accepted`;
