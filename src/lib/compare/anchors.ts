/*
 * The changes a note can be attached to, per mode. Keys are built from what identifies a change
 * in its own terms (line numbers, JSON path, row key, file path, log message), so a note stays on
 * its change when the comparison is run again with the same files.
 */
import type { NoteAnchor } from './projects';
import type { Row } from './text';
import type { StructChange } from './structure';
import type { TableDiff } from './table';
import type { FolderItem } from './folder';
import type { TemplateRow } from './logs';

const MAX = 2000;
const clip = (s: string, n = 60) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** The anchor of the change block that starts at row `start`, and the index just past it. */
const blockAnchor = (rows: Row[], start: number): [NoteAnchor, number] => {
  let j = start;
  let la: number | undefined;
  let lb: number | undefined;
  let text = '';
  while (j < rows.length && rows[j].type !== 'same') {
    la ??= rows[j].left?.n;
    lb ??= rows[j].right?.n;
    text ||= (rows[j].right?.text ?? rows[j].left?.text ?? '').trim();
    j++;
  }
  const where = la !== undefined && lb !== undefined ? `Lines ${la} → ${lb}` : la !== undefined ? `Removed at line ${la}` : `Added at line ${lb}`;
  return [{ key: `L${la ?? ''}-R${lb ?? ''}`, label: text ? `${where}: ${clip(text)}` : where }, j];
};

/** One anchor per change block (a run of changed lines). */
export const textAnchors = (rows: Row[]): NoteAnchor[] => {
  const out: NoteAnchor[] = [];
  for (let i = 0; i < rows.length && out.length < MAX; i++) {
    if (rows[i].type === 'same') continue;
    const [anchor, next] = blockAnchor(rows, i);
    out.push(anchor);
    i = next - 1;
  }
  return out;
};

/** The anchor of the change block containing row `i` (undefined for unchanged rows). */
export const textAnchorAt = (rows: Row[], i: number): NoteAnchor | undefined => {
  if (!rows[i] || rows[i].type === 'same') return undefined;
  let start = i;
  while (start > 0 && rows[start - 1].type !== 'same') start--;
  return blockAnchor(rows, start)[0];
};

/** Row indices of every change block whose anchor key is in `keys`. */
export const textRowsWith = (rows: Row[], keys: ReadonlySet<string>): Set<number> => {
  const out = new Set<number>();
  if (!keys.size) return out;
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].type === 'same') continue;
    const [anchor, next] = blockAnchor(rows, i);
    if (keys.has(anchor.key)) for (let k = i; k < next; k++) out.add(k);
    i = next - 1;
  }
  return out;
};

export const structAnchors = (changes: StructChange[]): NoteAnchor[] => changes.slice(0, MAX).map((c) => ({ key: `p:${c.path}`, label: `${c.kind} ${c.path || '(root)'}` }));

const ROW_TYPE: Record<string, string> = { add: 'added', del: 'removed', change: 'changed' };

export const tableAnchors = (diffs: { a: string; b: string; diff: TableDiff }[]): NoteAnchor[] => {
  const out: NoteAnchor[] = [];
  const many = diffs.length > 1;
  for (const d of diffs)
    for (const r of d.diff.rows) {
      if (out.length >= MAX) return out;
      if (r.type === 'same' && !r.moved) continue;
      const id = r.key ? `key ${r.key}` : `row ${r.a !== undefined ? r.a + 2 : '–'} → ${r.b !== undefined ? r.b + 2 : '–'}`;
      const cols = r.changes.length ? `: ${clip([...new Set(r.changes.map((c) => d.diff.columns[c.col]?.name ?? `column ${c.col + 1}`))].join(', '), 40)}` : '';
      out.push({ key: `t:${d.b || d.a}:${r.key ?? `${r.a ?? ''}/${r.b ?? ''}`}`, label: `${many ? `${d.b || d.a} · ` : ''}${ROW_TYPE[r.type] ?? 'moved'} ${id}${cols}` });
    }
  return out;
};

export const folderAnchors = (items: FolderItem[]): NoteAnchor[] =>
  items
    .filter((i) => i.status !== 'same')
    .slice(0, MAX)
    .map((i) => ({ key: `f:${i.path}`, label: `${i.status} ${i.from ? `${i.from} → ` : ''}${i.path}` }));

export const logAnchors = (rows: TemplateRow[]): NoteAnchor[] =>
  rows
    .filter((r) => r.status !== 'same')
    .slice(0, MAX)
    .map((r) => ({ key: `g:${r.template}`, label: `${r.status}: ${clip(r.template)}` }));
