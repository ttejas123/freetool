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
  /** Protobuf: the message types in the schema. */
  messages?: string[];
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
  if (magic === 'gzip' || magic === 'zip') return { format: magic as never };
  if (magic) return { format: magic };
  const byName = formatFromName(name);
  // a binary format by name but with the wrong bytes (formats with no signature are trusted)
  if (byName && formatInfo(byName).binary && !formatInfo(byName).noMagic) throw new DataError(`This file is named .${name.split('.').pop()} but is not a ${formatInfo(byName).name} file.`);
  const text = byName && formatInfo(byName).binary ? '' : decodeText(bytes.subarray(0, 64 * 1024)).text;
  // a .json file that holds GeoJSON
  if (byName === 'json' && sniffText(text) === 'geojson') return { format: 'geojson' };
  if (byName) return { format: byName };
  return { format: sniffText(text) };
};

export const readData = async (bytes: Uint8Array, name: string, o: ReadOptions, l: Limits = defaultLimits()): Promise<ReadResult> => {
  if (bytes.length > l.fileBytes) throw new LimitError(`This file is ${mb(bytes.length)}, larger than this device can convert in the browser (about ${mb(l.fileBytes)}).`);
  const { format: found } = detect(bytes, name, o.format);
  // archives: one data file inside is read directly; more are opened one by one from the page
  if ((found as string) === 'gzip' || (found as string) === 'zip') {
    const { unpack } = await import('./archive');
    const { files, skipped } = unpack(bytes, name, l);
    if (files.length === 1) {
      const inner = await readData(files[0].bytes, files[0].name, { ...o, format: undefined }, l);
      inner.dataset.meta.details.push({ label: 'Unpacked from', value: name.split(/[\\/]/).pop() ?? name });
      return inner;
    }
    if (!files.length) throw new DataError(`This archive has no data files this tool reads.${skipped.length ? ` Skipped: ${skipped.slice(0, 3).join('; ')}.` : ''}`);
    throw new DataError(`This archive holds ${files.length} data files. Add it on the Data Converter page to open each one.`);
  }
  const format = found;
  const info = formatInfo(format);
  if (!info.read) throw new DataError(`${info.name} files cannot be read, only written.`);

  if (!info.binary) {
    const dec = decodeText(bytes, o.encoding);
    const { text } = dec;
    let dataset: Dataset;
    let sheets: string[] | undefined;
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
      case 'toml': {
        const { readToml } = await import('./readers/binfmt');
        dataset = await readToml(text, o, l);
        break;
      }
      case 'fixed': {
        const { readFixed } = await import('./readers/tables');
        dataset = readFixed(text, o, l);
        break;
      }
      case 'geojson': {
        const { readGeojson } = await import('./readers/geo');
        dataset = readGeojson(text, o, l);
        break;
      }
      case 'gpx': {
        const { readGpx } = await import('./readers/geo');
        dataset = readGpx(text, o, l);
        break;
      }
      case 'kml': {
        const { readKml } = await import('./readers/geo');
        dataset = readKml(text, o, l);
        break;
      }
      case 'sql': {
        const { readSqlDump } = await import('./readers/tables');
        const r = readSqlDump(text, o, l);
        dataset = r.dataset;
        sheets = r.sheets;
        break;
      }
      default:
        throw new DataError(`${info.name} cannot be read.`);
    }
    dataset.meta.details.unshift({ label: 'Encoding', value: dec.encoding.toUpperCase() });
    if (dec.replaced) dataset.meta.warnings.push(`${dec.replaced.toLocaleString('en')} characters could not be read in ${dec.encoding} and show as �. Try another encoding.`);
    return { dataset, format, encoding: dec.encoding, sheets };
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
    case 'msgpack': {
      const { readMsgpack } = await import('./readers/binfmt');
      return { dataset: await readMsgpack(bytes, o, l), format };
    }
    case 'cbor': {
      const { readCbor } = await import('./readers/binfmt');
      return { dataset: readCbor(bytes, o, l), format };
    }
    case 'bson': {
      const { readBson } = await import('./readers/binfmt');
      return { dataset: await readBson(bytes, o, l), format };
    }
    case 'avro': {
      const { readAvro } = await import('./avro');
      return { dataset: readAvro(bytes, l), format };
    }
    case 'protobuf': {
      const { readProtobuf, protoMessages } = await import('./readers/protobuf');
      const messages = o.protoSchema?.trim() ? await protoMessages(o.protoSchema).catch(() => undefined) : undefined;
      try {
        return { dataset: await readProtobuf(bytes, o, l), format, messages };
      } catch (e) {
        if (e instanceof DataError && messages) (e as DataError & { messages?: string[] }).messages = messages;
        throw e;
      }
    }
    case 'sqlite': {
      const { readSqlite } = await import('./sqlite');
      const r = await readSqlite(bytes, o, l);
      return { dataset: r.dataset, format, sheets: r.sheets };
    }
    case 'pdf': {
      const { readPdf } = await import('./readers/tables');
      const r = await readPdf(bytes, o, l);
      return { dataset: r.dataset, format, sheets: r.sheets };
    }
    case 'docx': {
      const { readDocx } = await import('./readers/tables');
      const r = readDocx(bytes, o, l);
      return { dataset: r.dataset, format, sheets: r.sheets };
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
    case 'fixed': {
      const { writeFixed } = await import('./writers/layout');
      return writeFixed(ds, o);
    }
    case 'geojson': {
      const { writeGeojson } = await import('./writers/layout');
      return writeGeojson(ds, o);
    }
    case 'msgpack': {
      const { writeMsgpack } = await import('./writers/binfmt');
      return writeMsgpack(ds, o);
    }
    case 'cbor': {
      const { writeCbor } = await import('./writers/binfmt');
      return writeCbor(ds, o);
    }
    case 'bson': {
      const { writeBson } = await import('./writers/binfmt');
      return writeBson(ds, o);
    }
    case 'toml': {
      const { writeToml } = await import('./writers/binfmt');
      return writeToml(ds, o);
    }
    case 'avro': {
      const { writeAvro } = await import('./avro');
      return writeAvro(ds, o);
    }
    case 'sqlite': {
      const { writeSqlite } = await import('./sqlite');
      return writeSqlite(ds, o);
    }
    default:
      throw new DataError(`${formatInfo(format).name} files can be read but not written.`);
  }
};
