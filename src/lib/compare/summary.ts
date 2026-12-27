/*
 * Plain-language summaries of a comparison, written from the counted results by fixed rules: the
 * same input always gives the same sentences, nothing is sent anywhere, and no AI model is used.
 * Points marked `heuristic` come from name and pattern checks ("a key named password changed") and
 * say so in the interface; they are hints for a reviewer, not verdicts.
 */
import type { TextResult } from './text';
import type { StructResult } from './structure';
import type { TableStats } from './table';
import type { LogDiff } from './logs';
import type { FolderDiff } from './folder';
import type { BinaryDiff } from './binary';
import type { HtmlDiff } from './html';
import type { CodeChanges } from './code';
import type { DocDiff, PageMatch } from './document';
import type { MergeResult } from './merge';

export type Importance = 'high' | 'medium' | 'low';

export interface Point {
  text: string;
  importance: Importance;
  /** Found by name or pattern checks, not by understanding. */
  heuristic?: boolean;
}

export interface Summary {
  headline: string;
  points: Point[];
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
const list = (xs: string[], max = 5) => (xs.length <= max ? xs.join(', ') : `${xs.slice(0, max).join(', ')} and ${xs.length - max} more`);

/** Names that often hold secrets or control access. */
export const SENSITIVE = /(?:^|[^a-z])(?:pass(?:word|wd|phrase)?|secret|token|api[-_]?key|private[-_]?key|access[-_]?key|credential|auth|session|cookie|jwt|bearer|salt|hash|signing|cert(?:ificate)?|ssl|tls|cors|origin|permission|role|admin|sudo|acl|policy|firewall|allow(?:ed)?[-_]?(?:hosts|origins|ips)?|csp)(?:$|[^a-z])/i;
const DEPENDENCY = /(?:^|\.)(?:dependencies|devDependencies|peerDependencies|optionalDependencies|requires|packages)(?:\.|\[|$)/;
const VERSIONISH = /(?:^|[._-])(?:version|image|tag)$/i;
const ENDPOINT = /(?:url|uri|host|endpoint|port|domain|address|dsn)$/i;
const FLAG = /(?:enabled?|disabled?|debug|verbose|feature|flag|strict|secure|https?only|sandbox)$/i;

const sortPoints = (ps: Point[]) => {
  const rank: Record<Importance, number> = { high: 0, medium: 1, low: 2 };
  return ps.map((p, i) => [p, i] as const).sort((a, b) => rank[a[0].importance] - rank[b[0].importance] || a[1] - b[1]).map(([p]) => p);
};

export const summarizeText = (r: TextResult, what = 'lines'): Summary => {
  const s = r.stats;
  if (s.exact) return { headline: 'The two texts are identical.', points: [] };
  if (s.identical) return { headline: 'The texts are the same once your ignore rules are applied.', points: [{ text: `${plural(s.ignored, 'line')} differ only in ways your rules ignore.`, importance: 'low' }] };
  const points: Point[] = [];
  if (s.changed) points.push({ text: `${plural(s.changed, what.replace(/s$/, ''))} changed.`, importance: 'medium' });
  if (s.added) points.push({ text: `${plural(s.added, what.replace(/s$/, ''))} added.`, importance: 'medium' });
  if (s.removed) points.push({ text: `${plural(s.removed, what.replace(/s$/, ''))} removed.`, importance: 'medium' });
  if (s.moved) points.push({ text: `${plural(s.moved, 'line')} moved without other change.`, importance: 'low' });
  if (s.ignored) points.push({ text: `${plural(s.ignored, 'line')} differ only in ways your rules ignore.`, importance: 'low' });
  if (r.partial) points.push({ text: 'The texts were too different to compare line by line in time, so changes are shown in larger blocks.', importance: 'medium' });
  // numbers that changed inside changed lines: amounts, dates, versions
  const numbers: string[] = [];
  const secrets: string[] = [];
  for (const row of r.rows) {
    if (row.type !== 'change' || !row.left || !row.right) continue;
    const na = row.left.text.match(/\d[\d.,:/-]*/g) ?? [];
    const nb = row.right.text.match(/\d[\d.,:/-]*/g) ?? [];
    if (na.join('|') !== nb.join('|') && numbers.length < 50) numbers.push(`line ${row.right.n}`);
    if (SENSITIVE.test(row.left.text) || SENSITIVE.test(row.right.text)) secrets.push(`line ${row.right.n}`);
  }
  if (numbers.length) points.push({ text: `Numbers, dates or versions changed on ${list(numbers)}.`, importance: 'medium', heuristic: true });
  if (secrets.length) points.push({ text: `Changed lines mention passwords, keys, tokens or permissions (${list(secrets)}). Worth a careful look.`, importance: 'high', heuristic: true });
  return { headline: `${s.similarity}% of the text is unchanged: ${[s.added && `${s.added} added`, s.removed && `${s.removed} removed`, s.changed && `${s.changed} changed`].filter(Boolean).join(', ') || 'only moves'}.`, points: sortPoints(points) };
};

export const summarizeCode = (r: TextResult, c: CodeChanges | null): Summary => {
  const base = summarizeText(r);
  if (!c) return base;
  const points: Point[] = [...base.points];
  const by = (k: string) => c.symbols.filter((s) => s.change === k).map((s) => s.name);
  const removed = by('removed');
  const added = by('added');
  const modified = by('modified');
  if (removed.length) points.push({ text: `Removed: ${list(removed)}. Code that calls these will break.`, importance: 'high', heuristic: true });
  if (modified.length) points.push({ text: `Changed: ${list(modified)}.`, importance: 'medium' });
  if (added.length) points.push({ text: `Added: ${list(added)}.`, importance: 'low' });
  if (by('comments only').length) points.push({ text: `Only comments changed in ${list(by('comments only'))}.`, importance: 'low' });
  if (c.importsAdded.length) points.push({ text: `New imports: ${list(c.importsAdded)}.`, importance: 'medium' });
  if (c.importsRemoved.length) points.push({ text: `Imports removed: ${list(c.importsRemoved)}.`, importance: 'medium' });
  if (c.commentOnly) points.push({ text: 'Every difference is in comments; the code itself is the same.', importance: 'low' });
  if (c.method === 'patterns') points.push({ text: 'Functions were found by pattern matching, not a full parse, so the list may miss some.', importance: 'low' });
  return { headline: base.headline, points: sortPoints(points) };
};

export const summarizeStruct = (r: StructResult): Summary => {
  const label = r.format === 'json' ? 'JSON' : r.format === 'xml' ? 'XML' : r.format === 'toml' ? 'TOML' : r.format === 'env' ? '.env' : 'YAML';
  if (r.equal) return { headline: `The ${label} documents mean the same${r.keyOrder.length ? '; only the order of keys differs' : ''}.`, points: r.keyOrder.length ? [{ text: `Keys are in another order in ${plural(r.keyOrder.length, 'object')}.`, importance: 'low' }] : [] };
  const { added, removed, changed, type } = r.counts;
  const points: Point[] = [];
  const paths = (f: (c: StructResult['changes'][number]) => boolean) => r.changes.filter(f).map((c) => c.path || '(root)');
  const rem = paths((c) => c.kind === 'removed');
  const typ = paths((c) => c.kind === 'type');
  if (rem.length) points.push({ text: `Removed: ${list(rem)}. Anything reading these will no longer find them.`, importance: 'high', heuristic: true });
  if (typ.length) points.push({ text: `Type changed at ${list(typ)} (${list(r.changes.filter((c) => c.kind === 'type').map((c) => c.types ?? ''), 3)}). This can break code that reads it.`, importance: 'high', heuristic: true });
  const sens = paths((c) => SENSITIVE.test(c.path));
  if (sens.length) points.push({ text: `Security-related settings changed: ${list(sens)}.`, importance: 'high', heuristic: true });
  const deps = paths((c) => DEPENDENCY.test(c.path) || VERSIONISH.test(c.path));
  if (deps.length) points.push({ text: `Versions or dependencies changed: ${list(deps)}.`, importance: 'medium', heuristic: true });
  const ends = paths((c) => ENDPOINT.test(c.path));
  if (ends.length) points.push({ text: `Addresses, hosts or ports changed: ${list(ends)}.`, importance: 'medium', heuristic: true });
  const flags = paths((c) => FLAG.test(c.path));
  if (flags.length) points.push({ text: `Feature switches changed: ${list(flags)}.`, importance: 'medium', heuristic: true });
  const add = paths((c) => c.kind === 'added');
  if (add.length) points.push({ text: `Added: ${list(add)}.`, importance: 'low' });
  if (r.keyOrder.length) points.push({ text: `Keys are in another order in ${plural(r.keyOrder.length, 'object')}.`, importance: 'low' });
  if (r.truncated) points.push({ text: 'There were more changes than can be listed; the first ones are shown.', importance: 'medium' });
  return { headline: `${plural(added + removed + changed + type, 'difference')} in the ${label}: ${[added && `${added} added`, removed && `${removed} removed`, changed && `${changed} changed`, type && `${type} changed type`].filter(Boolean).join(', ')}.`, points: sortPoints(points) };
};

export const summarizeTable = (stats: TableStats[], sheets: { added: string[]; removed: string[] } = { added: [], removed: [] }, keyed = false): Summary => {
  const t = stats.reduce((a, s) => {
    for (const k of Object.keys(s) as (keyof TableStats)[]) a[k] = (a[k] ?? 0) + s[k];
    return a;
  }, {} as TableStats);
  const points: Point[] = [];
  if (sheets.added.length) points.push({ text: `Sheets added: ${list(sheets.added)}.`, importance: 'medium' });
  if (sheets.removed.length) points.push({ text: `Sheets removed: ${list(sheets.removed)}.`, importance: 'high' });
  if (t.colsRemoved) points.push({ text: `${plural(t.colsRemoved, 'column')} removed.`, importance: 'high' });
  if (t.colsAdded) points.push({ text: `${plural(t.colsAdded, 'column')} added.`, importance: 'medium' });
  if (t.rowsRemoved) points.push({ text: `${plural(t.rowsRemoved, 'row')} removed.`, importance: 'medium' });
  if (t.rowsAdded) points.push({ text: `${plural(t.rowsAdded, 'row')} added.`, importance: 'medium' });
  if (t.rowsChanged) points.push({ text: `${plural(t.rowsChanged, 'row')} changed, ${plural(t.cellsChanged, 'cell')} in all.`, importance: 'medium' });
  if (t.formulasChanged) points.push({ text: `${plural(t.formulasChanged, 'formula')} changed. Results shown are the values saved in the file; formulas are not recalculated.`, importance: 'high' });
  if (t.formatsChanged) points.push({ text: `${plural(t.formatsChanged, 'number format')} changed.`, importance: 'low' });
  if (t.rowsMoved) points.push({ text: `${plural(t.rowsMoved, 'row')} moved to another position${keyed ? '' : ''}.`, importance: 'low' });
  const total = t.rowsAdded + t.rowsRemoved + t.rowsChanged + t.colsAdded + t.colsRemoved + sheets.added.length + sheets.removed.length + t.formatsChanged;
  return { headline: total ? `${plural(t.rowsAdded + t.rowsRemoved + t.rowsChanged, 'row')} differ${keyed ? ', matched by key' : ''}.` : 'The tables hold the same data.', points: sortPoints(points) };
};

export const summarizeLogs = (d: LogDiff): Summary => {
  const points: Point[] = [];
  const newErr = d.rows.filter((r) => r.status === 'added' && (r.level === 'error' || r.level === 'fatal'));
  if (newErr.length) points.push({ text: `${plural(newErr.length, 'new error message')}, e.g. "${newErr[0].exampleB?.slice(0, 120) ?? newErr[0].template.slice(0, 120)}".`, importance: 'high' });
  if (d.goneErrors) points.push({ text: `${plural(d.goneErrors, 'error message')} no longer appear.`, importance: 'medium' });
  const more = d.rows.filter((r) => r.status === 'more' && (r.level === 'error' || r.level === 'warn' || r.level === 'fatal'));
  if (more.length) points.push({ text: `${plural(more.length, 'warning or error')} happen more often than before.`, importance: 'high' });
  const lvl = d.rows.filter((r) => r.levelA && r.levelB && r.levelA !== r.levelB);
  if (lvl.length) points.push({ text: `${plural(lvl.length, 'message')} changed level (e.g. ${lvl[0].levelA} → ${lvl[0].levelB}).`, importance: 'medium' });
  const stack = d.rows.filter((r) => r.stackChanged);
  if (stack.length) points.push({ text: `Stack traces differ for ${plural(stack.length, 'message')}.`, importance: 'medium' });
  const added = d.rows.filter((r) => r.status === 'added').length;
  const removed = d.rows.filter((r) => r.status === 'removed').length;
  if (added) points.push({ text: `${plural(added, 'kind')} of message appear only in the second log.`, importance: 'low' });
  if (removed) points.push({ text: `${plural(removed, 'kind')} of message appear only in the first log.`, importance: 'low' });
  const errs = (l: Record<string, number>) => (l.error ?? 0) + (l.fatal ?? 0);
  return { headline: `${d.eventsA.toLocaleString('en-US')} → ${d.eventsB.toLocaleString('en-US')} events; errors ${errs(d.levelsA)} → ${errs(d.levelsB)}, warnings ${d.levelsA.warn} → ${d.levelsB.warn}.`, points: sortPoints(points) };
};

export const summarizeFolders = (d: FolderDiff): Summary => {
  const c = d.counts;
  const points: Point[] = [];
  const pathsOf = (s: string) => d.items.filter((i) => i.status === s).map((i) => i.path);
  if (c.removed) points.push({ text: `${plural(c.removed, 'file')} removed: ${list(pathsOf('removed'))}.`, importance: 'medium' });
  if (c.added) points.push({ text: `${plural(c.added, 'file')} added: ${list(pathsOf('added'))}.`, importance: 'medium' });
  if (c.changed) points.push({ text: `${plural(c.changed, 'file')} changed: ${list(pathsOf('changed'))}.`, importance: 'medium' });
  if (c.renamed) points.push({ text: `${plural(c.renamed, 'file')} renamed or moved with the same content.`, importance: 'low' });
  const sens = d.items.filter((i) => i.status !== 'same' && /(?:^|\/)(?:\.env[^/]*|id_[rd]sa[^/]*|[^/]*\.pem|[^/]*\.key|credentials[^/]*|secrets?[^/]*|\.npmrc|\.htpasswd)$/i.test(i.path)).map((i) => i.path);
  if (sens.length) points.push({ text: `Files that often hold secrets differ: ${list(sens)}.`, importance: 'high', heuristic: true });
  const lock = d.items.filter((i) => i.status !== 'same' && /(?:package-lock\.json|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|poetry\.lock|Gemfile\.lock|go\.sum|composer\.lock)$/.test(i.path)).map((i) => i.path);
  if (lock.length) points.push({ text: `Dependency lock files changed: ${list(lock)}.`, importance: 'medium', heuristic: true });
  const total = c.added + c.removed + c.changed + c.renamed;
  return { headline: total ? `${plural(total, 'file')} differ out of ${plural(d.items.length, 'file')}.` : `All ${plural(d.items.length, 'file')} are identical.`, points: sortPoints(points) };
};

export const summarizeBinary = (d: BinaryDiff): Summary => {
  if (d.identical) return { headline: 'The files are byte-for-byte identical.', points: [{ text: `SHA-256 ${d.hashA}`, importance: 'low' }] };
  const points: Point[] = [];
  if (d.sizeA !== d.sizeB) points.push({ text: `Sizes differ: ${d.sizeA.toLocaleString('en-US')} vs ${d.sizeB.toLocaleString('en-US')} bytes.`, importance: 'medium' });
  if (d.firstDiff !== null) points.push({ text: `First difference at byte ${d.firstDiff.toLocaleString('en-US')} (0x${d.firstDiff.toString(16)}).`, importance: 'medium' });
  points.push({ text: `${plural(d.ranges.length, 'changed range')}${d.truncated ? ' (more not listed)' : ''}.`, importance: 'low' });
  return { headline: `${plural(d.changed, 'byte')} differ${d.extra ? `, plus ${plural(d.extra, 'extra byte')}` : ''}.`, points };
};

export const summarizeHtml = (d: HtmlDiff): Summary => {
  const c = d.counts;
  const points: Point[] = [];
  if (d.seo.length) points.push({ text: `Search and sharing tags changed: ${list(d.seo.map((s) => s.name))}.`, importance: 'high' });
  if (c.accessibility) points.push({ text: `${plural(c.accessibility, 'accessibility attribute')} changed (alt, aria, role, label).`, importance: 'high' });
  if (c.link) points.push({ text: `${plural(c.link, 'link')} changed.`, importance: 'medium' });
  if (c.image) points.push({ text: `${plural(c.image, 'image source')} changed.`, importance: 'medium' });
  if (c['element added'] || c['element removed']) points.push({ text: `${plural(c['element added'], 'element')} added, ${c['element removed']} removed.`, importance: 'medium' });
  if (c.text) points.push({ text: `${plural(c.text, 'text change')}.`, importance: 'medium' });
  if (c.attribute + c.class + c.style) points.push({ text: `${plural(c.attribute + c.class + c.style, 'attribute')} changed (including classes and inline styles).`, importance: 'low' });
  const scripts = d.changes.filter((x) => /script|iframe|form|on[a-z]+$/i.test(`${x.path} ${x.name ?? ''}`));
  if (scripts.length) points.push({ text: `Scripts, frames, forms or event handlers changed in ${plural(scripts.length, 'place')}.`, importance: 'high', heuristic: true });
  const total = d.changes.length;
  return { headline: total ? `${plural(total, 'difference')} in the page structure.` : 'The pages have the same structure and content.', points: sortPoints(points) };
};

export const summarizeDocs = (d: DocDiff): Summary => {
  const c = d.counts;
  if (d.equal) return { headline: 'The documents have the same text, structure and formatting.', points: [] };
  const points: Point[] = [];
  const headings = d.changes.filter((x) => x.type !== 'same' && x.type !== 'formatting' && (x.a?.kind === 'heading' || x.b?.kind === 'heading')).map((x) => `"${(x.b ?? x.a)!.text.slice(0, 60)}"`);
  if (headings.length) points.push({ text: `Headings changed: ${list(headings, 4)}.`, importance: 'high' });
  if (c.changed) points.push({ text: `${plural(c.changed, 'paragraph')} reworded.`, importance: 'medium' });
  if (c.added) points.push({ text: `${plural(c.added, 'paragraph')} added.`, importance: 'medium' });
  if (c.removed) points.push({ text: `${plural(c.removed, 'paragraph')} removed.`, importance: 'medium' });
  if (c.moved) points.push({ text: `${plural(c.moved, 'paragraph')} moved.`, importance: 'low' });
  if (c.formatting) points.push({ text: `Formatting changed in ${plural(c.formatting, 'paragraph')} with the same text.`, importance: 'low' });
  const tables = d.changes.filter((x) => x.cells?.length).reduce((n, x) => n + (x.cells?.length ?? 0), 0);
  if (tables) points.push({ text: `${plural(tables, 'table cell')} changed.`, importance: 'medium' });
  const meta = d.meta.filter((m) => m.a !== m.b).map((m) => m.name);
  if (meta.length) points.push({ text: `Document properties changed: ${list(meta)}.`, importance: 'low' });
  const numbers = d.changes.filter((x) => x.type === 'changed' && x.a && x.b && (x.a.text.match(/\d[\d.,]*/g) ?? []).join() !== (x.b.text.match(/\d[\d.,]*/g) ?? []).join()).length;
  if (numbers) points.push({ text: `Numbers, amounts or dates changed in ${plural(numbers, 'paragraph')}.`, importance: 'high', heuristic: true });
  return { headline: `${plural(c.changed + c.added + c.removed + c.moved, 'paragraph')} differ${c.formatting ? `, ${c.formatting} with formatting changes` : ''}.`, points: sortPoints(points) };
};

export const summarizePdf = (pages: PageMatch[], text: TextResult | null): Summary => {
  const count = (s: string) => pages.filter((p) => p.status === s).length;
  const points: Point[] = [];
  if (count('added')) points.push({ text: `${plural(count('added'), 'page')} added.`, importance: 'high' });
  if (count('removed')) points.push({ text: `${plural(count('removed'), 'page')} removed.`, importance: 'high' });
  if (count('moved')) points.push({ text: `${plural(count('moved'), 'page')} moved.`, importance: 'medium' });
  if (count('changed')) points.push({ text: `Text changed on ${plural(count('changed'), 'page')}: ${list(pages.filter((p) => p.status === 'changed').map((p) => String(p.b)), 10)}.`, importance: 'medium' });
  if (text) points.push(...summarizeText(text).points.filter((p) => p.heuristic));
  const diff = count('added') + count('removed') + count('moved') + count('changed');
  return { headline: diff ? `${plural(diff, 'page')} differ out of ${plural(pages.length, 'page')}.` : 'The text of every page is the same.', points: sortPoints(points) };
};

export const summarizeMerge = (r: MergeResult, open: number): Summary => {
  const points: Point[] = [];
  const auto = r.autoLeft + r.autoRight + r.autoBoth;
  if (r.autoLeft) points.push({ text: `${plural(r.autoLeft, 'change')} taken from the left side only.`, importance: 'low' });
  if (r.autoRight) points.push({ text: `${plural(r.autoRight, 'change')} taken from the right side only.`, importance: 'low' });
  if (r.autoBoth) points.push({ text: `${plural(r.autoBoth, 'change')} made the same way on both sides.`, importance: 'low' });
  if (open) points.push({ text: `${plural(open, 'conflict')} still need a choice.`, importance: 'high' });
  return { headline: r.conflicts ? `${plural(r.conflicts, 'conflict')}, ${r.conflicts - open} resolved; ${plural(auto, 'change')} merged automatically.` : `No conflicts: ${plural(auto, 'change')} merge cleanly.`, points };
};

/** A summary as Markdown, with heuristic points marked. */
export const summaryMarkdown = (s: Summary, title = 'Summary') =>
  [`## ${title}`, '', s.headline, '', ...s.points.map((p) => `- ${p.importance === 'high' ? '**' : ''}${p.text}${p.importance === 'high' ? '**' : ''}${p.heuristic ? ' _(pattern check)_' : ''}`)].join('\n') + '\n';

export const summaryText = (s: Summary) => [s.headline, ...s.points.map((p) => `• ${p.text}${p.heuristic ? ' (pattern check)' : ''}`)].join('\n');
