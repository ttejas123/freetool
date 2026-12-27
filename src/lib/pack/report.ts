/*
 * Benchmark and comparison reports: HTML, CSV, JSON and PDF from one neutral description.
 *
 * Every value comes from the person's input (file names, keys, notes), so: HTML escapes every
 * value and carries a Content-Security-Policy that blocks scripts; CSV cells that start with
 * = + - @ get a leading apostrophe (no spreadsheet formulas); Markdown for the PDF escapes table
 * pipes. Reports describe measurements and settings, never the data itself.
 */
import { esc } from '@/lib/compare/report';
import { csvCell } from '@/lib/compare/structure';

export type Cell = string | number | null | undefined;

export interface PackReport {
  title: string;
  /** e.g. "Compression benchmark". */
  kind: string;
  when: string;
  /** Environment and settings as label/value pairs. */
  settings: [string, string][];
  tables: { title: string; head: string[]; rows: Cell[][]; note?: string }[];
  notes: string[];
}

const STYLE = `:root{color-scheme:light dark}body{font:14px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;margin:0;padding:32px;color:#1f2937;background:#fff}
@media (prefers-color-scheme:dark){body{color:#e5e7eb;background:#111827}th{background:#1f2937!important}td,th{border-color:#374151!important}.meta{color:#9ca3af!important}}
h1{font-size:22px;margin:0 0 4px}h2{font-size:17px;margin:28px 0 8px}.meta{color:#6b7280;font-size:13px;margin-bottom:16px}
table{border-collapse:collapse;width:100%;font-size:13px;margin:6px 0}td,th{border:1px solid #e5e7eb;padding:4px 8px;text-align:left;vertical-align:top;word-break:break-word}
th{background:#f9fafb;font-weight:600}td.num{text-align:right;font-variant-numeric:tabular-nums}footer{margin-top:32px;font-size:12px;color:#6b7280}`;

export const packReportHtml = (r: PackReport): string => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer">
<title>${esc(r.title)}</title><style>${STYLE}</style></head><body>
<h1>${esc(r.title)}</h1>
<div class="meta">${esc(r.kind)} · ${esc(r.when.replace('T', ' ').slice(0, 19))}</div>
${r.settings.length ? `<h2>Settings and environment</h2><table><tbody>${r.settings.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</tbody></table>` : ''}
${r.tables
  .map(
    (t) =>
      `<h2>${esc(t.title)}</h2>${t.note ? `<p class="meta">${esc(t.note)}</p>` : ''}<table><thead><tr>${t.head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${t.rows
        .slice(0, 20000)
        .map((row) => `<tr>${row.map((c) => `<td${typeof c === 'number' ? ' class="num"' : ''}>${esc(c)}</td>`).join('')}</tr>`)
        .join('\n')}</tbody></table>`,
  )
  .join('\n')}
${r.notes.length ? `<h2>Notes</h2><ul>${r.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
<footer>Made with FreeTool Compression Studio. Measured in the browser on the device named above; this file was not uploaded anywhere.</footer>
</body></html>
`;

export const packReportCsv = (r: PackReport): string => {
  const out: string[] = [];
  for (const t of r.tables) {
    if (out.length) out.push('');
    out.push(csvCell(t.title), t.head.map(csvCell).join(','), ...t.rows.map((row) => row.map((c) => (typeof c === 'number' ? String(c) : csvCell(String(c ?? '')))).join(',')));
  }
  return out.join('\r\n') + '\r\n';
};

export const packReportJson = (r: PackReport) => JSON.stringify({ tool: 'FreeTool Compression Studio', ...r }, null, 2);

const mdCell = (c: Cell) => String(c ?? '').replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

export const packReportMarkdown = (r: PackReport): string => {
  const out = [`# ${mdCell(r.title)}`, '', `${mdCell(r.kind)} · ${r.when.replace('T', ' ').slice(0, 16)}`, ''];
  if (r.settings.length) out.push('## Settings and environment', '', ...r.settings.map(([k, v]) => `- **${mdCell(k)}**: ${mdCell(v)}`), '');
  for (const t of r.tables) {
    out.push(`## ${mdCell(t.title)}`, '');
    if (t.note) out.push(mdCell(t.note), '');
    out.push(`| ${t.head.map(mdCell).join(' | ')} |`, `|${t.head.map(() => '---').join('|')}|`, ...t.rows.slice(0, 3000).map((row) => `| ${row.map(mdCell).join(' | ')} |`), '');
  }
  if (r.notes.length) out.push('## Notes', '', ...r.notes.map((n) => `- ${mdCell(n)}`));
  return out.join('\n') + '\n';
};

/** PDF through the Word to PDF engine. `load` fetches a font by file name. */
export const packReportPdf = async (r: PackReport, load: (file: string) => Promise<Uint8Array>): Promise<Uint8Array> => {
  const [{ parseMarkdown }, { convert, defaultOptions }] = await Promise.all([import('@/tools/word-to-pdf/engine/read'), import('@/tools/word-to-pdf/engine/convert')]);
  const doc = parseMarkdown(packReportMarkdown(r));
  doc.meta = { title: r.title, author: '', subject: r.kind, keywords: 'compression, benchmark' };
  const res = await convert([{ doc, name: r.title }], defaultOptions(), { load, fonts: [] });
  return res.bytes;
};

/** Environment lines for a report (browser, cores, memory), so results are read in context. */
export const environment = (): [string, string][] => {
  const n = typeof navigator !== 'undefined' ? navigator : undefined;
  const rows: [string, string][] = [];
  if (n?.userAgent) rows.push(['Browser', n.userAgent.slice(0, 200)]);
  if (n?.hardwareConcurrency) rows.push(['Logical cores', String(n.hardwareConcurrency)]);
  const mem = (n as { deviceMemory?: number } | undefined)?.deviceMemory;
  if (mem) rows.push(['Device memory (approx.)', `${mem} GB`]);
  rows.push(['Note', 'Results depend on hardware, browser, input and library versions. Re-run on your own target to compare.']);
  return rows;
};
