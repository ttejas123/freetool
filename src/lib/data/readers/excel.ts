/*
 * Excel (xlsx, xlsm, xls, xlsb) and OpenDocument (ods) through SheetJS Community Edition.
 * Dates are read from the cell's number format and the workbook's date system (1900 or 1904),
 * as dates, wall-clock timestamps or times. Formula cells give their saved result.
 */
import * as XLSX from 'xlsx';
import { uniqueNames, makeColumn, type Dataset } from '../dataset';
import { DataError, checkCells, type Limits } from '../limits';
import type { ReadOptions } from '../options';
import { LocalDate, TimeOfDay, Timestamp, type Value } from '../value';

export const listSheets = (bytes: Uint8Array): string[] => {
  const wb = XLSX.read(bytes, { type: 'array', bookSheets: true });
  return wb.SheetNames;
};

/** Excel serial date → days since 1970 and milliseconds into the day. */
const serialToParts = (serial: number, date1904: boolean): { days: number; ms: number } => {
  let whole = Math.floor(serial);
  let ms = Math.round((serial - whole) * 86_400_000);
  if (ms >= 86_400_000) {
    whole += 1;
    ms -= 86_400_000;
  }
  // 1900 system: day 60 is the fictitious 1900-02-29; days before it are one off
  const days = date1904 ? whole - 24107 : whole < 61 ? whole - 25568 : whole - 25569;
  return { days, ms };
};

const hasDatePart = (fmt: string) => /[yd]/i.test(fmt.replace(/"[^"]*"|\[[^\]]*\]/g, ''));
const hasTimePart = (fmt: string) => /[hs]/i.test(fmt.replace(/"[^"]*"|\[[^\]]*\]/g, '')) || /AM\/PM|A\/P/i.test(fmt);

export const readExcel = (bytes: Uint8Array, o: ReadOptions, format: string, l: Limits): Dataset & { sheets: string[] } => {
  let wb: XLSX.WorkBook;
  try {
    wb = XLSX.read(bytes, { type: 'array', cellDates: false, cellNF: true, cellText: false, dense: true, cellFormula: false, cellHTML: false, sheets: o.sheet });
  } catch (e) {
    throw new DataError(`This spreadsheet could not be read: ${(e as Error).message}`);
  }
  const sheets = wb.SheetNames;
  if (!sheets.length) throw new DataError('This workbook has no sheets.');
  const name = o.sheet && sheets.includes(o.sheet) ? o.sheet : sheets[0];
  const ws = wb.Sheets[name];
  const date1904 = !!wb.Workbook?.WBProps?.date1904;
  const warnings: string[] = [];
  const empty = { columns: [], rows: 0, meta: { format, details: [{ label: 'Sheet', value: name }], warnings }, sheets };
  if (!ws || !ws['!ref']) return empty;

  const range = XLSX.utils.decode_range(ws['!ref']);
  const data = (ws as unknown as { '!data'?: (XLSX.CellObject | undefined)[][] })['!data'] ?? [];
  const firstRow = range.s.r + Math.max(0, o.skipRows);
  const width = range.e.c - range.s.c + 1;
  const height = range.e.r - firstRow + 1;
  if (height <= 0) return empty;
  checkCells(height, width, l);

  let errors = 0;
  let errorExample = '';
  const cellValue = (c: XLSX.CellObject | undefined): Value => {
    if (!c || c.t === 'z' || c.v === undefined || c.v === null) return null;
    switch (c.t) {
      case 'b':
        return !!c.v;
      case 's':
        return String(c.v);
      case 'e':
        errors++;
        errorExample ||= String(c.w ?? XLSX.utils.format_cell(c));
        return null;
      case 'd':
        return c.v instanceof Date ? new Timestamp(BigInt(c.v.getTime()) * 1_000_000n, null) : String(c.v);
      case 'n': {
        const v = c.v as number;
        const fmt = typeof c.z === 'string' ? c.z : '';
        if (fmt && XLSX.SSF.is_date(fmt)) {
          const { days, ms } = serialToParts(v, date1904);
          const dateish = hasDatePart(fmt);
          const timeish = hasTimePart(fmt);
          if (!dateish && timeish && v < 1) return new TimeOfDay(BigInt(ms) * 1_000_000n);
          if (dateish && !timeish && ms === 0) return new LocalDate(days);
          return new Timestamp((BigInt(days) * 86_400_000n + BigInt(ms)) * 1_000_000n, null);
        }
        return v;
      }
      default:
        return c.v === undefined ? null : String(c.v);
    }
  };

  const rowAt = (r: number) => data[r] ?? [];
  const header = o.header ? Array.from({ length: width }, (_, i) => {
    const v = cellValue(rowAt(firstRow)[range.s.c + i]);
    return v === null ? '' : String(v instanceof Object ? v.toString() : v);
  }) : Array.from({ length: width }, (_, i) => XLSX.utils.encode_col(range.s.c + i));
  const start = o.header ? firstRow + 1 : firstRow;
  const n = range.e.r - start + 1;
  const names = uniqueNames(header);
  const columns = names.map((nm, i) => {
    const vals = new Array<Value>(Math.max(0, n));
    for (let r = 0; r < n; r++) vals[r] = cellValue(rowAt(start + r)[range.s.c + i]);
    return makeColumn(nm, vals);
  });
  // drop trailing fully empty rows (formatted but blank)
  let rows = Math.max(0, n);
  while (rows > 0 && columns.every((c) => c.values[rows - 1] === null)) rows--;
  if (rows < n) for (const c of columns) c.values.length = rows;

  if (errors) warnings.push(`${errors.toLocaleString('en')} cells hold Excel errors (such as ${errorExample}) and are read as empty.`);
  const merges = (ws['!merges'] ?? []).length;
  if (merges) warnings.push(`${merges} merged cell ranges: only the top-left cell of each has the value.`);
  return {
    columns,
    rows,
    sheets,
    meta: {
      format,
      details: [
        { label: 'Sheet', value: name },
        { label: 'Sheets in file', value: String(sheets.length) },
        { label: 'Date system', value: date1904 ? '1904' : '1900' },
      ],
      warnings,
    },
  };
};
