/* Read and write options, shared by the page and the worker (no dependencies). */
import type { WriteEncoding } from './encoding';
import type { FormatId } from './formats';
import type { TextTypes } from './types';

export interface ReadOptions {
  /** Read as this format instead of the detected one. */
  format?: FormatId;
  encoding: string;
  /** CSV: "" detects. */
  delimiter: string;
  quote: string;
  /** CSV escape character inside quotes ("" means doubled quotes). */
  escape: string;
  /** The first row (after skipped rows) holds the column names. */
  header: boolean;
  /** Rows to skip before the header (CSV, Excel). */
  skipRows: number;
  /** Cell texts read as empty (null). */
  nullTokens: string[];
  /** Spot numbers, yes/no and dates in text. */
  types: TextTypes;
  /** Excel sheet. */
  sheet?: string;
  /** JSON, YAML, XML: where the records are ("data.items", "catalog/book"). Empty finds them. */
  recordPath: string;
  /** Parquet: only these columns (empty: all). */
  columns: string[];
  /** Parquet: rows to read. */
  rowStart?: number;
  rowEnd?: number;
  /** Fixed width: column widths ("10, 5, 8"); empty finds them from the blank columns. */
  widths?: string;
  /** Protobuf: the .proto schema text, the message name and how messages are framed. */
  protoSchema?: string;
  protoType?: string;
  protoFraming?: 'single' | 'delimited';
}

export const defaultRead = (): ReadOptions => ({
  encoding: 'auto',
  delimiter: '',
  quote: '"',
  escape: '"',
  header: true,
  skipRows: 0,
  nullTokens: [''],
  types: { on: true, dates: true },
  recordPath: '',
  columns: [],
});

export type QuoteMode = 'needed' | 'all' | 'text';
export type DateStyle = 'iso' | 'dmy' | 'mdy' | 'ymd-slash';

export interface WriteOptions {
  /* text tables */
  delimiter: string;
  quote: string;
  quoteMode: QuoteMode;
  lineEnding: '\n' | '\r\n';
  header: boolean;
  /** Text written for empty cells. */
  nullText: string;
  encoding: WriteEncoding;
  /** Decimal separator for numbers in text formats. */
  decimalSep: '.' | ',';
  dateStyle: DateStyle;
  /** Space or "T" between date and time. */
  timeSep: ' ' | 'T';
  /** Prefix cells that start with = + - @ so spreadsheets do not run them as formulas. */
  formulaGuard: boolean;
  /* JSON, YAML, XML */
  indent: number;
  /** Write integers beyond 2^53 and long decimals as "text" (for JavaScript apps). */
  bigAsText: boolean;
  /** "address.city" columns become nested objects. */
  nest: boolean;
  xmlRoot: string;
  xmlRow: string;
  /* spreadsheets */
  sheetName: string;
  /* Parquet */
  compression: 'snappy' | 'uncompressed';
  rowGroupSize: number;
  /* SQL */
  table: string;
  batch: number;
  dialect: 'postgres' | 'mysql' | 'sqlite';
  /** Column for PRIMARY KEY ('' for none). Left out when its values repeat or are empty. */
  primaryKey: string;
  /** NOT NULL on columns with no empty cells. */
  notNull: boolean;
  /** INSERT statements, or a COPY script (PostgreSQL only). */
  sqlStatements: 'insert' | 'copy';
  createTable: boolean;
}

export const defaultWrite = (): WriteOptions => ({
  delimiter: ',',
  quote: '"',
  quoteMode: 'needed',
  lineEnding: '\n',
  header: true,
  nullText: '',
  encoding: 'utf-8',
  decimalSep: '.',
  dateStyle: 'iso',
  timeSep: 'T',
  formulaGuard: true,
  indent: 2,
  bigAsText: false,
  nest: false,
  xmlRoot: 'rows',
  xmlRow: 'row',
  sheetName: 'Data',
  compression: 'snappy',
  rowGroupSize: 100_000,
  table: 'data',
  batch: 500,
  dialect: 'postgres',
  primaryKey: '',
  notNull: false,
  sqlStatements: 'insert',
  createTable: true,
});

export interface Loss {
  column?: string;
  /** changed: a value is different in the output. text: kept, but as text. dropped: left out. */
  kind: 'changed' | 'text' | 'dropped';
  message: string;
  count: number;
  example?: string;
}

export interface WriteResult {
  bytes: Uint8Array;
  rows: number;
  losses: Loss[];
}
