/*
 * HTML and Markdown tables into JSON rows. HTML is parsed with parse5 (no scripts run, nothing
 * is fetched); the first <table> is read, its header row (or first row) names the fields.
 * Cell text that is clearly a number, true/false or null becomes that type.
 */
import { DataError } from '@/lib/data/limits';
import { struct, type Value } from '../value';
import { castValue } from '../transform/ops';

const rowsToJson = (rows: string[][]): Value[] => {
  if (!rows.length) throw new DataError('No table was found.');
  const [head, ...body] = rows;
  const names: string[] = [];
  head.forEach((h, i) => {
    let n = h.trim() || `column${i + 1}`;
    for (let k = 2; names.includes(n); k++) n = `${h.trim() || `column${i + 1}`}_${k}`;
    names.push(n);
  });
  return body.map((r) => {
    const o = struct();
    names.forEach((n, i) => (o[n] = castValue((r[i] ?? '').trim(), 'auto')));
    return o;
  });
};

type P5Node = { nodeName: string; childNodes?: P5Node[]; value?: string; attrs?: { name: string; value: string }[] };

export const readHtmlTable = async (html: string): Promise<Value> => {
  const { parse } = await import('parse5');
  const doc = parse(html) as unknown as P5Node;
  const find = (n: P5Node, name: string): P5Node | null => {
    if (n.nodeName === name) return n;
    for (const c of n.childNodes ?? []) {
      const f = find(c, name);
      if (f) return f;
    }
    return null;
  };
  const all = (n: P5Node, name: string, out: P5Node[] = [], stopAt?: string): P5Node[] => {
    for (const c of n.childNodes ?? []) {
      if (c.nodeName === name) out.push(c);
      else if (c.nodeName !== stopAt) all(c, name, out, stopAt);
    }
    return out;
  };
  const text = (n: P5Node): string => (n.nodeName === '#text' ? (n.value ?? '') : n.nodeName === 'br' ? '\n' : (n.childNodes ?? []).map(text).join(''));
  const table = find(doc, 'table');
  if (!table) throw new DataError('No <table> was found in this HTML.');
  const rows: string[][] = [];
  for (const tr of all(table, 'tr', [], 'table')) {
    const cells: string[] = [];
    for (const c of tr.childNodes ?? []) {
      if (c.nodeName !== 'td' && c.nodeName !== 'th') continue;
      const span = Math.min(100, Number(c.attrs?.find((a) => a.name === 'colspan')?.value ?? 1) || 1);
      const t = text(c).replace(/\s+/g, ' ').trim();
      for (let i = 0; i < span; i++) cells.push(i ? '' : t);
    }
    if (cells.length) rows.push(cells);
  }
  return rowsToJson(rows);
};

export const readMarkdownTable = (md: string): Value => {
  const lines = md.split(/\r?\n/);
  const start = lines.findIndex((l, i) => /\|/.test(l) && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(lines[i + 1] ?? ''));
  if (start < 0) throw new DataError('No Markdown table was found (a header row, then a row like | --- | --- |).');
  const split = (l: string) => {
    const cells: string[] = [];
    let cur = '';
    const s = l.trim().replace(/^\|/, '').replace(/\|$/, '');
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '\\' && s[i + 1] === '|') {
        cur += '|';
        i++;
      } else if (s[i] === '|') {
        cells.push(cur);
        cur = '';
      } else cur += s[i];
    }
    cells.push(cur);
    return cells.map((c) => c.trim().replace(/^`(.*)`$/, '$1'));
  };
  const rows = [split(lines[start])];
  for (let i = start + 2; i < lines.length && /\|/.test(lines[i]) && lines[i].trim(); i++) rows.push(split(lines[i]));
  return rowsToJson(rows);
};
