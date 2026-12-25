/*
 * Errors and safety limits for the compression studio. Decompression output, archive entries and
 * nesting are capped so a small hostile file cannot exhaust the browser's memory ("bombs").
 */

/** A problem the person can act on (bad input, wrong format, over a limit). */
export class PackError extends Error {}

/** Output or input went past a safety limit. */
export class PackLimitError extends PackError {}

export interface PackLimits {
  /** Largest decompressed output, in bytes. */
  maxOutput: number;
  /** Largest output / input ratio accepted for one decompression (zip-bomb guard). */
  maxRatio: number;
  /** Most entries read from one archive. */
  maxEntries: number;
  /** Largest single archive entry, in bytes. */
  maxEntry: number;
  /** Deepest archive-in-archive nesting that is opened. */
  maxDepth: number;
}

/** Device memory in GB when the browser reports it, else a cautious 4. */
export const deviceMemory = (): number => {
  const m = typeof navigator !== 'undefined' ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory : undefined;
  return typeof m === 'number' && m > 0 ? m : 4;
};

export const packLimits = (mem = deviceMemory()): PackLimits => ({
  maxOutput: Math.min(1024, Math.max(256, mem * 128)) * 1024 * 1024,
  maxRatio: 2000,
  maxEntries: 20_000,
  maxEntry: Math.min(1024, Math.max(256, mem * 128)) * 1024 * 1024,
  maxDepth: 2,
});

export const mb = (n: number) => `${Math.round(n / 1024 / 1024)} MB`;

/** Throws when `size` decompressed bytes from `input` compressed bytes breaks a limit. */
export const checkOutput = (size: number, input: number, l: PackLimits) => {
  if (size > l.maxOutput) throw new PackLimitError(`The unpacked data would be larger than ${mb(l.maxOutput)}, the limit on this device.`);
  if (input > 0 && size > 1024 * 1024 && size / input > l.maxRatio) throw new PackLimitError(`This expands more than ${l.maxRatio}× (${mb(size)} from ${Math.max(1, Math.round(input / 1024))} KB), which is how decompression bombs work, so it was stopped.`);
};

/** Recommended worker count: leave a core free and stay modest on low-memory devices. */
export const concurrency = (): number => {
  const cores = typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 4;
  const mem = deviceMemory();
  return Math.max(1, Math.min(cores - 1, mem <= 2 ? 1 : mem <= 4 ? 2 : 4));
};
