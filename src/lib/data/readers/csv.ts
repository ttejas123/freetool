/* CSV and TSV: Papa Parse for the cells, then our own column typing. */
import Papa from 'papaparse';
import { uniqueNames, type Dataset } from '../dataset';
import { DataError, checkCells, type Limits } from '../limits';
import type { ReadOptions } from '../options';
import { typeTextColumn } from '../types';
import type { Value } from '../value';

const DELIMS: Record<string, string> = { ',': 'comma', ';': 'semicolon', '\t': 'tab', '|': 'pipe' };

export const readCsv = (text: string, o: ReadOptions, tsv: boolean, l: Limits): Dataset => {
  const body = text.replace(/^\uFEFF/, '');
  const res = Papa.parse<string[]>(body, {
    delimiter: tsv ? '\t' : o.delimiter,
    quoteChar: o.quote || '"',
    escapeChar: o.escape || o.quote || '"',
    skipEmptyLines: true, // blank lines only; rows of empty cells go to the "empty rows" step
    delimitersToGuess: [',', ';', '\t', '|'],
  });
  const warnings: string[] = [];
  // a quote problem means the cells are not trustworthy past that point
  // an unclosed quote swallows the rest of the file into one cell: always an error
  const quoteErr = res.errors.find((e) => e.code === 'MissingQuotes') ?? (res.errors.filter((e) => e.type === 'Quotes').length > 3 ? res.errors.find((e) => e.type === 'Quotes') : undefined);
  if (quoteErr) {
    throw new DataError(`A quoted cell is not closed. Check the quotes, or choose a different quote character`, (quoteErr.row ?? 0) + 1);
  }
  for (const e of res.errors.slice(0, 3)) warnings.push(`Row ${(e.row ?? 0) + 1}: ${e.message}`);

  let data = res.data;
  if (o.skipRows > 0) data = data.slice(o.skipRows);
  if (!data.length) return { columns: [], rows: 0, meta: { format: tsv ? 'tsv' : 'csv', details: [], warnings } };

  const width = data.reduce((w, r) => Math.max(w, r.length), 0);
  const headRow = o.header ? data[0] : [];
  const rows = o.header ? data.slice(1) : data;
  checkCells(rows.length, width, l);
  const names = uniqueNames(Array.from({ length: width }, (_, i) => (o.header ? (headRow[i] ?? '').trim() : `Column ${i + 1}`)));

  // rows with a different number of cells
  const expect = o.header ? headRow.length : width;
  let ragged = 0;
  let firstRagged = -1;
  rows.forEach((r, i) => {
    if (r.length !== expect) {
      ragged++;
      if (firstRagged < 0) firstRagged = i;
    }
  });
  if (ragged) warnings.push(`${ragged.toLocaleString('en')} rows have a different number of cells than the header (first: row ${firstRagged + 1 + (o.header ? 1 : 0) + o.skipRows}). Missing cells are empty.`);

  const nulls = new Set(o.nullTokens);
  const columns = names.map((name, c) => {
    const cells = rows.map((r) => {
      const v = r[c];
      return v === undefined || nulls.has(v) ? null : v;
    });
    const { type, values } = typeTextColumn(cells, o.types);
    return { name, type, values: values as Value[] };
  });

  const delim = tsv ? '\t' : res.meta.delimiter;
  return {
    columns,
    rows: rows.length,
    meta: {
      format: tsv ? 'tsv' : 'csv',
      details: [{ label: 'Separator', value: DELIMS[delim] ?? JSON.stringify(delim) }, { label: 'Line endings', value: res.meta.linebreak === '\r\n' ? 'Windows (CRLF)' : res.meta.linebreak === '\r' ? 'Old Mac (CR)' : 'Unix (LF)' }],
      warnings,
    },
  };
};
