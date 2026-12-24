/*
 * Reports of a comparison in several formats, built from one neutral description so every format
 * says the same thing.
 *
 * HTML: one self-contained file with inline styles, no scripts, every value escaped, and a strict
 * Content-Security-Policy so a report opened later cannot run anything. CSV cells that start with
 * = + - @ (or tab / carriage return) get a leading apostrophe so spreadsheet apps show them as text
 * instead of running them as formulas. PDF reports go through the Word to PDF engine (Markdown in,
 * fonts from this site), so no extra PDF library is needed.
 */
import { zipSync, strToU8 } from 'fflate';
import type { Summary } from './summary';
import { csvCell } from './structure';

export type Cell = string | number | null | undefined;

export interface DiffLine {
  type: 'same' | 'add' | 'del' | 'change' | 'fold';
  a?: string;
  b?: string;
  na?: number;
  nb?: number;
}

export type Section =
  | { kind: 'table'; title: string; head: string[]; rows: Cell[][]; note?: string }
  | { kind: 'text'; title: string; text: string }
  | { kind: 'diff'; title: string; lines: DiffLine[]; nameA: string; nameB: string }
  | { kind: 'pairs'; title: string; pairs: [string, string][] };

export interface Report {
  title: string;
  /** Mode name, e.g. "JSON comparison". */
  mode: string;
  nameA: string;
  nameB: string;
  /** ISO time the comparison ran. */
  when: string;
  summary: Summary;
  /** Active ignore rules and options, in words. */
  settings: string[];
  sections: Section[];
}

/** Escapes text for HTML element content and attribute values. */
export const esc = (s: Cell) =>
  String(s ?? '').replace(/[&<>"'`]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' })[c]!);

const MAX_HTML_LINES = 20_000;

const STYLE = `
:root{color-scheme:light dark}
body{font:14px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;margin:0;padding:32px;color:#1f2937;background:#fff}
@media (prefers-color-scheme:dark){body{color:#e5e7eb;background:#111827}th{background:#1f2937!important}td,th{border-color:#374151!important}.add{background:#064e3b!important}.del{background:#7f1d1d!important}.chg{background:#713f12!important}.meta{color:#9ca3af!important}}
h1{font-size:22px;margin:0 0 4px}h2{font-size:17px;margin:28px 0 8px}
.meta{color:#6b7280;font-size:13px;margin-bottom:16px}
ul{padding-left:20px}li.high{font-weight:600}.tag{font-size:11px;color:#6b7280;margin-left:6px}
table{border-collapse:collapse;width:100%;font-size:13px;margin:6px 0}
td,th{border:1px solid #e5e7eb;padding:4px 8px;text-align:left;vertical-align:top;word-break:break-word;white-space:pre-wrap}
th{background:#f9fafb;font-weight:600}
.diff td{font:12px/1.45 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.n{color:#9ca3af;text-align:right;width:1%;white-space:nowrap;user-select:none}
.add{background:#dcfce7}.del{background:#fee2e2}.chg{background:#fef9c3}.fold{color:#9ca3af;text-align:center;font-style:italic}
pre{white-space:pre-wrap;font:12px/1.45 ui-monospace,Menlo,Consolas,monospace}
footer{margin-top:32px;font-size:12px;color:#6b7280}
`;

const diffRowsHtml = (lines: DiffLine[]) => {
  const out: string[] = [];
  for (const l of lines.slice(0, MAX_HTML_LINES)) {
    if (l.type === 'fold') {
      out.push(`<tr><td colspan="4" class="fold">${esc(l.a)}</td></tr>`);
      continue;
    }
    const ca = l.type === 'del' ? 'del' : l.type === 'change' ? 'chg' : l.type === 'add' ? '' : '';
    const cb = l.type === 'add' ? 'add' : l.type === 'change' ? 'chg' : '';
    out.push(`<tr><td class="n">${esc(l.na ?? '')}</td><td class="${ca}">${esc(l.a ?? '')}</td><td class="n">${esc(l.nb ?? '')}</td><td class="${cb}">${esc(l.b ?? '')}</td></tr>`);
  }
  if (lines.length > MAX_HTML_LINES) out.push(`<tr><td colspan="4" class="fold">${(lines.length - MAX_HTML_LINES).toLocaleString('en-US')} more lines not included</td></tr>`);
  return out.join('\n');
};

export const reportHtml = (r: Report): string => {
  const sec = r.sections
    .map((s) => {
      if (s.kind === 'text') return `<h2>${esc(s.title)}</h2><pre>${esc(s.text)}</pre>`;
      if (s.kind === 'pairs') return `<h2>${esc(s.title)}</h2><table><tbody>${s.pairs.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</tbody></table>`;
      if (s.kind === 'diff') return `<h2>${esc(s.title)}</h2><table class="diff"><thead><tr><th colspan="2">${esc(s.nameA)}</th><th colspan="2">${esc(s.nameB)}</th></tr></thead><tbody>${diffRowsHtml(s.lines)}</tbody></table>`;
      return `<h2>${esc(s.title)}</h2>${s.note ? `<p class="meta">${esc(s.note)}</p>` : ''}<table><thead><tr>${s.head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${s.rows
        .slice(0, MAX_HTML_LINES)
        .map((row) => `<tr>${row.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`)
        .join('\n')}</tbody></table>`;
    })
    .join('\n');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${esc(r.title)}</title><style>${STYLE}</style></head><body>
<h1>${esc(r.title)}</h1>
<div class="meta">${esc(r.mode)} · ${esc(r.nameA)} → ${esc(r.nameB)} · ${esc(r.when.replace('T', ' ').slice(0, 19))}</div>
<h2>Summary</h2><p>${esc(r.summary.headline)}</p>
${r.summary.points.length ? `<ul>${r.summary.points.map((p) => `<li class="${p.importance}">${esc(p.text)}${p.heuristic ? '<span class="tag">pattern check</span>' : ''}</li>`).join('')}</ul>` : ''}
${r.settings.length ? `<h2>Settings</h2><ul>${r.settings.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
${sec}
<footer>Made with FreeTool Diff Checker. The comparison ran in the browser; this file was not uploaded anywhere.</footer>
</body></html>
`;
};

const mdCell = (c: Cell) => String(c ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');
const fence = (text: string, info = '') => {
  const ticks = '`'.repeat(Math.max(3, ...(text.match(/`+/g) ?? []).map((t) => t.length + 1)));
  return `${ticks}${info}\n${text}\n${ticks}`;
};

/** Unified-style lines of a diff section. */
const diffText = (lines: DiffLine[], max: number, gap = '') =>
  lines
    .slice(0, max)
    .flatMap((l) => (l.type === 'fold' ? [`@@ ${l.a ?? ''} @@`] : l.type === 'same' ? [` ${gap}${l.a ?? ''}`] : l.type === 'add' ? [`+${gap}${l.b ?? ''}`] : l.type === 'del' ? [`-${gap}${l.a ?? ''}`] : [`-${gap}${l.a ?? ''}`, `+${gap}${l.b ?? ''}`]))
    .join('\n');

export const reportMarkdown = (r: Report): string => {
  const out = [`# ${r.title}`, '', `${r.mode} · ${r.nameA} → ${r.nameB} · ${r.when.replace('T', ' ').slice(0, 19)}`, '', '## Summary', '', r.summary.headline, ''];
  for (const p of r.summary.points) out.push(`- ${p.importance === 'high' ? '**' : ''}${p.text}${p.importance === 'high' ? '**' : ''}${p.heuristic ? ' _(pattern check)_' : ''}`);
  if (r.settings.length) out.push('', '## Settings', '', ...r.settings.map((s) => `- ${s}`));
  for (const s of r.sections) {
    out.push('', `## ${s.title}`, '');
    if (s.kind === 'text') out.push(fence(s.text));
    else if (s.kind === 'pairs') out.push('| | |', '|---|---|', ...s.pairs.map(([k, v]) => `| ${mdCell(k)} | ${mdCell(v)} |`));
    else if (s.kind === 'diff') out.push(fence(diffText(s.lines, MAX_HTML_LINES), 'diff'));
    else {
      if (s.note) out.push(`_${s.note}_`, '');
      out.push(`| ${s.head.map(mdCell).join(' | ')} |`, `|${s.head.map(() => '---').join('|')}|`, ...s.rows.slice(0, MAX_HTML_LINES).map((row) => `| ${row.map(mdCell).join(' | ')} |`));
    }
  }
  return out.join('\n') + '\n';
};

export const reportText = (r: Report): string => {
  const out = [r.title, '='.repeat(Math.min(r.title.length, 80)), `${r.mode}: ${r.nameA} -> ${r.nameB} (${r.when.replace('T', ' ').slice(0, 19)})`, '', r.summary.headline, ...r.summary.points.map((p) => `  * ${p.text}${p.heuristic ? ' (pattern check)' : ''}`)];
  if (r.settings.length) out.push('', 'Settings:', ...r.settings.map((s) => `  - ${s}`));
  for (const s of r.sections) {
    out.push('', s.title, '-'.repeat(Math.min(s.title.length, 80)));
    if (s.kind === 'text') out.push(s.text);
    else if (s.kind === 'pairs') out.push(...s.pairs.map(([k, v]) => `${k}: ${v}`));
    else if (s.kind === 'diff') out.push(diffText(s.lines, Infinity, ' '));
    else out.push(s.head.join('\t'), ...s.rows.map((row) => row.map((c) => String(c ?? '')).join('\t')));
  }
  return out.join('\n') + '\n';
};

export const reportJson = (r: Report) => JSON.stringify({ tool: 'FreeTool Diff Checker', ...r }, null, 2);

/** CSV of every table section, one after another with a title line; cells guarded against formulas. */
export const reportCsv = (r: Report): string => {
  const out: string[] = [];
  for (const s of r.sections) {
    if (s.kind !== 'table') continue;
    if (out.length) out.push('');
    out.push(csvCell(s.title), s.head.map(csvCell).join(','), ...s.rows.map((row) => row.map((c) => csvCell(String(c ?? ''))).join(',')));
  }
  if (!out.length) out.push('Summary', csvCell(r.summary.headline), ...r.summary.points.map((p) => csvCell(p.text)));
  return out.join('\r\n') + '\r\n';
};

/** Markdown for the PDF engine: tables become lists when wide, diffs become fenced code. */
const pdfMarkdown = (r: Report) => {
  const out = [`# ${r.title}`, '', `${r.mode} · ${r.nameA} → ${r.nameB} · ${r.when.replace('T', ' ').slice(0, 16)}`, '', '## Summary', '', r.summary.headline, ''];
  for (const p of r.summary.points) out.push(`- ${p.text}${p.heuristic ? ' (pattern check)' : ''}`);
  if (r.settings.length) out.push('', '## Settings', '', ...r.settings.map((s) => `- ${s}`));
  for (const s of r.sections) {
    out.push('', `## ${s.title}`, '');
    if (s.kind === 'text') out.push(fence(s.text.slice(0, 200_000)));
    else if (s.kind === 'pairs') out.push(...s.pairs.map(([k, v]) => `- **${k}**: ${v}`));
    else if (s.kind === 'diff') out.push(fence(diffText(s.lines, 5000, ' ')));
    else out.push(`| ${s.head.map(mdCell).join(' | ')} |`, `|${s.head.map(() => '---').join('|')}|`, ...s.rows.slice(0, 3000).map((row) => `| ${row.map(mdCell).join(' | ')} |`));
  }
  return out.join('\n') + '\n';
};

/** A PDF report. `load` fetches a font file by name (from /fonts/doc/ in the browser). */
export const reportPdf = async (r: Report, load: (file: string) => Promise<Uint8Array>): Promise<Uint8Array> => {
  const [{ parseMarkdown }, { convert, defaultOptions }] = await Promise.all([import('@/tools/word-to-pdf/engine/read'), import('@/tools/word-to-pdf/engine/convert')]);
  const doc = parseMarkdown(pdfMarkdown(r));
  doc.meta = { title: r.title, author: '', subject: r.mode, keywords: 'diff, comparison' };
  const o = defaultOptions();
  const res = await convert([{ doc, name: r.title }], o, { load, fonts: [] });
  return res.bytes;
};

/** A ZIP with the report in several formats plus any extra files (patches, CSVs, images). */
export const reportZip = (r: Report, extra: Record<string, Uint8Array | string> = {}, pdf?: Uint8Array): Uint8Array => {
  const base = safeName(r.title);
  const files: Record<string, Uint8Array> = {
    [`${base}.html`]: strToU8(reportHtml(r)),
    [`${base}.md`]: strToU8(reportMarkdown(r)),
    [`${base}.json`]: strToU8(reportJson(r)),
    [`${base}.csv`]: strToU8(reportCsv(r)),
    [`${base}.txt`]: strToU8(reportText(r)),
  };
  if (pdf) files[`${base}.pdf`] = pdf;
  for (const [name, data] of Object.entries(extra)) files[safeName(name, true)] = typeof data === 'string' ? strToU8(data) : data;
  return zipSync(files, { level: 6 });
};

/** A file name without path separators or characters that upset file systems. */
export const safeName = (s: string, keepExt = false) => {
  // eslint-disable-next-line no-control-regex -- control characters are not allowed in file names
  const cleaned = s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/^\.+/, '').trim().slice(0, 120);
  return cleaned || (keepExt ? 'file' : 'diff-report');
};
