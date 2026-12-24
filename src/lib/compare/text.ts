/*
 * Text comparison: aligned rows for side-by-side and unified views, flowing parts for word,
 * character, sentence and paragraph views, moved blocks, statistics and patches.
 *
 * Lines are compared by their keys from rules.ts; the rows always carry the original lines, and a
 * row whose keys match but whose text differs is marked `ignored` ("equal after rules").
 */
import { applyPatch, createTwoFilesPatch, diffArrays, diffChars, diffWords, diffWordsWithSpace, parsePatch, reversePatch, structuredPatch, type StructuredPatch } from 'diff';
import { diffLines } from './anchored';
import { CompareError, compileRules, defaultRules, keysEqual, prepareText, splitLines, type Rules } from './rules';

export type Granularity = 'lines' | 'words' | 'chars' | 'sentences' | 'paragraphs';

export interface Side {
  /** 1-based line number in the original text. */
  n: number;
  text: string;
}

export type RowType = 'same' | 'add' | 'del' | 'change';

export interface Row {
  type: RowType;
  left?: Side;
  right?: Side;
  /** Keys equal, text different: equal only because of the ignore rules. */
  ignored?: boolean;
  /** Part of a block that was moved: the same id on the removed and the added side. */
  move?: number;
}

export interface TextStats {
  added: number;
  removed: number;
  /** Lines changed in place (shown side by side). */
  changed: number;
  same: number;
  /** Lines equal only after the ignore rules. */
  ignored: number;
  /** Lines inside moved blocks (counted once per side in added/removed too). */
  moved: number;
  /** Lines left out by the rules (blank lines, ignored lines). */
  skippedLeft: number;
  skippedRight: number;
  /** 0–100: share of lines (both sides) that are unchanged. */
  similarity: number;
  /** True when every line is equal after the rules. */
  identical: boolean;
  /** True when the texts are byte-for-byte the same. */
  exact: boolean;
}

export interface TextOptions {
  rules?: Rules;
  /** Language id for comment stripping (code.ts). */
  lang?: string;
  /** Find moved blocks (at least this many non-blank lines; 0 turns it off). */
  moveMin?: number;
  /** Give up after this many milliseconds (the result is then marked `partial`). */
  timeout?: number;
}

export interface TextResult {
  rows: Row[];
  stats: TextStats;
  /** The diff ran out of time and fell back to a coarser comparison. */
  partial: boolean;
}

/** Share of words two lines have in common (0–1). */
const wordsOf = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
export const lineSimilarity = (a: string, b: string, wa: string[] = wordsOf(a), wb: string[] = wordsOf(b)) => {
  if (!wa.length || !wb.length) return a.trim() === b.trim() ? 1 : 0;
  const count = new Map<string, number>();
  for (const w of wb) count.set(w, (count.get(w) ?? 0) + 1);
  let same = 0;
  for (const w of wa) {
    const c = count.get(w);
    if (c) {
      same++;
      count.set(w, c - 1);
    }
  }
  return (2 * same) / (wa.length + wb.length);
};

/** Pairs removed lines with the added lines they most resemble, in order; the rest stay adds / removes. */
const pairBlock = (del: Side[], add: Side[], out: Row[]) => {
  let j = 0;
  // look ahead up to 50 added lines, fewer in huge blocks so pairing stays near-linear
  const ahead = Math.max(2, Math.min(50, Math.floor(400_000 / Math.max(1, del.length))));
  const words = new Map<number, string[]>();
  const wordsAt = (k: number) => {
    let w = words.get(k);
    if (!w) words.set(k, (w = wordsOf(add[k].text)));
    return w;
  };
  for (const d of del) {
    let best = -1;
    let score = 0.3;
    const wd = wordsOf(d.text);
    for (let k = j; k < add.length && k < j + ahead; k++) {
      const sc = lineSimilarity(d.text, add[k].text, wd, wordsAt(k));
      if (sc > score) {
        score = sc;
        best = k;
      }
    }
    if (best < 0) {
      out.push({ type: 'del', left: d });
      continue;
    }
    while (j < best) out.push({ type: 'add', right: add[j++] });
    out.push({ type: 'change', left: d, right: add[j++] });
  }
  while (j < add.length) out.push({ type: 'add', right: add[j++] });
};

/** Marks removed and added runs of identical lines as moves (blocks of at least `min` non-blank lines). */
const findMoves = (rows: Row[], min: number) => {
  if (min <= 0) return 0;
  type Block = { start: number; end: number; key: string; blank: number };
  const blocks = (type: 'del' | 'add'): Block[] => {
    const out: Block[] = [];
    let i = 0;
    while (i < rows.length) {
      if (rows[i].type !== type) {
        i++;
        continue;
      }
      let j = i;
      while (j < rows.length && rows[j].type === type) j++;
      const texts = rows.slice(i, j).map((r) => (type === 'del' ? r.left!.text : r.right!.text).trim());
      const nonBlank = texts.filter(Boolean).length;
      if (nonBlank >= min) out.push({ start: i, end: j, key: texts.join('\n'), blank: texts.length - nonBlank });
      i = j;
    }
    return out;
  };
  const adds = new Map<string, Block[]>();
  for (const b of blocks('add')) adds.set(b.key, [...(adds.get(b.key) ?? []), b]);
  let id = 0;
  let moved = 0;
  for (const d of blocks('del')) {
    const list = adds.get(d.key);
    if (!list?.length) continue;
    const a = list.shift()!;
    id++;
    for (let k = d.start; k < d.end; k++) rows[k].move = id;
    for (let k = a.start; k < a.end; k++) rows[k].move = id;
    moved += d.end - d.start;
  }
  return moved;
};

const sideOf = (lines: string[], i: number): Side => ({ n: i + 1, text: lines[i] ?? '' });

/**
 * Aligned rows for two texts. Lines left out by the rules (blank lines, ignored lines) are shown as
 * unchanged on their own side so line numbers stay continuous.
 */
export const compareText = (a: string, b: string, o: TextOptions = {}): TextResult => {
  const rules = o.rules ?? defaultRules();
  const compiled = compileRules(rules);
  const pa = prepareText(a, compiled, o.lang);
  const pb = prepareText(b, compiled, o.lang);
  const tol = rules.tolerance;
  let partial = false;
  const opts = { comparator: (x: string, y: string) => keysEqual(x, y, tol), timeout: o.timeout ?? 8000 } as const;
  let parts = diffLines(pa.keys, pb.keys, opts);
  if (!parts) {
    // out of time: compare as one removed block and one added block (still exact, just coarse)
    partial = true;
    parts = [
      { value: pa.keys, removed: true, added: false, count: pa.keys.length },
      { value: pb.keys, added: true, removed: false, count: pb.keys.length },
    ];
  }

  const rows: Row[] = [];
  let ia = 0; // position in keys
  let ib = 0;
  let la = 0; // next original line not yet shown
  let lb = 0;
  // lines skipped by the rules before original line `upTo` are shown as plain unchanged on their side
  const flushSkipped = (upToA: number, upToB: number) => {
    while (la < upToA || lb < upToB) {
      const l = la < upToA ? sideOf(pa.lines, la++) : undefined;
      const r = lb < upToB ? sideOf(pb.lines, lb++) : undefined;
      if (l && r) rows.push({ type: 'same', left: l, right: r, ignored: l.text !== r.text || undefined });
      else if (l) rows.push({ type: 'same', left: l, ignored: true });
      else if (r) rows.push({ type: 'same', right: r, ignored: true });
    }
  };
  const ordered = !rules.lineOrder;
  for (let p = 0; p < parts.length; p++) {
    const part = parts[p];
    const n = part.count ?? part.value.length;
    if (!part.added && !part.removed) {
      for (let k = 0; k < n; k++) {
        const ka = pa.index[ia++];
        const kb = pb.index[ib++];
        if (ordered) flushSkipped(ka, kb);
        const l = sideOf(pa.lines, ka);
        const r = sideOf(pb.lines, kb);
        if (ordered) {
          la = ka + 1;
          lb = kb + 1;
        }
        rows.push({ type: 'same', left: l, right: r, ignored: l.text !== r.text || undefined });
      }
      continue;
    }
    const next = parts[p + 1];
    const del: Side[] = [];
    const add: Side[] = [];
    const take = (count: number, which: 'a' | 'b') => {
      for (let k = 0; k < count; k++) {
        if (which === 'a') {
          const ka = pa.index[ia++];
          if (ordered) {
            flushSkipped(ka, lb);
            la = ka + 1;
          }
          del.push(sideOf(pa.lines, ka));
        } else {
          const kb = pb.index[ib++];
          if (ordered) {
            flushSkipped(la, kb);
            lb = kb + 1;
          }
          add.push(sideOf(pb.lines, kb));
        }
      }
    };
    if (part.removed && next?.added) {
      take(n, 'a');
      take(next.count ?? next.value.length, 'b');
      p++;
      pairBlock(del, add, rows);
    } else if (part.removed) {
      take(n, 'a');
      for (const d of del) rows.push({ type: 'del', left: d });
    } else {
      take(n, 'b');
      for (const d of add) rows.push({ type: 'add', right: d });
    }
  }
  if (ordered) flushSkipped(pa.lines.length, pb.lines.length);

  const moved = findMoves(rows, o.moveMin ?? 3);
  const s = { added: 0, removed: 0, changed: 0, same: 0, ignored: 0 };
  for (const r of rows) {
    if (r.type === 'add') s.added++;
    else if (r.type === 'del') s.removed++;
    else if (r.type === 'change') s.changed++;
    else {
      s.same++;
      if (r.ignored) s.ignored++;
    }
  }
  const total = pa.lines.length + pb.lines.length;
  const sameLines = rows.reduce((acc, r) => acc + (r.type === 'same' ? (r.left ? 1 : 0) + (r.right ? 1 : 0) : 0), 0);
  return {
    rows,
    partial,
    stats: {
      ...s,
      moved,
      skippedLeft: pa.skipped,
      skippedRight: pb.skipped,
      similarity: total ? Math.round((sameLines / total) * 1000) / 10 : 100,
      identical: s.added + s.removed + s.changed === 0,
      exact: a === b,
    },
  };
};

/* ---------------- flowing views ---------------- */

export interface Part {
  value: string;
  added?: boolean;
  removed?: boolean;
}

const SENTENCE = /[^.!?。！？\n]+(?:[.!?。！？]+["'”’)\]]*|\n|$)\s*/gu;

/** Splits text into sentences (keeping their spacing), for sentence view. */
export const sentences = (t: string) => t.match(SENTENCE)?.filter((x) => x.length) ?? [];
/** Splits text into paragraphs (text between blank lines, keeping the blank lines). */
export const paragraphs = (t: string) => t.split(/(?<=\n[ \t]*\n)/);

const MAX_INLINE = 400_000;

/** Flowing parts for word, character, sentence or paragraph view. Character view is capped for speed. */
export const inlineDiff = (a: string, b: string, g: Exclude<Granularity, 'lines'>, o: { ignoreCase?: boolean; ignoreSpace?: boolean } = {}): Part[] => {
  if (g === 'chars' && a.length + b.length > MAX_INLINE) throw new CompareError('These texts are too long to compare letter by letter. Use words or lines.');
  if (g === 'words') return (o.ignoreSpace ? diffWords(a, b, { ignoreCase: o.ignoreCase }) : diffWordsWithSpace(a, b, { ignoreCase: o.ignoreCase })) as Part[];
  if (g === 'chars') return diffChars(a, b, { ignoreCase: o.ignoreCase }) as Part[];
  const split = g === 'sentences' ? sentences : paragraphs;
  const norm = (x: string) => {
    let s = o.ignoreCase ? x.toLowerCase() : x;
    if (o.ignoreSpace) s = s.replace(/\s+/g, ' ').trim();
    return s;
  };
  const parts = diffArrays(split(a), split(b), { comparator: (x, y) => norm(x) === norm(y) });
  return parts.map((p) => ({ value: p.value.join(''), added: p.added || undefined, removed: p.removed || undefined }));
};

/** Word-level marks inside one changed line (null when the line is too long to be worth it). */
export const lineMarks = (a: string, b: string, ignoreCase = false): Part[] | null =>
  a.length + b.length > 4000 ? null : (diffWordsWithSpace(a, b, { ignoreCase }) as Part[]);

/** Picks a view for two texts: letters for short single values, words for prose, lines otherwise. */
export const smartGranularity = (a: string, b: string): Granularity => {
  const la = splitLines(a).length;
  const lb = splitLines(b).length;
  if (la <= 1 && lb <= 1) return a.length + b.length <= 200 && !/\s/.test(a + b) ? 'chars' : 'words';
  const avg = (a.length + b.length) / Math.max(1, la + lb);
  // long lines with sentence punctuation read as prose
  if (avg > 160 && /[.!?]\s/.test(a + b)) return la + lb <= 40 ? 'words' : 'sentences';
  return 'lines';
};

/* ---------------- folding and navigation ---------------- */

export type Shown = { kind: 'row'; row: Row; at: number } | { kind: 'fold'; count: number; at: number };

/** Rows with long unchanged runs folded down to `context` lines around each change. `open` holds unfolded run starts. */
export const foldRows = (rows: Row[], context: number, open: ReadonlySet<number> = new Set()): Shown[] => {
  const out: Shown[] = [];
  let i = 0;
  const isSame = (r: Row) => r.type === 'same' && !r.ignored;
  while (i < rows.length) {
    if (!isSame(rows[i])) {
      out.push({ kind: 'row', row: rows[i], at: i });
      i++;
      continue;
    }
    let j = i;
    while (j < rows.length && isSame(rows[j])) j++;
    const head = i === 0 ? 0 : context;
    const tail = j === rows.length ? 0 : context;
    if (context >= 0 && j - i > head + tail + 1 && !open.has(i + head)) {
      for (let k = i; k < i + head; k++) out.push({ kind: 'row', row: rows[k], at: k });
      out.push({ kind: 'fold', count: j - i - head - tail, at: i + head });
      for (let k = j - tail; k < j; k++) out.push({ kind: 'row', row: rows[k], at: k });
    } else for (let k = i; k < j; k++) out.push({ kind: 'row', row: rows[k], at: k });
    i = j;
  }
  return out;
};

/** Index of the first row of every change block (a run of non-same rows), for next / previous. */
export const changeBlocks = (rows: Row[]): number[] => {
  const out: number[] = [];
  for (let i = 0; i < rows.length; i++) if (rows[i].type !== 'same' && (i === 0 || rows[i - 1].type === 'same')) out.push(i);
  return out;
};

/* ---------------- patches ---------------- */

export interface PatchOptions {
  nameA?: string;
  nameB?: string;
  context?: number;
  /** Git-style headers: diff --git a/… b/… and a/ b/ prefixes. */
  git?: boolean;
}

/** Unified diff of the original texts. */
export const unifiedPatch = (a: string, b: string, o: PatchOptions = {}): string => {
  const nameA = o.nameA || 'original.txt';
  const nameB = o.nameB || 'changed.txt';
  if (a === b) return '';
  const body = createTwoFilesPatch(o.git ? `a/${nameA}` : nameA, o.git ? `b/${nameB}` : nameB, a, b, undefined, undefined, { context: o.context ?? 3 });
  // jsdiff writes a "===" separator line first; git and patch(1) do not need it
  const lines = body.split('\n').filter((l, i) => !(i === 0 && l.startsWith('Index:')) && !(i <= 1 && /^=+$/.test(l)));
  return (o.git ? `diff --git a/${nameA} b/${nameB}\n` : '') + lines.join('\n');
};

export interface PatchInfo {
  files: { oldName: string; newName: string; hunks: number; added: number; removed: number }[];
}

/** Reads a unified diff for preview. Throws a readable error when it is not a patch. */
export const readPatch = (patchText: string): { info: PatchInfo; patches: StructuredPatch[] } => {
  let patches: StructuredPatch[];
  try {
    patches = parsePatch(patchText);
  } catch (e) {
    throw new CompareError(`This is not a valid patch: ${(e as Error).message}`);
  }
  patches = patches.filter((p) => p.hunks.length);
  if (!patches.length) throw new CompareError('No changes (hunks) were found in this patch.');
  return {
    patches,
    info: {
      files: patches.map((p) => ({
        oldName: (p.oldFileName ?? '').replace(/^a\//, ''),
        newName: (p.newFileName ?? '').replace(/^b\//, ''),
        hunks: p.hunks.length,
        added: p.hunks.reduce((s, h) => s + h.lines.filter((l) => l.startsWith('+')).length, 0),
        removed: p.hunks.reduce((s, h) => s + h.lines.filter((l) => l.startsWith('-')).length, 0),
      })),
    },
  };
};

/** Applies (or with `reverse`, undoes) a one-file patch. Lines may be off by `fuzz` lines of context. */
export const applyTextPatch = (source: string, patchText: string, o: { reverse?: boolean; fuzz?: number } = {}): string => {
  const { patches } = readPatch(patchText);
  if (patches.length > 1) throw new CompareError('This patch changes several files. Apply it to one file at a time.');
  const p = o.reverse ? reversePatch(patches[0]) : patches[0];
  const out = applyPatch(source, p, { fuzzFactor: o.fuzz ?? 0 });
  if (out === false) throw new CompareError(o.reverse ? 'The patch could not be undone: the text does not contain its changes.' : 'The patch does not fit this text: some lines it expects are missing or different.');
  return out;
};

/** Hunks of a unified diff, for "copy this change". */
export const hunks = (a: string, b: string, context = 3) => structuredPatch('a', 'b', a, b, undefined, undefined, { context }).hunks;

/* ---------------- two-way merge ---------------- */

export type Pick2 = 'left' | 'right' | 'both' | 'none';

/**
 * Builds a merged text from aligned rows: unchanged lines are kept, and each change block takes the
 * left side, the right side, both (left then right) or neither, as chosen (default: right).
 */
export const mergeTwoWay = (rows: Row[], choice: ReadonlyMap<number, Pick2>, eol = '\n'): string => {
  const out: string[] = [];
  let i = 0;
  while (i < rows.length) {
    const r = rows[i];
    if (r.type === 'same') {
      out.push((r.right ?? r.left)!.text);
      i++;
      continue;
    }
    const start = i;
    const left: string[] = [];
    const right: string[] = [];
    while (i < rows.length && rows[i].type !== 'same') {
      if (rows[i].left) left.push(rows[i].left!.text);
      if (rows[i].right) right.push(rows[i].right!.text);
      i++;
    }
    const c = choice.get(start) ?? 'right';
    if (c === 'left' || c === 'both') out.push(...left);
    if (c === 'right' || c === 'both') out.push(...right);
  }
  return out.length ? out.join(eol) + eol : '';
};
