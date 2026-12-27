/*
 * Tables found in text and documents:
 *   fixed-width text (column widths given or found from the blank columns),
 *   SQL dumps (MySQL/MariaDB INSERT statements, pg_dump COPY blocks and INSERTs, SQLite .dump),
 *   Word .docx tables (from word/document.xml; merged cells are left empty),
 *   PDF tables (from the position of each piece of text; pages without text are scans).
 * Nothing here runs SQL: dumps are read as text only.
 * Document tables are a best guess and the page says so; they need checking.
 */
import { unzipSync } from 'fflate';
import { makeColumn, uniqueNames, type Dataset } from '../dataset';
import { DataError, LimitError, checkCells, mb, type Limits } from '../limits';
import type { ReadOptions } from '../options';
import { typeTextColumn } from '../types';
import { Decimal, type Value } from '../value';

export interface Tables {
  dataset: Dataset;
  /** The tables in the file, when there is more than one to choose from. */
  sheets?: string[];
}

/** A dataset from rows of text cells, typed like CSV. */
export const textTable = (header: string[] | null, rows: (string | null)[][], format: string, o: ReadOptions, l: Limits): Dataset => {
  const width = Math.max(header?.length ?? 0, ...rows.slice(0, 10_000).map((r) => r.length), 0);
  checkCells(rows.length, width, l);
  const names = uniqueNames(Array.from({ length: width }, (_, i) => header?.[i]?.trim() || `column_${i + 1}`));
  const nulls = new Set(o.nullTokens);
  const columns = names.map((name, c) => {
    const cells = rows.map((r) => {
      const v = r[c];
      return v === undefined || v === null || nulls.has(v) ? null : v;
    });
    const { type, values } = typeTextColumn(cells, o.types);
    return { name, type, values: values as Value[] };
  });
  return { columns, rows: rows.length, meta: { format, details: [], warnings: [] } };
};

/* ---------------- fixed width ---------------- */

/** "10, 5, 8" → [10, 5, 8]; also accepts start positions "1,11,16" when they rise from 1. */
export const parseWidths = (s: string): number[] => {
  const n = s
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map((x) => Number(x));
  if (!n.length) return [];
  if (n.some((x) => !Number.isInteger(x) || x <= 0 || x > 10_000)) throw new DataError('Column widths must be whole numbers, e.g. 10, 5, 8.');
  if (n.length > 2000) throw new DataError('Too many column widths (2,000 at most).');
  return n;
};

/** Column starts from the character positions that are blank in every sampled line. */
export const guessWidths = (lines: string[]): number[] => {
  const sample = lines.filter((x) => x.trim()).slice(0, 500);
  if (!sample.length) return [];
  const len = Math.min(10_000, Math.max(...sample.map((x) => x.length)));
  const used = new Uint8Array(len);
  for (const x of sample) for (let i = 0; i < Math.min(len, x.length); i++) if (x[i] !== ' ') used[i] = 1;
  const starts: number[] = [];
  for (let i = 0; i < len; i++) if (used[i] && (i === 0 || !used[i - 1])) starts.push(i);
  return starts.map((s, i) => (i + 1 < starts.length ? starts[i + 1] : len) - s).map((w, i) => (i === 0 ? w + starts[0] : w));
};

export const readFixed = (text: string, o: ReadOptions & { widths?: string }, l: Limits): Dataset => {
  let lines = text.replace(/^\uFEFF/, '').replace(/\t/g, '    ').split(/\r\n|\n|\r/);
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  lines = lines.slice(o.skipRows);
  const given = parseWidths(o.widths ?? '');
  const widths = given.length ? given : guessWidths(lines);
  if (!widths.length) throw new DataError('This file has no text to split into columns.');
  const cut = (line: string): string[] => {
    const out: string[] = [];
    let p = 0;
    widths.forEach((w, i) => {
      out.push((i === widths.length - 1 && given.length === 0 ? line.slice(p) : line.slice(p, p + w)).trim());
      p += w;
    });
    return out;
  };
  const rows = lines.filter((x) => x.trim()).map(cut);
  const header = o.header && rows.length ? rows.shift()! : null;
  const ds = textTable(header, rows, 'fixed', o, l);
  ds.meta.details.push({ label: 'Column widths', value: widths.join(', ') }, { label: 'Widths', value: given.length ? 'As given' : 'Found from blank columns' });
  return ds;
};

/* ---------------- SQL dumps ---------------- */

interface DumpTable {
  name: string;
  columns: string[];
  /** Declared types from CREATE TABLE, upper case ("" when unknown). */
  decls: string[];
  rows: Value[][];
  /** COPY rows are text and get typed like CSV. */
  text: boolean;
}

const unquoteIdent = (s: string) => {
  const t = s.trim();
  const q = t[0];
  if ((q === '`' || q === '"' || q === '[') && t.length > 1) return t.slice(1, -1).replace(q === '`' ? /``/g : /""/g, q === '[' ? ']' : q);
  return t;
};

/** The last part of a dotted name: public."orders" → orders. */
const tableName = (s: string) => {
  const parts = s.match(/`(?:[^`]|``)*`|"(?:[^"]|"")*"|\[[^\]]*\]|[^.\s(]+/g) ?? [s];
  return unquoteIdent(parts[parts.length - 1]);
};

const numberValue = (s: string): Value => {
  if (/^[+-]?\d+$/.test(s)) {
    const b = BigInt(s);
    return b >= -9007199254740991n && b <= 9007199254740991n ? Number(b) : b;
  }
  if (/^[+-]?(\d+\.\d*|\.\d+)$/.test(s)) {
    const d = Decimal.parse(s);
    if (d) return d;
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : s;
};

const hexBytes = (h: string) => Uint8Array.from({ length: h.length >> 1 }, (_, i) => parseInt(h.slice(i * 2, i * 2 + 2), 16));

/** Splits a dump into statements and reads CREATE TABLE, INSERT and COPY. */
export const parseDump = (text: string, l: Limits): DumpTable[] => {
  const tables = new Map<string, DumpTable>();
  const get = (name: string): DumpTable => {
    let t = tables.get(name);
    if (!t) tables.set(name, (t = { name, columns: [], decls: [], rows: [], text: false }));
    return t;
  };
  // MySQL dumps escape with backslashes (seen from MySQL markers); standard SQL does not
  const backslash = /ENGINE\s*=|\/\*!\d{5}|LOCK TABLES|^\s*(INSERT|CREATE TABLE)[^\n]*`/im.test(text.slice(0, 200_000));
  let cells = 0;
  const n = text.length;
  let p = 0;

  const skipSpace = () => {
    for (;;) {
      while (p < n && /\s/.test(text[p])) p++;
      if (text.startsWith('--', p) || text[p] === '#') {
        const e = text.indexOf('\n', p);
        p = e < 0 ? n : e + 1;
      } else if (text.startsWith('/*', p)) {
        const e = text.indexOf('*/', p + 2);
        p = e < 0 ? n : e + 2;
      } else return;
    }
  };

  /** One SQL literal at p. */
  const literal = (): Value => {
    skipSpace();
    const c = text[p];
    const str = (q: string, esc: boolean): string => {
      p++;
      let out = '';
      let start = p;
      for (;;) {
        if (p >= n) throw new DataError('A text value in this dump is not closed.');
        const ch = text[p];
        if (esc && ch === '\\') {
          out += text.slice(start, p);
          const e = text[p + 1];
          out += e === 'n' ? '\n' : e === 'r' ? '\r' : e === 't' ? '\t' : e === '0' ? '\0' : e === 'Z' ? '\x1a' : e === 'b' ? '\b' : e;
          p += 2;
          start = p;
        } else if (ch === q) {
          if (text[p + 1] === q) {
            out += text.slice(start, p + 1);
            p += 2;
            start = p;
          } else {
            out += text.slice(start, p);
            p++;
            return out;
          }
        } else p++;
      }
    };
    if (c === "'") return str("'", backslash);
    if ((c === 'E' || c === 'e') && text[p + 1] === "'") {
      p++;
      return str("'", true);
    }
    if ((c === 'X' || c === 'x') && text[p + 1] === "'") {
      p++;
      return hexBytes(str("'", false));
    }
    if (c === '_' && /^_(utf8mb4|utf8|latin1|binary)'/i.test(text.slice(p, p + 10))) {
      p = text.indexOf("'", p);
      return str("'", backslash);
    }
    const m = /^(NULL|TRUE|FALSE|0x[0-9a-fA-F]*|[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?)/i.exec(text.slice(p, p + 400));
    if (!m) throw new DataError(`This dump has a value this tool cannot read near “${text.slice(p, p + 30)}”. Only plain values (text, numbers, NULL) are read.`);
    p += m[0].length;
    const w = m[0].toUpperCase();
    if (w === 'NULL') return null;
    if (w === 'TRUE') return true;
    if (w === 'FALSE') return false;
    if (w.startsWith('0X')) return hexBytes(m[0].slice(2));
    return numberValue(m[0]);
  };

  /** "(a, b, c)" names. */
  const nameList = (s: string) => s.split(',').map((x) => unquoteIdent(x));

  /** Columns of CREATE TABLE (…): first word of each top-level part that is not a constraint, then its type. */
  const createColumns = (body: string): { name: string; decl: string }[] => {
    const parts: string[] = [];
    let depth = 0;
    let cur = '';
    let q = '';
    for (const ch of body) {
      if (q) {
        if (ch === q) q = '';
      } else if (ch === "'" || ch === '"' || ch === '`') q = ch;
      else if (ch === '(') depth++;
      else if (ch === ')') depth--;
      else if (ch === ',' && depth === 0) {
        parts.push(cur);
        cur = '';
        continue;
      }
      cur += ch;
    }
    parts.push(cur);
    return parts
      .map((x) => x.trim())
      .filter((x) => x && !/^(PRIMARY|UNIQUE|KEY|INDEX|CONSTRAINT|FOREIGN|CHECK|FULLTEXT|SPATIAL|EXCLUDE)\b/i.test(x))
      .map((x) => {
        const id = (/^(`(?:[^`]|``)*`|"(?:[^"]|"")*"|\[[^\]]*\]|\S+)/.exec(x) ?? [x])[0];
        return { name: unquoteIdent(id), decl: x.slice(id.length).trim().toUpperCase() };
      });
  };

  /** The end of the statement starting at p (the ; outside quotes and comments). */
  const statementEnd = (from: number): number => {
    let i = from;
    while (i < n) {
      const ch = text[i];
      if (ch === "'" || ch === '"' || ch === '`') {
        i++;
        while (i < n) {
          if (backslash && ch === "'" && text[i] === '\\') i += 2;
          else if (text[i] === ch) {
            if (text[i + 1] === ch) i += 2;
            else break;
          } else i++;
        }
        i++;
      } else if (ch === '-' && text[i + 1] === '-') {
        const e = text.indexOf('\n', i);
        i = e < 0 ? n : e;
      } else if (ch === '/' && text[i + 1] === '*') {
        const e = text.indexOf('*/', i + 2);
        i = e < 0 ? n : e + 2;
      } else if (ch === ';') return i;
      else i++;
    }
    return n;
  };

  const copyText = (s: string): string | null => {
    if (s === '\\N') return null;
    if (!s.includes('\\')) return s;
    return s.replace(/\\(N|b|f|n|r|t|v|\\|[0-7]{1,3}|x[0-9a-fA-F]{1,2})/g, (_, e: string) => {
      if (e[0] === 'x') return String.fromCharCode(parseInt(e.slice(1), 16));
      if (/^[0-7]/.test(e)) return String.fromCharCode(parseInt(e, 8));
      return ({ b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v', '\\': '\\', N: '' } as Record<string, string>)[e];
    });
  };

  while (p < n) {
    skipSpace();
    if (p >= n) break;
    const head = text.slice(p, p + 300);
    let m: RegExpExecArray | null;
    if ((m = /^CREATE\s+(?:TEMP(?:ORARY)?\s+|UNLOGGED\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?((?:`(?:[^`]|``)*`|"(?:[^"]|"")*"|\[[^\]]*\]|[\w$]+)(?:\s*\.\s*(?:`(?:[^`]|``)*`|"(?:[^"]|"")*"|\[[^\]]*\]|[\w$]+))*)\s*\(/i.exec(head))) {
      const end = statementEnd(p);
      const stmt = text.slice(p + m[0].length, end);
      const close = stmt.lastIndexOf(')');
      const t = get(tableName(m[1]));
      if (!t.columns.length) {
        const cols = createColumns(stmt.slice(0, close < 0 ? undefined : close));
        t.columns = cols.map((c) => c.name);
        t.decls = cols.map((c) => c.decl);
      }
      p = end + 1;
    } else if ((m = /^(?:INSERT|REPLACE)\s+(?:IGNORE\s+)?(?:INTO\s+)?((?:`(?:[^`]|``)*`|"(?:[^"]|"")*"|\[[^\]]*\]|[\w$]+)(?:\s*\.\s*(?:`(?:[^`]|``)*`|"(?:[^"]|"")*"|\[[^\]]*\]|[\w$]+))*)\s*(\(([^)]*)\))?\s*VALUES\s*/i.exec(head))) {
      const t = get(tableName(m[1]));
      const cols = m[3] ? nameList(m[3]) : null;
      if (cols && !t.columns.length) t.columns = cols;
      const order = cols ? cols.map((c) => t.columns.indexOf(c)) : null;
      p += m[0].length;
      for (;;) {
        skipSpace();
        if (text[p] !== '(') throw new DataError(`An INSERT for ${t.name} is not in the expected form (VALUES (…), (…)).`);
        p++;
        const row: Value[] = [];
        for (;;) {
          row.push(literal());
          skipSpace();
          if (text[p] === ',') {
            p++;
            continue;
          }
          if (text[p] === ')') {
            p++;
            break;
          }
          throw new DataError(`An INSERT for ${t.name} has something other than plain values near “${text.slice(p, p + 30)}”.`);
        }
        if (order) {
          const full: Value[] = new Array(Math.max(t.columns.length, row.length)).fill(null);
          order.forEach((at, i) => (full[at < 0 ? i : at] = row[i]));
          t.rows.push(full);
        } else t.rows.push(row);
        cells += row.length;
        if (cells > l.cells) throw new LimitError(`This dump holds more cells than this device can keep (${l.cells.toLocaleString('en')}).`);
        skipSpace();
        if (text[p] === ',') {
          p++;
          continue;
        }
        break;
      }
      const end = statementEnd(p);
      p = end + 1;
    } else if ((m = /^COPY\s+((?:"(?:[^"]|"")*"|[\w$]+)(?:\s*\.\s*(?:"(?:[^"]|"")*"|[\w$]+))*)\s*(\(([^)]*)\))?\s*FROM\s+stdin[^;]*;/i.exec(head))) {
      const t = get(tableName(m[1]));
      if (m[3]) t.columns = nameList(m[3]);
      t.text = true;
      p += m[0].length;
      let e = text.indexOf('\n', p);
      p = e < 0 ? n : e + 1;
      for (;;) {
        e = text.indexOf('\n', p);
        const line = text.slice(p, e < 0 ? n : e).replace(/\r$/, '');
        p = e < 0 ? n : e + 1;
        if (line === '\\.' || p >= n) break;
        const row = line.split('\t').map(copyText);
        t.rows.push(row);
        cells += row.length;
        if (cells > l.cells) throw new LimitError(`This dump holds more cells than this device can keep (${l.cells.toLocaleString('en')}).`);
      }
    } else {
      p = statementEnd(p) + 1;
    }
  }
  return [...tables.values()];
};

/** A column read from a dump, made to fit its declared type. */
const fitDecl = (values: Value[], decl: string, o: ReadOptions): { values: Value[]; typed: boolean } => {
  const text = (v: Value) => typeof v === 'string';
  if (/^(BOOL|TINYINT\s*\(\s*1\s*\))/.test(decl)) {
    const map = (v: Value) => (v === null ? null : v === 1 || v === true || v === 't' || v === 'true' || v === '1' ? true : v === 0 || v === false || v === 'f' || v === 'false' || v === '0' ? false : undefined);
    if (values.every((v) => map(v) !== undefined)) return { values: values.map((v) => map(v) as Value), typed: true };
  }
  if (/^(FLOAT|DOUBLE|REAL)/.test(decl)) {
    const out = values.map((v) => (v === null ? null : typeof v === 'number' ? v : typeof v === 'bigint' || v instanceof Decimal ? Number(String(v)) : typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v.replace(/^-?Infinity$/i, (x) => x))) ? Number(v) : typeof v === 'string' && /^(NaN|-?Infinity)$/.test(v) ? Number(v) : undefined));
    if (out.every((v) => v !== undefined)) return { values: out as Value[], typed: true };
  }
  if (/^(BYTEA|BLOB|LONGBLOB|MEDIUMBLOB|TINYBLOB|BINARY|VARBINARY)/.test(decl) && values.every((v) => v === null || v instanceof Uint8Array || (text(v) && /^\\x([0-9a-fA-F]{2})*$/.test(v as string)))) {
    return { values: values.map((v) => (typeof v === 'string' ? hexBytes(v.slice(2)) : v)), typed: true };
  }
  // declared text stays text ('00123' is not a number)
  if (/CHAR|TEXT|CLOB|STRING|UUID|JSON|ENUM/.test(decl)) return { values, typed: true };
  void o;
  return { values, typed: false };
};

export const readSqlDump = (text: string, o: ReadOptions, l: Limits): Tables => {
  const all = parseDump(text, l);
  const withRows = all.filter((t) => t.rows.length);
  if (!withRows.length) throw new DataError(all.length ? 'This SQL file creates tables but has no rows in them (no INSERT or COPY data).' : 'No tables found. This reads INSERT statements and pg_dump COPY blocks.');
  const t = withRows.find((x) => x.name === o.sheet) ?? withRows[0];
  const width = Math.max(t.columns.length, ...t.rows.slice(0, 10_000).map((r) => r.length));
  checkCells(t.rows.length, width, l);
  const names = uniqueNames(Array.from({ length: width }, (_, i) => t.columns[i] || `column_${i + 1}`));
  const columns = names.map((name, c) => {
    const raw = t.rows.map((r) => r[c] ?? null);
    const fit = fitDecl(raw, t.decls[c] ?? '', o);
    if (fit.typed || !fit.values.every((v) => v === null || typeof v === 'string')) {
      // numbers from INSERT are already typed; text in date columns becomes dates
      if (!fit.typed && fit.values.some((v) => typeof v === 'string')) return makeColumn(name, fit.values);
      return makeColumn(name, fit.values);
    }
    // text only: COPY rows (typed like CSV), or INSERT text in date/time or untyped columns
    const { type, values } = typeTextColumn(fit.values as (string | null)[], t.text && !/DATE|TIME/.test(t.decls[c] ?? '') ? o.types : { ...o.types, datesOnly: true });
    return { name, type, values: values as Value[] };
  });
  const ds: Dataset = { columns, rows: t.rows.length, meta: { format: 'sql', details: [], warnings: [] } };
  ds.meta.details.push({ label: 'Table', value: t.name }, { label: 'Read from', value: t.text ? 'COPY block' : 'INSERT statements' });
  if (withRows.length > 1) ds.meta.details.push({ label: 'Tables in the file', value: String(withRows.length) });
  ds.meta.warnings.push('Read as text only: no SQL in this file was run.');
  return { dataset: ds, sheets: withRows.length > 1 ? withRows.map((x) => x.name) : undefined };
};

/* ---------------- Word tables ---------------- */

const xmlText = (s: string) =>
  s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, e: string) =>
    e[0] === '#' ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[e],
  );

export const docxTables = (bytes: Uint8Array, l: Limits): { rows: string[][]; merged: number }[] => {
  let doc: Uint8Array | undefined;
  let entries = 0;
  try {
    const files = unzipSync(bytes, {
      filter: (f) => {
        if (++entries > l.entries) throw new LimitError('This document has too many parts.');
        if (f.name !== 'word/document.xml') return false;
        if (f.originalSize > l.unzippedBytes || f.originalSize > f.size * l.ratio + 1024 * 1024) throw new LimitError(`This document unpacks to more than ${mb(l.unzippedBytes)}, or looks like a decompression bomb.`);
        return true;
      },
    });
    doc = files['word/document.xml'];
  } catch (e) {
    if (e instanceof DataError) throw e;
    throw new DataError('This .docx file is damaged or not a Word document.');
  }
  if (!doc) throw new DataError('This is not a Word document (no word/document.xml inside).');
  const xml = new TextDecoder().decode(doc);
  if (/<!ENTITY/i.test(xml.slice(0, 100_000))) throw new DataError('This document declares its own XML entities, which are refused for safety.');
  const tables: { rows: string[][]; merged: number }[] = [];
  const stack: { rows: string[][]; merged: number; row: string[] | null; cell: string[] | null; para: string; span: number; vmerge: boolean }[] = [];
  const re = /<(\/?)(w:tbl|w:tr|w:tc|w:p|w:t|w:tab|w:br|w:cr|w:gridSpan|w:vMerge)\b([^>]*?)(\/?)>/g;
  let m: RegExpExecArray | null;
  let inText = false;
  let textStart = 0;
  while ((m = re.exec(xml))) {
    const [, close, tag, attrs, self] = m;
    const top = stack[stack.length - 1];
    if (tag === 'w:t') {
      if (!close && !self) {
        inText = true;
        textStart = re.lastIndex;
      } else if (close && inText) {
        inText = false;
        if (top?.cell) top.para += xmlText(xml.slice(textStart, m.index));
      }
      continue;
    }
    if (!top && tag !== 'w:tbl') continue;
    switch (tag) {
      case 'w:tbl':
        if (!close) {
          if (stack.length >= 8) throw new DataError('Tables in this document are nested too deeply.');
          stack.push({ rows: [], merged: 0, row: null, cell: null, para: '', span: 1, vmerge: false });
        } else {
          const t = stack.pop()!;
          if (stack.length) {
            // a table inside a cell: its text joins the outer cell
            const outer = stack[stack.length - 1];
            outer.para += t.rows.map((r) => r.join(' ')).join(' ');
          } else tables.push({ rows: t.rows, merged: t.merged });
        }
        break;
      case 'w:tr':
        if (!close) top.row = [];
        else if (top.row) {
          top.rows.push(top.row);
          top.row = null;
        }
        break;
      case 'w:tc':
        if (!close) {
          top.cell = [];
          top.para = '';
          top.span = 1;
          top.vmerge = false;
        } else if (top.cell && top.row) {
          if (top.para) top.cell.push(top.para);
          const text = top.vmerge ? '' : top.cell.join('\n').trim();
          top.row.push(text);
          for (let k = 1; k < top.span; k++) top.row.push('');
          if (top.span > 1 || top.vmerge) top.merged++;
          top.cell = null;
        }
        break;
      case 'w:p':
        if (close && top.cell) {
          top.cell.push(top.para);
          top.para = '';
        }
        break;
      case 'w:tab':
        if (top.cell) top.para += '\t';
        break;
      case 'w:br':
      case 'w:cr':
        if (top.cell) top.para += '\n';
        break;
      case 'w:gridSpan': {
        const v = /w:val="(\d+)"/.exec(attrs);
        if (v) top.span = Math.min(1000, Math.max(1, Number(v[1])));
        break;
      }
      case 'w:vMerge':
        // restart begins a merged cell (keeps its text); a plain vMerge continues one (empty)
        if (!/w:val="restart"/.test(attrs)) top.vmerge = true;
        break;
    }
  }
  return tables.filter((t) => t.rows.length);
};

export const readDocx = (bytes: Uint8Array, o: ReadOptions, l: Limits): Tables => {
  const tables = docxTables(bytes, l);
  if (!tables.length) throw new DataError('No tables found in this Word document.');
  const names = tables.map((t, i) => `Table ${i + 1} (${t.rows.length} rows)`);
  const at = Math.max(0, names.indexOf(o.sheet ?? ''));
  const t = tables[at];
  const rows = t.rows.slice(o.skipRows);
  const header = o.header && rows.length ? rows.shift()! : null;
  const ds = textTable(header, rows, 'docx', o, l);
  ds.meta.details.push({ label: 'Table', value: `${at + 1} of ${tables.length}` });
  if (t.merged) ds.meta.warnings.push(`${t.merged === 1 ? '1 merged cell was' : `${t.merged} merged cells were`} split; the extra cells are empty.`);
  ds.meta.warnings.push('Tables read from a document are a best guess. Check the result against the original.');
  return { dataset: ds, sheets: tables.length > 1 ? names : undefined };
};

/* ---------------- PDF tables ---------------- */

export interface PdfItem {
  str: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Rows and columns from positioned text on one page. Pieces on the same line join into a cell
 * when the gap between them is small; column starts are positions shared by many lines.
 */
export const layoutTable = (items: PdfItem[]): { rows: string[][]; loose: number } => {
  const pieces = items.filter((i) => i.str.trim());
  if (!pieces.length) return { rows: [], loose: 0 };
  // lines: same baseline within half a text height (top to bottom)
  pieces.sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: PdfItem[][] = [];
  for (const it of pieces) {
    const last = lines[lines.length - 1];
    const tol = Math.max(2, (it.h || 10) * 0.5);
    if (last && Math.abs(last[0].y - it.y) <= tol) last.push(it);
    else lines.push([it]);
  }
  // cells in each line
  const cellLines = lines.map((line) => {
    line.sort((a, b) => a.x - b.x);
    const cells: { x: number; end: number; text: string }[] = [];
    for (const it of line) {
      const c = cells[cells.length - 1];
      const gap = c ? it.x - c.end : Infinity;
      const space = Math.max(1.5, (it.h || 10) * 0.25);
      if (c && gap < (it.h || 10) * 1.2) {
        c.text += gap > space && !c.text.endsWith(' ') && !it.str.startsWith(' ') ? ` ${it.str}` : it.str;
        c.end = Math.max(c.end, it.x + it.w);
      } else cells.push({ x: it.x, end: it.x + it.w, text: it.str });
    }
    return cells.map((c) => ({ ...c, text: c.text.trim() }));
  });
  const multi = cellLines.filter((c) => c.length >= 2);
  if (!multi.length) return { rows: [], loose: cellLines.length };
  // column starts: cluster the left edges of cells
  const xs = multi.flatMap((c) => c.map((x) => x.x)).sort((a, b) => a - b);
  const clusters: { x: number; n: number }[] = [];
  for (const x of xs) {
    const c = clusters[clusters.length - 1];
    if (c && x - c.x / c.n <= 6) {
      c.x += x;
      c.n++;
    } else clusters.push({ x, n: 1 });
  }
  const need = Math.max(2, Math.floor(multi.length * 0.25));
  let starts = clusters.filter((c) => c.n >= need).map((c) => c.x / c.n);
  if (starts.length < 2) starts = clusters.map((c) => c.x / c.n);
  const rows: string[][] = [];
  let loose = 0;
  for (const cells of cellLines) {
    if (cells.length < 2) {
      // a lone piece of text under a column (a wrapped cell or a one-value row) is kept; titles are not
      const only = cells[0];
      const col = starts.findIndex((s, i) => only.x >= s - 6 && (i + 1 >= starts.length || only.x < starts[i + 1] - 6));
      if (col > 0 && rows.length) {
        const prev = rows[rows.length - 1];
        prev[col] = prev[col] ? `${prev[col]} ${only.text}` : only.text;
      } else loose++;
      continue;
    }
    const row = new Array<string>(starts.length).fill('');
    for (const c of cells) {
      let col = 0;
      for (let i = 0; i < starts.length; i++) if (c.x >= starts[i] - 6) col = i;
      row[col] = row[col] ? `${row[col]} ${c.text}` : c.text;
    }
    rows.push(row);
  }
  return { rows, loose };
};

export const readPdf = async (bytes: Uint8Array, o: ReadOptions, l: Limits): Promise<Tables> => {
  // the minified builds: the plain ones clash with webpack's module runtime inside a worker
  const pdfjs = (await import('pdfjs-dist/legacy/build/pdf.min.mjs')) as typeof import('pdfjs-dist/legacy/build/pdf.mjs');
  // the parser runs in this thread (this is already a worker): no second worker, no eval
  const g = globalThis as { pdfjsWorker?: unknown };
  if (!g.pdfjsWorker) g.pdfjsWorker = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs');
  let doc;
  try {
    doc = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, stopAtErrors: false, verbosity: 0 }).promise;
  } catch (e) {
    const msg = e instanceof Error ? e.message : '';
    if (/password/i.test(msg)) throw new DataError('This PDF is protected with a password. Open it with the password and save an unlocked copy first.');
    throw new DataError('This PDF could not be read. It may be damaged.');
  }
  const pages = Math.min(doc.numPages, 500);
  const perPage: string[][][] = [];
  let scans = 0;
  let loose = 0;
  try {
    for (let i = 1; i <= pages; i++) {
      const page = await doc.getPage(i);
      const tc = await page.getTextContent();
      const items: PdfItem[] = [];
      for (const it of tc.items) {
        if (!('str' in it)) continue;
        const t = it.transform as number[];
        items.push({ str: it.str, x: t[4], y: t[5], w: it.width, h: it.height || Math.hypot(t[2], t[3]) });
      }
      if (!items.some((x) => x.str.trim())) scans++;
      const r = layoutTable(items);
      loose += r.loose;
      perPage.push(r.rows);
      page.cleanup();
      if (perPage.reduce((s, x) => s + x.length, 0) * 10 > l.cells) throw new LimitError('This PDF has more table rows than this device can keep.');
    }
  } finally {
    await doc.destroy();
  }
  const pagesWithRows = perPage.map((r, i) => ({ page: i + 1, rows: r })).filter((x) => x.rows.length);
  if (!pagesWithRows.length) {
    if (scans === pages) throw new DataError('This PDF has no text, only images (a scan). Use the OCR tool to read it, then “Open as table” there.');
    throw new DataError('No tables found in this PDF: the text is not laid out in columns.');
  }
  const names = ['All pages', ...pagesWithRows.map((x) => `Page ${x.page}`)];
  const pick = names.indexOf(o.sheet ?? '');
  const chosen = pick > 0 ? [pagesWithRows[pick - 1]] : pagesWithRows;
  // pages joined: the widest page sets the columns; a header repeated on each page is dropped
  let rows = chosen.flatMap((x) => x.rows).slice(o.skipRows);
  const header = o.header && rows.length ? rows[0] : null;
  if (header) {
    const key = header.join('\u0000');
    rows = rows.slice(1).filter((r) => r.join('\u0000') !== key);
  }
  const ds = textTable(header, rows, 'pdf', o, l);
  ds.meta.details.push({ label: 'Pages', value: `${chosen.length} with tables of ${doc.numPages}` });
  if (doc.numPages > pages) ds.meta.warnings.push(`Only the first ${pages} pages were read.`);
  if (scans) ds.meta.warnings.push(`${scans === 1 ? '1 page is an image (a scan) and was' : `${scans} pages are images (scans) and were`} skipped. Use the OCR tool for ${scans === 1 ? 'it' : 'them'}.`);
  if (loose) ds.meta.warnings.push(`${loose === 1 ? '1 line' : `${loose} lines`} outside the table (titles, notes) ${loose === 1 ? 'was' : 'were'} left out.`);
  ds.meta.warnings.push('Tables read from a PDF are a best guess from where the text sits. Check the result: merged cells and wrapped text may land in the wrong place.');
  return { dataset: ds, sheets: pagesWithRows.length > 1 ? names : undefined };
};
