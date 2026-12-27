/* Turns comparison results into report sections. */
import { foldRows, type Row } from '@/lib/compare/text';
import type { DiffLine, Report, Section } from '@/lib/compare/report';
import type { Summary } from '@/lib/compare/summary';

export const diffLines = (rows: Row[], context = 3): DiffLine[] =>
  foldRows(rows, context).map((s) =>
    s.kind === 'fold'
      ? { type: 'fold', a: `${s.count.toLocaleString('en-US')} unchanged lines` }
      : { type: s.row.type, a: s.row.left?.text, b: s.row.right?.text, na: s.row.left?.n, nb: s.row.right?.n },
  );

export const diffSection = (rows: Row[], nameA: string, nameB: string, title = 'Line changes'): Section => ({ kind: 'diff', title, lines: diffLines(rows), nameA, nameB });

export const makeReport = (o: { mode: string; nameA: string; nameB: string; summary: Summary; settings: string[]; sections: Section[]; title?: string }): Report => ({
  title: o.title ?? `${o.nameA} vs ${o.nameB}`,
  mode: o.mode,
  nameA: o.nameA,
  nameB: o.nameB,
  when: new Date().toISOString(),
  summary: o.summary,
  settings: o.settings,
  sections: o.sections,
});
