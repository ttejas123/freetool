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
  | 'sql'
  | 'fixed'
  | 'msgpack'
  | 'cbor'
  | 'bson'
  | 'toml'
  | 'avro'
  | 'protobuf'
  | 'geojson'
  | 'gpx'
  | 'kml'
  | 'sqlite'
  | 'pdf'
  | 'docx';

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
  /** Binary, but with no signature at the start: recognised by its name only. */
  noMagic?: boolean;
  /** Read only with a choice the person makes first (a schema). */
  needs?: 'schema';
}

const flat: Holds = { types: false, nested: false, bigint: true, decimal: true, zone: true, binary: false, nulls: false };
const tree = (h: Partial<Holds>): Holds => ({ types: true, nested: true, bigint: true, decimal: true, zone: true, binary: true, nulls: true, ...h });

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
  { id: 'sql', name: 'SQL', hint: 'Dumps in, INSERT or COPY out', exts: ['sql'], mime: 'application/sql', binary: false, read: true, write: true, holds: { types: true, nested: false, bigint: true, decimal: true, zone: true, binary: false, nulls: true } },
  { id: 'sqlite', name: 'SQLite', hint: 'A database file', exts: ['sqlite', 'db', 'sqlite3'], mime: 'application/vnd.sqlite3', binary: true, read: true, write: true, holds: tree({ nested: false, decimal: false }) },
  { id: 'fixed', name: 'Fixed width', hint: 'Columns lined up with spaces', exts: ['fwf', 'prn'], mime: 'text/plain', binary: false, read: true, write: true, holds: flat },
  { id: 'toml', name: 'TOML', hint: 'An array of tables', exts: ['toml'], mime: 'application/toml', binary: false, read: true, write: true, holds: tree({ decimal: false, binary: false, nulls: false }) },
  { id: 'msgpack', name: 'MessagePack', hint: 'Compact binary JSON', exts: ['msgpack', 'mpk'], mime: 'application/vnd.msgpack', binary: true, noMagic: true, read: true, write: true, holds: tree({ decimal: false, zone: false }) },
  { id: 'cbor', name: 'CBOR', hint: 'Binary JSON, RFC 8949', exts: ['cbor'], mime: 'application/cbor', binary: true, noMagic: true, read: true, write: true, holds: tree({}) },
  { id: 'bson', name: 'BSON', hint: 'MongoDB documents', exts: ['bson'], mime: 'application/bson', binary: true, noMagic: true, read: true, write: true, holds: tree({ zone: false }) },
  { id: 'avro', name: 'Avro', hint: 'Typed rows for Kafka and Hadoop', exts: ['avro'], mime: 'application/avro', binary: true, read: true, write: true, holds: tree({ nested: false, zone: false }) },
  { id: 'protobuf', name: 'Protobuf', hint: 'Binary messages, needs the .proto', exts: ['pb', 'protobuf', 'binpb'], mime: 'application/x-protobuf', binary: true, noMagic: true, needs: 'schema', read: true, write: false, holds: tree({ decimal: false, zone: false }) },
  { id: 'geojson', name: 'GeoJSON', hint: 'Map features', exts: ['geojson'], mime: 'application/geo+json', binary: false, read: true, write: true, holds: tree({ binary: false }) },
  { id: 'gpx', name: 'GPX', hint: 'GPS tracks and waypoints', exts: ['gpx'], mime: 'application/gpx+xml', binary: false, read: true, write: false, holds: flat },
  { id: 'kml', name: 'KML', hint: 'Google Earth placemarks', exts: ['kml'], mime: 'application/vnd.google-earth.kml+xml', binary: false, read: true, write: false, holds: flat },
  { id: 'pdf', name: 'PDF tables', hint: 'Tables from text PDFs', exts: ['pdf'], mime: 'application/pdf', binary: true, read: true, write: false, holds: flat },
  { id: 'docx', name: 'Word tables', hint: 'Tables in a .docx', exts: ['docx'], mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', binary: true, read: true, write: false, holds: flat },
];

export const formatInfo = (id: FormatId): FormatInfo => FORMATS.find((f) => f.id === id)!;
export const READABLE = FORMATS.filter((f) => f.read);
export const WRITABLE = FORMATS.filter((f) => f.write);
/** Archives that are unpacked into their files. */
export const ARCHIVE_EXTS = ['zip', 'gz', 'tgz'];
export const ACCEPT = [...new Set([...READABLE.flatMap((f) => f.exts), ...ARCHIVE_EXTS].map((e) => `.${e}`))].join(',');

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
export const sniffBytes = (b: Uint8Array, zipEntries?: string[]): FormatId | 'zip' | 'gzip' | 'ole' | null => {
  if (b.length >= 4 && ascii(b, 0, 4) === 'PAR1') return 'parquet';
  if (b.length >= 16 && ascii(b, 0, 15) === 'SQLite format 3' && b[15] === 0) return 'sqlite';
  if (b.length >= 4 && ascii(b, 0, 3) === 'Obj' && b[3] === 1) return 'avro';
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
    if (zipEntries.includes('word/document.xml')) return 'docx';
    return 'zip';
  }
  return null;
};

/** Recognises a text format from its start. */
export const sniffText = (text: string): FormatId => {
  const t = text.replace(/^\uFEFF/, '').trimStart();
  if (t.startsWith('<')) {
    const head = t.slice(0, 2000);
    if (/<gpx[\s>]/.test(head)) return 'gpx';
    if (/<kml[\s>]/.test(head)) return 'kml';
    return 'xml';
  }
  if (t.startsWith('{') && /"type"\s*:\s*"(FeatureCollection|Feature)"/.test(t.slice(0, 4000))) return 'geojson';
  if (/^(--|\/\*|(CREATE|INSERT|COPY|SET|BEGIN|DROP|LOCK)\s)/i.test(t)) return 'sql';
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
  if (/^\[\[?[\w."' -]+\]\]?\s*(#.*)?$/.test(first) || /^[\w"'.-]+\s*=\s*\S/.test(first)) return 'toml';
  const tabs = (first.match(/\t/g) ?? []).length;
  const commas = (first.match(/,/g) ?? []).length;
  const semis = (first.match(/;/g) ?? []).length;
  if (tabs > commas && tabs >= semis) return 'tsv';
  return 'csv';
};
