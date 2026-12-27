'use client';

/*
 * Data converter helpers: read CSV / TSV / JSON / JSON Lines / Excel / Parquet into rows,
 * clean them up, and write them out as any of the output formats.
 * Excel (xlsx) and Parquet libraries are loaded only when needed.
 */
import Papa from 'papaparse';

export type Row = Record<string, unknown>;
export type InFormat = 'csv' | 'tsv' | 'json' | 'jsonl' | 'excel' | 'parquet';
export type OutFormat = 'csv' | 'tsv' | 'json' | 'jsonl' | 'excel' | 'parquet' | 'markdown' | 'html' | 'sql' | 'xml' | 'yaml';

export const IN_LABEL: Record<InFormat, string> = { csv: 'CSV', tsv: 'TSV', json: 'JSON', jsonl: 'JSON Lines', excel: 'Excel', parquet: 'Parquet' };

export const OUTPUTS: { id: OutFormat; label: string; hint: string; ext: string; mime: string; binary?: boolean }[] = [
  { id: 'csv', label: 'CSV', hint: 'For spreadsheets', ext: 'csv', mime: 'text/csv' },
  { id: 'excel', label: 'Excel', hint: '.xlsx workbook', ext: 'xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', binary: true },
  { id: 'json', label: 'JSON', hint: 'A list of objects', ext: 'json', mime: 'application/json' },
  { id: 'jsonl', label: 'JSON Lines', hint: 'One object per line', ext: 'jsonl', mime: 'application/x-ndjson' },
  { id: 'tsv', label: 'TSV', hint: 'Tab separated', ext: 'tsv', mime: 'text/tab-separated-values' },
  { id: 'parquet', label: 'Parquet', hint: 'Small, for data tools', ext: 'parquet', mime: 'application/octet-stream', binary: true },
  { id: 'markdown', label: 'Markdown', hint: 'Table for docs', ext: 'md', mime: 'text/markdown' },
  { id: 'html', label: 'HTML', hint: 'Table for web pages', ext: 'html', mime: 'text/html' },
  { id: 'sql', label: 'SQL', hint: 'For databases', ext: 'sql', mime: 'application/sql' },
  { id: 'xml', label: 'XML', hint: 'Rows as elements', ext: 'xml', mime: 'application/xml' },
  { id: 'yaml', label: 'YAML', hint: 'For config files', ext: 'yaml', mime: 'text/yaml' },
];
export const outInfo = (f: OutFormat) => OUTPUTS.find((o) => o.id === f)!;

/* ---------- reading ---------- */

/** Guesses the format of pasted text. */
export const sniffText = (text: string): InFormat => {
  const t = text.trimStart();
  if (t.startsWith('[') || (t.startsWith('{') && !/}\s*\n\s*{/.test(t))) return 'json';
  if (t.startsWith('{')) return 'jsonl';
  const first = t.split('\n', 1)[0];
  if ((first.match(/\t/g) ?? []).length > (first.match(/,/g) ?? []).length) return 'tsv';
  return 'csv';
};

export const formatFromName = (name: string): InFormat | null => {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'csv' || ext === 'txt') return 'csv';
  if (ext === 'tsv' || ext === 'tab') return 'tsv';
  if (ext === 'json') return 'json';
  if (ext === 'jsonl' || ext === 'ndjson') return 'jsonl';
  if (['xlsx', 'xls', 'xlsm', 'ods'].includes(ext)) return 'excel';
  if (ext === 'parquet') return 'parquet';
  return null;
};

/** Turns nested objects into "a.b" keys; arrays are kept as JSON text. */
export const flatten = (obj: unknown, prefix = '', out: Row = {}): Row => {
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) {
    out[prefix || 'value'] = Array.isArray(obj) ? JSON.stringify(obj) : obj;
    return out;
  }
  const entries = Object.entries(obj as Row);
  if (!entries.length && prefix) out[prefix] = '';
  for (const [k, v] of entries) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date)) flatten(v, key, out);
    else out[key] = Array.isArray(v) ? JSON.stringify(v) : v;
  }
  return out;
};

/** Finds the list of records inside JSON: the top array, or the first array of objects inside an object. */
const findRecords = (v: unknown): unknown[] => {
  if (Array.isArray(v)) return v;
  if (v && typeof v === 'object') {
    for (const x of Object.values(v as Row)) if (Array.isArray(x) && x.some((i) => i && typeof i === 'object')) return x;
    return [v];
  }
  return [v];
};

export const columnsOf = (rows: Row[]): string[] => {
  const seen = new Set<string>();
  for (const r of rows) for (const k of Object.keys(r)) seen.add(k);
  return [...seen];
};

export type Parsed = { rows: Row[]; columns: string[]; format: InFormat; sheets?: string[]; sheet?: string; warnings: string[] };

export const parseText = (text: string, format: InFormat, opts: { header: boolean; delimiter?: string }): Parsed => {
  const warnings: string[] = [];
  if (format === 'json') {
    let v: unknown;
    try {
      v = JSON.parse(text);
    } catch (e) {
      throw new Error(`This JSON has a mistake: ${(e as Error).message.replace(/^JSON\.parse: /, '')}`);
    }
    const rows = findRecords(v).map((r) => flatten(r));
    return { rows, columns: columnsOf(rows), format, warnings };
  }
  if (format === 'jsonl') {
    const rows: Row[] = [];
    text.split('\n').forEach((line, i) => {
      if (!line.trim()) return;
      try {
        rows.push(flatten(JSON.parse(line)));
      } catch {
        warnings.push(`Line ${i + 1} skipped (not valid JSON)`);
      }
    });
    return { rows, columns: columnsOf(rows), format, warnings: warnings.slice(0, 5) };
  }
  // csv / tsv
  const res = Papa.parse<string[]>(text.replace(/^\uFEFF/, ''), {
    delimiter: format === 'tsv' ? '\t' : opts.delimiter || '',
    skipEmptyLines: 'greedy',
  });
  if (res.errors.length) warnings.push(...res.errors.slice(0, 3).map((e) => `Row ${(e.row ?? 0) + 1}: ${e.message}`));
  const data = res.data;
  if (!data.length) return { rows: [], columns: [], format, warnings };
  // a loop, not Math.max(...rows): spreading hundreds of thousands of values overflows the stack
  let width = 0;
  for (const r of data) if (r.length > width) width = r.length;
  let columns: string[];
  let body: string[][];
  if (opts.header) {
    const used = new Map<string, number>();
    columns = Array.from({ length: width }, (_, i) => {
      const base = (data[0][i] ?? '').trim() || `Column ${i + 1}`;
      const n = used.get(base) ?? 0;
      used.set(base, n + 1);
      return n ? `${base} (${n + 1})` : base;
    });
    body = data.slice(1);
  } else {
    columns = Array.from({ length: width }, (_, i) => `Column ${i + 1}`);
    body = data;
  }
  const rows = body.map((r) => {
    const o: Row = {};
    columns.forEach((c, i) => (o[c] = r[i] ?? ''));
    return o;
  });
  return { rows, columns, format, warnings };
};

export const parseBinary = async (buf: ArrayBuffer, format: 'excel' | 'parquet', sheet?: string): Promise<Parsed> => {
  if (format === 'excel') {
    const XLSX = await import('xlsx');
    const wb = XLSX.read(buf, { type: 'array', cellDates: true });
    const name = sheet && wb.SheetNames.includes(sheet) ? sheet : wb.SheetNames[0];
    const rows = XLSX.utils.sheet_to_json<Row>(wb.Sheets[name], { defval: '', raw: true });
    return { rows, columns: columnsOf(rows), format, sheets: wb.SheetNames, sheet: name, warnings: [] };
  }
  const { parquetReadObjects } = await import('hyparquet');
  // An ArrayBuffer is itself a valid "AsyncBuffer" (byteLength + slice). The cast is only because the
  // stray freetool/ copy in the repo still declares the old { read() } shape for this module.
  const raw = await parquetReadObjects({ file: buf as unknown as Parameters<typeof parquetReadObjects>[0]['file'] });
  const rows = raw.map((r) => {
    const o: Row = {};
    for (const [k, v] of Object.entries(r as Row)) o[k] = typeof v === 'bigint' ? Number(v) : v;
    return o;
  });
  return { rows, columns: columnsOf(rows), format, warnings: [] };
};

/* ---------- types and clean-up ---------- */

export type ColType = 'number' | 'boolean' | 'date' | 'text' | 'empty';

const NUM = /^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;
const DATE = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;

export const typeOf = (v: unknown): ColType => {
  if (v === null || v === undefined || v === '') return 'empty';
  if (typeof v === 'number' || typeof v === 'bigint') return 'number';
  if (typeof v === 'boolean') return 'boolean';
  if (v instanceof Date) return 'date';
  const s = String(v).trim();
  if (NUM.test(s) && !(s.length > 1 && s.startsWith('0') && !s.startsWith('0.'))) return 'number';
  if (/^(true|false)$/i.test(s)) return 'boolean';
  if (DATE.test(s)) return 'date';
  return 'text';
};

export const columnType = (rows: Row[], col: string): ColType => {
  const seen = new Set<ColType>();
  for (let i = 0; i < rows.length && i < 2000; i++) {
    const t = typeOf(rows[i][col]);
    if (t !== 'empty') seen.add(t);
    if (seen.size > 1) return 'text';
  }
  return seen.size ? [...seen][0] : 'empty';
};

export type Clean = {
  trim: boolean;
  dropEmpty: boolean;
  dedupe: boolean;
  /** Turn "42" into 42 and "true" into true. */
  types: boolean;
};

export type ColumnSetting = { name: string; label: string; keep: boolean };

/** Applies the clean-up options and the column choices (keep, rename, order). */
export const transform = (rows: Row[], cols: ColumnSetting[], o: Clean): { rows: Row[]; columns: string[]; removed: { empty: number; dupes: number } } => {
  const kept = cols.filter((c) => c.keep);
  const labels = kept.map((c) => c.label.trim() || c.name);
  let out: Row[] = rows.map((r) => {
    const n: Row = {};
    kept.forEach((c, i) => {
      let v = r[c.name];
      if (o.trim && typeof v === 'string') v = v.trim();
      if (o.types && typeof v === 'string') {
        const t = typeOf(v);
        if (t === 'number') v = Number(v);
        else if (t === 'boolean') v = v.toLowerCase() === 'true';
      }
      n[labels[i]] = v === undefined ? '' : v;
    });
    return n;
  });
  let empty = 0;
  let dupes = 0;
  if (o.dropEmpty) {
    const before = out.length;
    out = out.filter((r) => Object.values(r).some((v) => v !== '' && v !== null && v !== undefined));
    empty = before - out.length;
  }
  if (o.dedupe) {
    const seen = new Set<string>();
    const before = out.length;
    out = out.filter((r) => {
      const k = JSON.stringify(r);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    dupes = before - out.length;
  }
  return { rows: out, columns: labels, removed: { empty, dupes } };
};

/* ---------- writing ---------- */

export type OutOptions = { delimiter: string; header: boolean; indent: number; nest: boolean; table: string; excelSheet: string };

const cellText = (v: unknown): string => {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
};

/** "a.b" keys back into nested objects (for JSON / YAML / XML when "nest" is on). */
const unflatten = (r: Row): Row => {
  const out: Row = {};
  for (const [k, v] of Object.entries(r)) {
    const parts = k.split('.');
    let cur = out;
    parts.forEach((p, i) => {
      if (i === parts.length - 1) cur[p] = v;
      else {
        if (!cur[p] || typeof cur[p] !== 'object') cur[p] = {};
        cur = cur[p] as Row;
      }
    });
  }
  return out;
};

const yamlScalar = (v: unknown): string => {
  if (v === null || v === undefined || v === '') return "''";
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (v instanceof Date) return v.toISOString();
  const s = String(v);
  if (/^[\w./@-][\w ./@:-]*$/.test(s) && !/: |:$|^(true|false|null|yes|no|~|-?\d[\d.e+-]*)$/i.test(s)) return s;
  return JSON.stringify(s);
};

const toYaml = (v: unknown, pad = ''): string => {
  if (Array.isArray(v)) {
    if (!v.length) return `${pad}[]`;
    return v
      .map((x) => {
        if (x && typeof x === 'object' && !(x instanceof Date)) {
          const inner = toYaml(x, pad + '  ').replace(/^\s+/, '');
          return `${pad}- ${inner}`;
        }
        return `${pad}- ${yamlScalar(x)}`;
      })
      .join('\n');
  }
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    const e = Object.entries(v as Row);
    if (!e.length) return `${pad}{}`;
    return e
      .map(([k, x]) => {
        const key = /^[\w.-]+$/.test(k) ? k : JSON.stringify(k);
        if (x && typeof x === 'object' && !(x instanceof Date)) return `${pad}${key}:\n${toYaml(x, pad + '  ')}`;
        return `${pad}${key}: ${yamlScalar(x)}`;
      })
      .join('\n');
  }
  return pad + yamlScalar(v);
};

/** YAML for any value (keeps nesting and lists). */
export const yamlOf = (v: unknown) => toYaml(v);

const xmlName = (s: string) => {
  const n = s.replace(/[^\w.-]/g, '_');
  return /^[A-Za-z_]/.test(n) ? n : `_${n}`;
};
const xmlEsc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const xmlNode = (k: string, v: unknown, pad: string): string => {
  if (v && typeof v === 'object' && !(v instanceof Date))
    return `${pad}<${xmlName(k)}>\n${Object.entries(v as Row)
      .map(([kk, vv]) => xmlNode(kk, vv, pad + '  '))
      .join('\n')}\n${pad}</${xmlName(k)}>`;
  return `${pad}<${xmlName(k)}>${xmlEsc(cellText(v))}</${xmlName(k)}>`;
};

const sqlIdent = (s: string) => `"${s.replace(/"/g, '""')}"`;
const sqlValue = (v: unknown) => {
  if (v === null || v === undefined || v === '') return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  return `'${cellText(v).replace(/'/g, "''")}'`;
};
const SQL_TYPE: Record<ColType, string> = { number: 'NUMERIC', boolean: 'BOOLEAN', date: 'TIMESTAMP', text: 'TEXT', empty: 'TEXT' };

const mdCell = (v: unknown) => cellText(v).replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');
const htmlEsc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Text output. Binary formats (Excel, Parquet) use toBlob. */
export const toText = (rows: Row[], columns: string[], f: OutFormat, o: OutOptions): string => {
  const shaped = () => (o.nest ? rows.map(unflatten) : rows);
  switch (f) {
    case 'csv':
    case 'tsv':
      return Papa.unparse(
        { fields: columns, data: rows.map((r) => columns.map((c) => cellText(r[c]))) },
        { delimiter: f === 'tsv' ? '\t' : o.delimiter, header: o.header, newline: '\n' },
      );
    case 'json':
      return JSON.stringify(shaped(), null, o.indent || undefined);
    case 'jsonl':
      return shaped()
        .map((r) => JSON.stringify(r))
        .join('\n');
    case 'yaml':
      return toYaml(shaped());
    case 'xml':
      return `<?xml version="1.0" encoding="UTF-8"?>\n<rows>\n${shaped()
        .map((r) => xmlNode('row', r, '  '))
        .join('\n')}\n</rows>`;
    case 'markdown': {
      const head = `| ${columns.map(mdCell).join(' | ')} |`;
      const line = `| ${columns.map((c) => (columnType(rows, c) === 'number' ? '---:' : '---')).join(' | ')} |`;
      return [head, line, ...rows.map((r) => `| ${columns.map((c) => mdCell(r[c])).join(' | ')} |`)].join('\n');
    }
    case 'html':
      return `<table>\n  <thead>\n    <tr>${columns.map((c) => `<th>${htmlEsc(c)}</th>`).join('')}</tr>\n  </thead>\n  <tbody>\n${rows
        .map((r) => `    <tr>${columns.map((c) => `<td>${htmlEsc(cellText(r[c]))}</td>`).join('')}</tr>`)
        .join('\n')}\n  </tbody>\n</table>`;
    case 'sql': {
      const t = sqlIdent(o.table || 'data');
      const create = `CREATE TABLE ${t} (\n${columns.map((c) => `  ${sqlIdent(c)} ${SQL_TYPE[columnType(rows, c)]}`).join(',\n')}\n);`;
      const cols = columns.map(sqlIdent).join(', ');
      const inserts: string[] = [];
      for (let i = 0; i < rows.length; i += 500) {
        const chunk = rows.slice(i, i + 500);
        inserts.push(`INSERT INTO ${t} (${cols}) VALUES\n${chunk.map((r) => `  (${columns.map((c) => sqlValue(r[c])).join(', ')})`).join(',\n')};`);
      }
      return [create, ...inserts].join('\n\n');
    }
    default:
      return '';
  }
};

export const toBlob = async (rows: Row[], columns: string[], f: OutFormat, o: OutOptions): Promise<Blob> => {
  const info = outInfo(f);
  if (f === 'excel') {
    const XLSX = await import('xlsx');
    const ws = XLSX.utils.json_to_sheet(
      rows.map((r) => {
        const n: Row = {};
        for (const c of columns) n[c] = r[c] !== null && typeof r[c] === 'object' && !(r[c] instanceof Date) ? JSON.stringify(r[c]) : r[c];
        return n;
      }),
      { header: columns },
    );
    ws['!cols'] = columns.map((c) => ({ wch: Math.min(48, Math.max(c.length, ...rows.slice(0, 200).map((r) => cellText(r[c]).length)) + 2) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, (o.excelSheet || 'Data').slice(0, 31).replace(/[\\/?*[\]:]/g, ' '));
    const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
    return new Blob([out], { type: info.mime });
  }
  if (f === 'parquet') {
    if (!rows.length) throw new Error('There are no rows to save.');
    const { parquetWriteBuffer } = await import('hyparquet-writer');
    const columnData = columns.map((c) => {
      const t = columnType(rows, c);
      const data = rows.map((r) => {
        const v = r[c];
        if (v === null || v === undefined || v === '') return null;
        if (t === 'number') return Number(v);
        if (t === 'boolean') return typeof v === 'boolean' ? v : String(v).toLowerCase() === 'true';
        return cellText(v);
      });
      return { name: c, data };
    });
    return new Blob([parquetWriteBuffer({ columnData })], { type: info.mime });
  }
  return new Blob([toText(rows, columns, f, o)], { type: `${info.mime};charset=utf-8` });
};

export const formatBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

export const SAMPLE = `name,city,drink,price,member,joined
Asha Rao,Pune,Cold brew,220,true,2024-03-02
Leo Martins,Lisbon,Flat white,180,false,2024-05-19
Mei Chen,Singapore,Masala chai,90,true,2023-11-30
Omar Haddad,Dubai,Iced latte,210,true,2025-01-08
Asha Rao,Pune,Cold brew,220,true,2024-03-02
Sara Lind,Stockholm,Espresso,150,false,2024-09-14`;
