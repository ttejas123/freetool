/* Messages between the page and the data worker. Types only: the page imports nothing heavy. */
import type { Detail } from '@/lib/data/dataset';
import type { FormatId } from '@/lib/data/formats';
import type { Loss, ReadOptions, WriteOptions } from '@/lib/data/options';
import type { ParquetInfo } from '@/lib/data/readers/parquet';
import type { Steps, View } from '@/lib/data/transform';
import type { Op, OpReport } from '@/lib/data/ops';
import type { Profile } from '@/lib/data/profile';

export interface ColumnInfo {
  name: string;
  /** Exact type, e.g. "decimal(38,10)". */
  type: string;
  /** Plain word, e.g. "number". */
  word: string;
  /** Right-align in the table. */
  numeric: boolean;
  /** Lists and objects: shown as JSON, opened as a tree. */
  nested: boolean;
  /** Empty cells. */
  empty: number;
}

export interface SourceInfo {
  format: FormatId;
  rows: number;
  columns: ColumnInfo[];
  details: Detail[];
  warnings: string[];
  sheets?: string[];
  encoding?: string;
  parquet?: ParquetInfo;
  schema?: Record<string, string>;
}

export interface ResultInfo {
  rows: number;
  columns: ColumnInfo[];
  removed: { empty: number; dupes: number };
  /** Columns before the column choices. */
  available: { name: string; type: string }[];
  /** Rows after the table's search and filters. */
  shown: number;
  edits: number;
  /** Columns before the steps (after reading and the basic clean-up). */
  baseColumns: string[];
  /** What each step did (in order; switched-off steps are left out). */
  reports: OpReport[];
  /** Cells can be edited (no step made new rows). */
  editable: boolean;
  /** The table shows the data as it is after this step. */
  stopAt?: string;
}

export interface RowWindow {
  start: number;
  /** Display text per cell; null for an empty cell. */
  cells: (string | null)[][];
  /** Output row numbers (stable while the steps stay the same). */
  rows: number[];
}

export interface TreeNode {
  key: string;
  text: string;
  kind: 'null' | 'bool' | 'number' | 'text' | 'date' | 'binary' | 'list' | 'struct';
  children?: TreeNode[];
  /** Items or fields, for lists and objects. */
  size?: number;
}

export interface Exported {
  bytes: Uint8Array;
  rows: number;
  losses: Loss[];
  /** Start of the output for text formats. */
  preview?: string;
  previewCut?: boolean;
}

/** One request; `key` names a dataset. */
export type Request =
  | { type: 'open'; key: string; file: Blob; name: string; options: ReadOptions }
  | { type: 'steps'; key: string; steps: Steps }
  | { type: 'view'; key: string; view: View }
  | { type: 'rows'; key: string; start: number; end: number; full?: boolean; columns?: string[] }
  | { type: 'cell'; key: string; row: number; column: string }
  | { type: 'edit'; key: string; row: number; column: string; text: string }
  | { type: 'undoEdits'; key: string }
  | { type: 'tree'; key: string; row: number }
  | { type: 'export'; key: string; format: FormatId; options: WriteOptions; preview: number; all: boolean }
  | { type: 'ops'; key: string; ops: Op[]; stopAt?: string }
  | { type: 'profile'; key: string }
  | { type: 'sql'; sql: string; tables: { key: string; name: string }[] }
  | { type: 'convert'; file: Blob; name: string; options: ReadOptions; clean: Steps; ops: Op[]; format: FormatId; write: WriteOptions }
  | { type: 'unpack'; file: Blob; name: string }
  | { type: 'close'; key: string };

export type Reply =
  | { type: 'opened'; source: SourceInfo; result: ResultInfo }
  | { type: 'result'; result: ResultInfo }
  | { type: 'rows'; window: RowWindow }
  | { type: 'cell'; text: string; edit: string; editable: boolean; type_: string }
  | { type: 'edited'; result: ResultInfo; error?: string }
  | { type: 'tree'; node: TreeNode }
  | { type: 'exported'; out: Exported }
  | { type: 'profile'; profile: Profile }
  | { type: 'sqlResult'; bytes: Uint8Array; rows: number; columns: ColumnInfo[]; cells: (string | null)[][]; ms: number }
  | { type: 'converted'; out: Exported; skipped: { step: number; error: string }[] }
  | { type: 'unpacked'; files: { name: string; bytes: Uint8Array }[]; skipped: string[] }
  | { type: 'closed' };

export type ToWorker = Request & { id: number };
export type FromWorker = { id: number; ok: true; reply: Reply } | { id: number; ok: false; error: string; limit?: boolean } | { id: 0; ready: true };
