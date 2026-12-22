/*
 * Page ranges and merge modes: which pages of each file, and in what order.
 */
import type { PageItem, Section } from './types';

export type Pick = 'all' | 'odd' | 'even' | 'range';
export interface SourcePlan {
  id: string;
  name: string;
  kind: 'pdf' | 'image';
  pages: number;
  pick: Pick;
  range: string;
  /** Read this file's chosen pages backwards (for scanned backs in interleave mode). */
  reverse: boolean;
}
export type Mode = 'sequential' | 'interleave';

/**
 * Parses "1-3, 5, 8-, -2, last" into 0-based page indices, in the order written. Pages outside the
 * document are ignored. Throws a short message for text it cannot read.
 */
export const parseRange = (text: string, count: number): number[] => {
  const out: number[] = [];
  const t = text.trim();
  if (!t) return [...Array(count).keys()];
  for (const raw of t.split(/[,;]+/)) {
    const part = raw.trim().toLowerCase();
    if (!part) continue;
    const num = (s: string, fallback: number) => {
      const v = s.trim();
      if (!v) return fallback;
      if (v === 'last' || v === 'end') return count;
      if (!/^\d+$/.test(v)) throw new Error(`“${raw.trim()}” is not a page or a range like 2-5.`);
      return parseInt(v, 10);
    };
    const m = part.split(/\s*(?:-|–|—|to)\s*/);
    if (m.length === 1) {
      const p = num(m[0], 0);
      if (p >= 1 && p <= count) out.push(p - 1);
    } else if (m.length === 2) {
      const a = num(m[0], 1);
      const b = num(m[1], count);
      const step = a <= b ? 1 : -1;
      for (let p = a; step > 0 ? p <= b : p >= b; p += step) if (p >= 1 && p <= count) out.push(p - 1);
    } else throw new Error(`“${raw.trim()}” is not a page or a range like 2-5.`);
  }
  return out;
};

/** The 0-based pages a file contributes. */
export const pickPages = (s: Pick, range: string, count: number): number[] => {
  const all = [...Array(count).keys()];
  if (s === 'odd') return all.filter((i) => i % 2 === 0);
  if (s === 'even') return all.filter((i) => i % 2 === 1);
  if (s === 'range') return parseRange(range, count);
  return all;
};

/** Natural, case-insensitive file name order: "page 2" before "page 10". */
export const naturalCompare = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

let n = 0;
export const uid = () => `p${Date.now().toString(36)}${(n++).toString(36)}`;

/**
 * The page list for the files in order. Sequential: each file's pages one after another.
 * Interleave: one page from each file in turn (A1 B1 A2 B2 …); longer files carry on at the end.
 * Rotations already set on a file's page are kept. Sections: one per file in sequential mode.
 */
export const planPages = (files: SourcePlan[], mode: Mode, keepRotation: Map<string, number> = new Map()): { pages: PageItem[]; sections: Section[] } => {
  const lists = files.map((f) => {
    const idx = f.kind === 'image' ? [0] : pickPages(f.pick, f.range, f.pages);
    const order = f.reverse ? [...idx].reverse() : idx;
    return order.map(
      (index): PageItem =>
        f.kind === 'image'
          ? { uid: uid(), kind: 'image', src: f.id, rotate: keepRotation.get(`${f.id}:0`) ?? 0 }
          : { uid: uid(), kind: 'page', src: f.id, index, rotate: keepRotation.get(`${f.id}:${index}`) ?? 0 },
    );
  });
  const pages: PageItem[] = [];
  const sections: Section[] = [];
  if (mode === 'interleave') {
    const longest = Math.max(0, ...lists.map((l) => l.length));
    for (let i = 0; i < longest; i++) for (const l of lists) if (l[i]) pages.push(l[i]);
  } else
    lists.forEach((l, i) => {
      if (!l.length) return;
      sections.push({ at: l[0].uid, title: files[i].name.replace(/\.[^.]+$/, '') });
      pages.push(...l);
    });
  return { pages, sections };
};

/** Rotation by page, so a rebuild keeps the turns a user made. */
export const rotationMap = (pages: PageItem[]) => {
  const m = new Map<string, number>();
  for (const p of pages) if (p.kind === 'page') m.set(`${p.src}:${p.index}`, p.rotate);
  else if (p.kind === 'image') m.set(`${p.src}:0`, p.rotate);
  return m;
};

/** Sections in page order, with the page index each starts at. Sections whose page is gone are dropped. */
export const sectionStarts = (pages: PageItem[], sections: Section[]) => {
  const at = new Map(pages.map((p, i) => [p.uid, i]));
  return sections
    .filter((s) => at.has(s.at))
    .map((s) => ({ ...s, start: at.get(s.at)! }))
    .sort((a, b) => a.start - b.start)
    .filter((s, i, list) => i === 0 || s.start !== list[i - 1].start);
};

export const toRoman = (num: number): string => {
  if (num <= 0 || num >= 4000) return String(num);
  const map: [number, string][] = [
    [1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i'],
  ];
  let out = '';
  for (const [v, s] of map) while (num >= v) {
    out += s;
    num -= v;
  }
  return out;
};
