/*
 * Reading and writing by format id. Used by the worker (and the tests); readers and writers for
 * binary formats are loaded only when needed.
 */
import { unzipSync } from 'fflate';
import type { Dataset } from './dataset';
import { decodeText } from './encoding';
import { formatFromName, formatInfo, sniffBytes, sniffText, type FormatId } from './formats';
import { DataError, LimitError, limits as defaultLimits, mb, type Limits } from './limits';
import type { ReadOptions, WriteOptions, WriteResult } from './options';

export interface ReadResult {
  dataset: Dataset;
  format: FormatId;
  /** Excel: the sheets in the file. */
  sheets?: string[];
  /** Text formats: the encoding used. */
  encoding?: string;
  /** Parquet: file-level details for column and row-group choices. */
  parquet?: import('./readers/parquet').ParquetInfo;
}

/** Zip entry names without unpacking anything. */
const zipEntries = (bytes: Uint8Array): string[] => {
  const names: string[] = [];
  try {
    unzipSync(bytes, {
      filter: (f) => {
        names.push(f.name);
        return false;
      },
    });
  } catch {
    // not a readable zip
  }
  return names;
};

/** The format of a file: the person's choice, else its bytes, else its name, else its text. */
export const detect = (bytes: Uint8Array, name: string, chosen?: FormatId): { format: FormatId } => {
  if (chosen) return { format: chosen };
  const head = bytes.subarray(0, 16);
  const magic = sniffBytes(head, head[0] === 0x50 && head[1] === 0x4b ? zipEntries(bytes) : undefined);
  if (magic === 'ole') return { format: 'xls' };
  if (magic === 'gzip') throw new DataError('This is a compressed (.gz) file. Unpack it first, then add the file inside.');
  if (magic === 'zip') throw new DataError('This is a zip archive, not a spreadsheet. Unpack it first, then add the files inside.');
  if (magic === 'pdf') throw new DataError('PDF files cannot be read here. Export the table from the PDF as CSV or Excel first.');
  if (magic) return { format: magic };
  const byName = formatFromName(name);
  // a binary format by name but with the wrong bytes
  if (byName && formatInfo(byName).binary) throw new DataError(`This file is named .${name.split('.').pop()} but is not a ${formatInfo(byName).name} file.`);
  if (byName) return { format: byName };
  const text = decodeText(bytes.subarray(0, 64 * 1024)).text;
  return { format: sniffText(text) };
};

export const readData = async (bytes: Uint8Array, name: string, o: ReadOptions, l: Limits = defaultLimits()): Promise<ReadResult> => {
  if (bytes.length > l.fileBytes) throw new LimitError(`This file is ${mb(bytes.length)}, larger than this device can convert in the browser (about ${mb(l.fileBytes)}).`);
  const { format } = detect(bytes, name, o.format);
  const info = formatInfo(format);
  if (!info.read) throw new DataError(`${info.name} files cannot be read, only written.`);

  if (!info.binary) {
    const dec = decodeText(bytes, o.encoding);
    const { text } = dec;
    let dataset: Dataset;
    switch (format) {
      case 'csv':
      case 'tsv': {
        const { readCsv } = await import('./readers/csv');
        dataset = readCsv(text, o, format === 'tsv', l);
        break;
      }
      case 'json': {
        const { readJson } = await import('./readers/structured');
        dataset = readJson(text, o, l);
        break;
      }
      case 'jsonl': {
        const { readJsonl } = await import('./readers/structured');
        dataset = readJsonl(text, o, l);
        break;
      }
      case 'yaml': {
        const { readYaml } = await import('./readers/structured');
        dataset = readYaml(text, o, l);
        break;
      }
      case 'xml': {
        const { readXml } = await import('./readers/structured');
        dataset = readXml(text, o, l);
        break;
      }
      default:
        throw new DataError(`${info.name} cannot be read.`);
    }
    dataset.meta.details.unshift({ label: 'Encoding', value: dec.encoding.toUpperCase() });
    if (dec.replaced) dataset.meta.warnings.push(`${dec.replaced.toLocaleString('en')} characters could not be read in ${dec.encoding} and show as �. Try another encoding.`);
    return { dataset, format, encoding: dec.encoding };
  }

  switch (format) {
    case 'xlsx':
    case 'xls':
    case 'xlsb':
    case 'ods': {
      const { readExcel } = await import('./readers/excel');
      const ds = readExcel(bytes, o, format, l);
      const { sheets, ...dataset } = ds;
      return { dataset, format, sheets };
    }
    case 'parquet': {
      const { readParquet, parquetInfo } = await import('./readers/parquet');
      const dataset = await readParquet(bytes, o, l);
      return { dataset, format, parquet: parquetInfo(bytes) };
    }
    case 'arrow':
    case 'arrows':
    case 'feather': {
      const { readArrow } = await import('./readers/arrow');
      return { dataset: readArrow(bytes, format, l), format };
    }
    default:
      throw new DataError(`${info.name} cannot be read.`);
  }
};

export const writeData = async (ds: Dataset, format: FormatId, o: WriteOptions): Promise<WriteResult> => {
  switch (format) {
    case 'csv':
    case 'tsv': {
      const { writeDelimited } = await import('./writers/text');
      return writeDelimited(ds, o, format === 'tsv');
    }
    case 'markdown': {
      const { writeMarkdown } = await import('./writers/text');
      return writeMarkdown(ds, o);
    }
    case 'html': {
      const { writeHtml } = await import('./writers/text');
      return writeHtml(ds, o);
    }
    case 'json': {
      const { writeJson } = await import('./writers/structured');
      return writeJson(ds, o);
    }
    case 'jsonl': {
      const { writeJsonl } = await import('./writers/structured');
      return writeJsonl(ds, o);
    }
    case 'yaml': {
      const { writeYaml } = await import('./writers/structured');
      return writeYaml(ds, o);
    }
    case 'xml': {
      const { writeXml } = await import('./writers/structured');
      return writeXml(ds, o);
    }
    case 'xlsx':
    case 'xls':
    case 'xlsb':
    case 'ods': {
      const { writeExcel } = await import('./writers/excel');
      return writeExcel(ds, o, format);
    }
    case 'parquet': {
      const { writeParquet } = await import('./writers/parquet');
      return writeParquet(ds, o);
    }
    case 'arrow':
    case 'feather': {
      const { writeArrow } = await import('./writers/arrow');
      return writeArrow(ds, o, 'file');
    }
    case 'arrows': {
      const { writeArrow } = await import('./writers/arrow');
      return writeArrow(ds, o, 'stream');
    }
    case 'sql': {
      const { writeSql } = await import('./writers/sql');
      return writeSql(ds, o);
    }
  }
};
