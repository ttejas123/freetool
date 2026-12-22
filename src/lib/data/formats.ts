/*
 * The format registry: what each format is called, how it is recognised, whether it can be read
 * and written, and what it can hold. This file has no dependencies so the page can import it;
 * the readers and writers themselves load in the worker (io.ts).
 *
 * Every readable format converts to every writable one (through the typed dataset), so the
 * compatibility matrix is "readable × writable". What a target cannot hold is reported as a loss.
 */

export type FormatId =
  | 'csv'
  | 'tsv'
  | 'json'
  | 'jsonl'
  | 'xml'
  | 'yaml'
  | 'xlsx'
  | 'xls'
  | 'xlsb'
  | 'ods'
  | 'parquet'
  | 'arrow'
  | 'arrows'
  | 'feather'
  | 'markdown'
  | 'html'
  | 'sql';

export interface Holds {
  /** Keeps types (numbers, dates…) instead of text. */
  types: boolean;
  /** Keeps lists and objects. */
  nested: boolean;
  /** Integers beyond 2^53 exactly. */
  bigint: boolean;
  /** Decimals with every digit. */
  decimal: boolean;
  /** Time zones of timestamps. */
  zone: boolean;
  /** Binary data. */
  binary: boolean;
  /** Empty cells as null, different from empty text. */
  nulls: boolean;
}

export interface FormatInfo {
  id: FormatId;
  name: string;
  /** Short note for the picker. */
  hint: string;
  exts: string[];
  mime: string;
  binary: boolean;
  read: boolean;
  write: boolean;
  holds: Holds;
  /** Most rows a sheet can have (Excel). */
  maxRows?: number;
  maxCols?: number;
}

const flat: Holds = { types: false, nested: false, bigint: true, decimal: true, zone: true, binary: false, nulls: false };

export const FORMATS: FormatInfo[] = [
  { id: 'csv', name: 'CSV', hint: 'For spreadsheets', exts: ['csv', 'txt'], mime: 'text/csv', binary: false, read: true, write: true, holds: flat },
  { id: 'tsv', name: 'TSV', hint: 'Tab separated', exts: ['tsv', 'tab'], mime: 'text/tab-separated-values', binary: false, read: true, write: true, holds: flat },
  { id: 'json', name: 'JSON', hint: 'A list of objects', exts: ['json'], mime: 'application/json', binary: false, read: true, write: true, holds: { types: true, nested: true, bigint: true, decimal: true, zone: true, binary: false, nulls: true } },
  { id: 'jsonl', name: 'JSON Lines', hint: 'One object per line', exts: ['jsonl', 'ndjson'], mime: 'application/x-ndjson', binary: false, read: true, write: true, holds: { types: true, nested: true, bigint: true, decimal: true, zone: true, binary: false, nulls: true } },
  { id: 'xml', name: 'XML', hint: 'Rows as elements', exts: ['xml'], mime: 'application/xml', binary: false, read: true, write: true, holds: { types: false, nested: true, bigint: true, decimal: true, zone: true, binary: false, nulls: false } },
  { id: 'yaml', name: 'YAML', hint: 'For config files', exts: ['yaml', 'yml'], mime: 'application/yaml', binary: false, read: true, write: true, holds: { types: true, nested: true, bigint: true, decimal: true, zone: true, binary: true, nulls: true } },
  { id: 'xlsx', name: 'Excel', hint: '.xlsx workbook', exts: ['xlsx', 'xlsm'], mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', binary: true, read: true, write: true, holds: { types: true, nested: false, bigint: false, decimal: false, zone: false, binary: false, nulls: true }, maxRows: 1_048_576, maxCols: 16_384 },
  { id: 'xls', name: 'Excel 97–2003', hint: '.xls, older Excel', exts: ['xls'], mime: 'application/vnd.ms-excel', binary: true, read: true, write: true, holds: { types: true, nested: false, bigint: false, decimal: false, zone: false, binary: false, nulls: true }, maxRows: 65_536, maxCols: 256 },
  { id: 'xlsb', name: 'Excel binary', hint: '.xlsb workbook', exts: ['xlsb'], mime: 'application/vnd.ms-excel.sheet.binary.macroEnabled.12', binary: true, read: true, write: true, holds: { types: true, nested: false, bigint: false, decimal: false, zone: false, binary: false, nulls: true }, maxRows: 1_048_576, maxCols: 16_384 },
  { id: 'ods', name: 'OpenDocument', hint: '.ods spreadsheet', exts: ['ods'], mime: 'application/vnd.oasis.opendocument.spreadsheet', binary: true, read: true, write: true, holds: { types: true, nested: false, bigint: false, decimal: false, zone: false, binary: false, nulls: true }, maxRows: 1_048_576, maxCols: 16_384 },
  { id: 'parquet', name: 'Parquet', hint: 'Small, typed, for data tools', exts: ['parquet', 'pq'], mime: 'application/vnd.apache.parquet', binary: true, read: true, write: true, holds: { types: true, nested: false, bigint: true, decimal: true, zone: false, binary: true, nulls: true } },
  { id: 'arrow', name: 'Arrow', hint: 'Arrow IPC file', exts: ['arrow'], mime: 'application/vnd.apache.arrow.file', binary: true, read: true, write: true, holds: { types: true, nested: true, bigint: true, decimal: true, zone: true, binary: true, nulls: true } },
  { id: 'arrows', name: 'Arrow stream', hint: 'Arrow IPC stream', exts: ['arrows'], mime: 'application/vnd.apache.arrow.stream', binary: true, read: true, write: true, holds: { types: true, nested: true, bigint: true, decimal: true, zone: true, binary: true, nulls: true } },
  { id: 'feather', name: 'Feather', hint: 'Feather v2 for pandas and R', exts: ['feather'], mime: 'application/vnd.apache.arrow.file', binary: true, read: true, write: true, holds: { types: true, nested: true, bigint: true, decimal: true, zone: true, binary: true, nulls: true } },
  { id: 'markdown', name: 'Markdown', hint: 'Table for docs', exts: ['md'], mime: 'text/markdown', binary: false, read: false, write: true, holds: flat },
  { id: 'html', name: 'HTML', hint: 'Table for web pages', exts: ['html'], mime: 'text/html', binary: false, read: false, write: true, holds: flat },
  { id: 'sql', name: 'SQL', hint: 'CREATE TABLE and INSERT', exts: ['sql'], mime: 'application/sql', binary: false, read: false, write: true, holds: { types: true, nested: false, bigint: true, decimal: true, zone: true, binary: false, nulls: true } },
];

export const formatInfo = (id: FormatId): FormatInfo => FORMATS.find((f) => f.id === id)!;
export const READABLE = FORMATS.filter((f) => f.read);
export const WRITABLE = FORMATS.filter((f) => f.write);
export const ACCEPT = [...new Set(READABLE.flatMap((f) => f.exts.map((e) => `.${e}`)))].join(',');

/** Format from a file name (null when the extension is unknown). */
export const formatFromName = (name: string): FormatId | null => {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  return READABLE.find((f) => f.exts.includes(ext))?.id ?? null;
};

/** Every supported direction (for the docs and the "Formats" sheet). */
export const matrix = (): { from: FormatId; to: FormatId }[] => READABLE.flatMap((r) => WRITABLE.map((w) => ({ from: r.id, to: w.id })));

const ascii = (b: Uint8Array, from: number, len: number) => String.fromCharCode(...b.subarray(from, from + len));

/**
 * Recognises a format from the first bytes. Zip files are told apart by their entries
 * (the caller passes the entry names), OLE files are old Excel.
 */
export const sniffBytes = (b: Uint8Array, zipEntries?: string[]): FormatId | 'zip' | 'gzip' | 'ole' | 'pdf' | null => {
  if (b.length >= 4 && ascii(b, 0, 4) === 'PAR1') return 'parquet';
  if (b.length >= 6 && ascii(b, 0, 6) === 'ARROW1') return 'arrow';
  // Arrow stream: continuation marker 0xFFFFFFFF then a flatbuffer message
  if (b.length >= 8 && b[0] === 0xff && b[1] === 0xff && b[2] === 0xff && b[3] === 0xff) return 'arrows';
  if (b[0] === 0x1f && b[1] === 0x8b) return 'gzip';
  if (b.length >= 8 && b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0) return 'ole';
  if (b.length >= 4 && ascii(b, 0, 4) === '%PDF') return 'pdf';
  if (b[0] === 0x50 && b[1] === 0x4b && (b[2] === 3 || b[2] === 5)) {
    if (!zipEntries) return 'zip';
    if (zipEntries.includes('xl/workbook.bin')) return 'xlsb';
    if (zipEntries.includes('xl/workbook.xml')) return 'xlsx';
    if (zipEntries.includes('content.xml') && zipEntries.includes('mimetype')) return 'ods';
    return 'zip';
  }
  return null;
};

/** Recognises a text format from its start. */
export const sniffText = (text: string): FormatId => {
  const t = text.replace(/^\uFEFF/, '').trimStart();
  if (t.startsWith('<')) return 'xml';
  if (t.startsWith('[')) return 'json';
  if (t.startsWith('{')) {
    // several objects on separate lines: JSON Lines
    const lines = t.split(/\r?\n/, 6).filter((l) => l.trim());
    if (lines.length > 1 && lines.every((l) => /^\s*\{.*\}\s*$/.test(l))) return 'jsonl';
    return 'json';
  }
  const first = t.split(/\r?\n/, 1)[0] ?? '';
  if (/^---\s*$/.test(first) || (/^[\w"' .-]+:\s/.test(first) && !first.includes(',') && !first.includes('\t'))) return 'yaml';
  if (/^-\s+\S/.test(first)) return 'yaml';
  const tabs = (first.match(/\t/g) ?? []).length;
  const commas = (first.match(/,/g) ?? []).length;
  const semis = (first.match(/;/g) ?? []).length;
  if (tabs > commas && tabs >= semis) return 'tsv';
  return 'csv';
};
