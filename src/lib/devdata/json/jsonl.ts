/*
 * JSON Lines / NDJSON: one JSON value per line. Lines are read one by one (in chunks, so a
 * worker can report progress and stop), blank lines are skipped, and each bad line is reported
 * with its number instead of failing the whole file.
 */
import type { Value } from '../value';
import { parseDocument, type Issue } from './parse';
import { stringify, type StringifyOptions } from './stringify';

export interface JsonlResult {
  values: Value[];
  errors: (Issue & { lineNo: number })[];
  lines: number;
  blank: number;
}

export interface JsonlOptions {
  /** Stop after this many errors. */
  maxErrors?: number;
  /** Called every `every` lines; return false to stop. */
  onProgress?: (done: number, total: number) => boolean | void;
  every?: number;
}

export const parseJsonl = (text: string, o: JsonlOptions = {}): JsonlResult => {
  const values: Value[] = [];
  const errors: JsonlResult['errors'] = [];
  const maxErrors = o.maxErrors ?? 100;
  let blank = 0;
  let start = 0;
  let lineNo = 0;
  const total = text.length;
  while (start <= text.length) {
    let end = text.indexOf('\n', start);
    if (end < 0) end = text.length;
    lineNo++;
    const line = text.slice(start, end).replace(/\r$/, '');
    if (!line.trim()) blank++;
    else {
      const r = parseDocument(line);
      if (r.ok) values.push(r.value!);
      else if (errors.length < maxErrors) errors.push({ ...r.error!, line: lineNo, lineNo, offset: start + r.error!.offset });
    }
    if (o.onProgress && lineNo % (o.every ?? 5000) === 0 && o.onProgress(end, total) === false) break;
    if (end >= text.length) break;
    start = end + 1;
  }
  return { values, errors, lines: lineNo, blank };
};

/** Looks like JSON Lines: two or more lines that each parse alone. */
export const looksLikeJsonl = (text: string): boolean => {
  const lines = text.split(/\r?\n/, 50).filter((l) => l.trim());
  return lines.length > 1 && lines.slice(0, 10).every((l) => parseDocument(l).ok);
};

export const toJsonl = (values: Value[], o: Omit<StringifyOptions, 'indent'> = {}) => values.map((v) => stringify(v, { ...o, indent: 0 })).join('\n') + (values.length ? '\n' : '');
