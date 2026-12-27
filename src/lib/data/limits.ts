/*
 * Limits that keep a malformed or hostile file from freezing the page: sizes, depth,
 * decompression ratios. They scale with the device's memory where the browser tells us.
 */

export class DataError extends Error {
  constructor(
    message: string,
    /** 1-based line or row where the problem is, when known. */
    public line?: number,
    public column?: number,
  ) {
    super(line ? `${message} (line ${line}${column ? `, column ${column}` : ''})` : message);
  }
}

export class LimitError extends DataError {}

/** Device memory in GB (Chrome tells us; others: assume 4). */
export const deviceMemory = (): number => {
  const m = typeof navigator !== 'undefined' ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory : undefined;
  return typeof m === 'number' && m > 0 ? Math.min(m, 16) : 4;
};

export interface Limits {
  /** Largest input file read into memory, in bytes. */
  fileBytes: number;
  /** Most cells (rows × columns) kept in memory. */
  cells: number;
  /** Deepest nesting for JSON, XML and YAML. */
  depth: number;
  /** Most bytes after unzipping. */
  unzippedBytes: number;
  /** Highest unzip ratio before a file counts as a decompression bomb. */
  ratio: number;
  /** Most entries in an archive. */
  entries: number;
}

export const limits = (mem = deviceMemory()): Limits => ({
  fileBytes: Math.min(1024, Math.max(128, mem * 64)) * 1024 * 1024,
  cells: Math.max(4, mem * 3) * 1_000_000,
  depth: 64,
  unzippedBytes: Math.min(2048, Math.max(256, mem * 128)) * 1024 * 1024,
  ratio: 200,
  entries: 10_000,
});

export const checkCells = (rows: number, cols: number, l: Limits) => {
  if (rows * cols > l.cells)
    throw new LimitError(`This data has ${(rows * cols).toLocaleString('en')} cells, more than this device can hold in the browser (about ${l.cells.toLocaleString('en')}). Pick fewer columns or split the file.`);
};

export const mb = (n: number) => `${Math.round(n / 1024 / 1024)} MB`;
