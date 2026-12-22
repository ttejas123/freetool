/* CSV, TSV, Markdown and HTML tables. */
import type { Dataset } from '../dataset';
import { encodeText } from '../encoding';
import { LossLog } from '../loss';
import type { WriteOptions, WriteResult } from '../options';
import { isNumeric } from '../types';
import { textOf, utf8 } from './common';

const FORMULA = /^[=+\-@\t\r]/;

export const writeDelimited = (ds: Dataset, o: WriteOptions, tsv: boolean): WriteResult => {
  const log = new LossLog();
  const d = tsv ? '\t' : o.delimiter || ',';
  const q = o.quote || '"';
  const nl = o.lineEnding;
  const needs = (s: string) => s.includes(d) || s.includes(q) || s.includes('\n') || s.includes('\r') || (o.quoteMode === 'needed' && s !== s.trim() && s.length > 0);
  const quote = (s: string) => `${q}${s.split(q).join(q + q)}${q}`;
  const cell = (s: string, numeric: boolean) => {
    if (o.quoteMode === 'all') return quote(s);
    if (o.quoteMode === 'text' && !numeric && s !== '') return quote(s);
    return needs(s) ? quote(s) : s;
  };
  const parts: string[] = [];
  if (o.header) parts.push(ds.columns.map((c) => cell(c.name, false)).join(d));
  // a decimal comma in a comma-separated file must be quoted: needs() handles it
  for (let i = 0; i < ds.rows; i++) {
    const row = ds.columns.map((c) => {
      const v = c.values[i] ?? null;
      let s = textOf(v, o, log, c.name);
      if (o.formulaGuard && typeof v === 'string' && FORMULA.test(s)) {
        log.add('changed', c.name, "Cells starting with = + - @ got a ' in front, so spreadsheets do not run them as formulas (turn off in options)", s);
        s = `'${s}`;
      }
      return cell(s, typeof v === 'number' || typeof v === 'bigint' || (v !== null && isNumeric(c.type)));
    });
    parts.push(row.join(d));
  }
  const text = parts.join(nl) + (parts.length ? nl : '');
  const enc = encodeText(text, o.encoding);
  if (enc.unencodable) log.add('changed', undefined, `Characters that ${o.encoding} cannot hold were written as "?"`, enc.example, enc.unencodable);
  if (ds.columns.some((c) => c.values.some((v) => v === null)) && ds.columns.some((c) => c.values.some((v) => v === ''))) {
    log.add('changed', undefined, 'Empty cells and empty text look the same in this format');
  }
  return { bytes: enc.bytes, rows: ds.rows, losses: log.list() };
};

const mdCell = (s: string) => s.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');

export const writeMarkdown = (ds: Dataset, o: WriteOptions): WriteResult => {
  const log = new LossLog();
  const head = `| ${ds.columns.map((c) => mdCell(c.name)).join(' | ')} |`;
  const line = `| ${ds.columns.map((c) => (isNumeric(c.type) ? '---:' : '---')).join(' | ')} |`;
  const rows: string[] = [];
  for (let i = 0; i < ds.rows; i++) rows.push(`| ${ds.columns.map((c) => mdCell(textOf(c.values[i] ?? null, { ...o, nullText: '' }, log, c.name))).join(' | ')} |`);
  return { bytes: utf8([head, line, ...rows].join('\n') + '\n'), rows: ds.rows, losses: log.list() };
};

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const writeHtml = (ds: Dataset, o: WriteOptions): WriteResult => {
  const log = new LossLog();
  const num = ds.columns.map((c) => isNumeric(c.type));
  const head = ds.columns.map((c) => `<th>${esc(c.name)}</th>`).join('');
  const body: string[] = [];
  for (let i = 0; i < ds.rows; i++)
    body.push(`    <tr>${ds.columns.map((c, k) => `<td${num[k] ? ' style="text-align:right"' : ''}>${esc(textOf(c.values[i] ?? null, { ...o, nullText: '' }, log, c.name))}</td>`).join('')}</tr>`);
  const html = `<table>\n  <thead>\n    <tr>${head}</tr>\n  </thead>\n  <tbody>\n${body.join('\n')}\n  </tbody>\n</table>\n`;
  return { bytes: utf8(html), rows: ds.rows, losses: log.list() };
};
