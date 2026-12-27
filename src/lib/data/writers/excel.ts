/*
 * Excel (xlsx, xls, xlsb) and OpenDocument (ods) through SheetJS. Spreadsheets store numbers as
 * 64-bit floats, have no time zones and no nested values: each such case is reported.
 */
import * as XLSX from 'xlsx';
import type { Dataset } from '../dataset';
import { formatInfo, type FormatId } from '../formats';
import { DataError } from '../limits';
import { LossLog } from '../loss';
import type { WriteOptions, WriteResult } from '../options';
import { Decimal, LocalDate, TimeOfDay, Timestamp, jsonText, show, toBase64, type Value } from '../value';

const MAX_TEXT = 32767;
const SAFE = 9007199254740991n;

/** Days since 1970 → Excel serial (1900 date system; 1900-03-01 is serial 61 because of Excel's fictitious 1900-02-29). */
const serial = (days: number) => (days >= -25508 ? days + 25569 : days + 25568);
/** Earliest date Excel shows: 1900-01-01. */
const MIN_DAYS = -25567;

const sheetName = (s: string) => (s || 'Data').replace(/[\\/?*[\]:]/g, ' ').slice(0, 31).trim() || 'Data';

export const writeExcel = (ds: Dataset, o: WriteOptions, format: FormatId): WriteResult => {
  const info = formatInfo(format);
  if (info.maxRows && ds.rows + (o.header ? 1 : 0) > info.maxRows)
    throw new DataError(`${info.name} sheets hold ${info.maxRows.toLocaleString('en')} rows, and this data has ${ds.rows.toLocaleString('en')}. Choose ${format === 'xls' ? 'Excel (.xlsx)' : 'CSV or Parquet'} instead, or keep fewer rows.`);
  if (info.maxCols && ds.columns.length > info.maxCols) throw new DataError(`${info.name} sheets hold ${info.maxCols.toLocaleString('en')} columns, and this data has ${ds.columns.length.toLocaleString('en')}.`);

  const log = new LossLog();
  const cellOf = (v: Value, col: string): XLSX.CellObject | null => {
    if (v === null) return null;
    if (typeof v === 'boolean') return { t: 'b', v };
    if (typeof v === 'number') {
      if (Number.isFinite(v)) return { t: 'n', v };
      log.add('text', col, 'NaN and Infinity written as text (spreadsheets cannot hold them as numbers)');
      return { t: 's', v: String(v) };
    }
    if (typeof v === 'bigint') {
      if (v <= SAFE && v >= -SAFE) return { t: 'n', v: Number(v) };
      log.add('text', col, 'Integers beyond 15–16 digits written as text, so no digit is lost', String(v));
      return { t: 's', v: String(v) };
    }
    if (v instanceof Decimal) {
      if (v.fitsFloat()) return { t: 'n', v: v.toNumber() };
      log.add('text', col, 'Decimals with more digits than a spreadsheet keeps written as text', v.toString());
      return { t: 's', v: v.toString() };
    }
    if (v instanceof LocalDate) {
      if (v.days < MIN_DAYS) {
        log.add('text', col, 'Dates before 1900 written as text (spreadsheets cannot show them as dates)', v.toString());
        return { t: 's', v: v.toString() };
      }
      return { t: 'n', v: serial(v.days), z: 'yyyy-mm-dd' };
    }
    if (v instanceof Timestamp) {
      const { ns, offset } = v.wall();
      if (offset !== null) log.add('dropped', col, 'Time zones are not kept: times are written in their own zone without the offset', v.toString());
      const ms = Number(ns / 1_000_000n);
      const days = Math.floor(ms / 86_400_000);
      if (days < MIN_DAYS) {
        log.add('text', col, 'Dates before 1900 written as text (spreadsheets cannot show them as dates)', v.toString());
        return { t: 's', v: v.toString() };
      }
      if (ns % 1_000_000n !== 0n) log.add('changed', col, 'Times rounded to milliseconds (the finest a spreadsheet keeps)', v.toString());
      return { t: 'n', v: serial(days) + (ms - days * 86_400_000) / 86_400_000, z: 'yyyy-mm-dd hh:mm:ss' };
    }
    if (v instanceof TimeOfDay) {
      if (v.ns % 1_000_000n !== 0n) log.add('changed', col, 'Times rounded to milliseconds (the finest a spreadsheet keeps)', v.toString());
      return { t: 'n', v: Number(v.ns / 1_000_000n) / 86_400_000, z: 'hh:mm:ss' };
    }
    if (v instanceof Uint8Array) {
      log.add('text', col, 'Binary data written as base64 text');
      return { t: 's', v: toBase64(v) };
    }
    if (typeof v === 'string') {
      if (v.length > MAX_TEXT) {
        log.add('changed', col, `Text longer than ${MAX_TEXT.toLocaleString('en')} characters was cut (the most a cell holds)`, v.slice(0, 40));
        return { t: 's', v: v.slice(0, MAX_TEXT) };
      }
      return { t: 's', v };
    }
    log.add('text', col, 'Lists and objects written as JSON text');
    const s = jsonText(v);
    return { t: 's', v: s.length > MAX_TEXT ? s.slice(0, MAX_TEXT) : s };
  };

  const ws: XLSX.WorkSheet = {};
  const width = ds.columns.length;
  const top = o.header ? 1 : 0;
  ds.columns.forEach((c, k) => {
    if (o.header) ws[XLSX.utils.encode_cell({ r: 0, c: k })] = { t: 's', v: c.name.slice(0, MAX_TEXT) };
    for (let i = 0; i < ds.rows; i++) {
      const cell = cellOf(c.values[i] ?? null, c.name);
      if (cell) ws[XLSX.utils.encode_cell({ r: i + top, c: k })] = cell;
    }
  });
  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(0, ds.rows + top - 1), c: Math.max(0, width - 1) } });
  ws['!cols'] = ds.columns.map((c) => {
    let w = c.name.length;
    for (let i = 0; i < Math.min(ds.rows, 200); i++) {
      const v = c.values[i];
      if (v !== null && v !== undefined) w = Math.max(w, Math.min(60, (v instanceof Uint8Array ? '' : show(v)).length));
    }
    return { wch: Math.min(48, w + 2) };
  });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName(o.sheetName));
  const bookType = format as XLSX.BookType;
  const out = XLSX.write(wb, { bookType: bookType === 'xls' ? 'biff8' : bookType, type: 'array', compression: true }) as ArrayBuffer;
  return { bytes: new Uint8Array(out), rows: ds.rows, losses: log.list() };
};
