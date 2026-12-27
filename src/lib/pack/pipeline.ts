/*
 * Visual pipeline: an ordered list of stages applied to bytes (text stages read and write UTF-8).
 * Each stage reports its output size, time and (for checksum stages) digest. Reversible stages
 * have an inverse, so a pipeline can be run backwards to check the round trip; one-way stages
 * (minify, normalise, checksum) are noted and the round trip is checked against their output.
 *
 * Saved pipelines are plain JSON ({"format":"freetool-pipeline","version":1,"stages":[…]}),
 * validated stage by stage on import. They never contain your data.
 */
import { encode as mpEncode, decode as mpDecode } from '@msgpack/msgpack';
import { parseValue } from '@/lib/devdata/json/parse';
import { stringify } from '@/lib/devdata/json/stringify';
import { adopt } from '@/lib/devdata/value';
import { ALGORITHMS, compress, decompress, isAlgo, type AlgoId, type CompressOptions } from './codecs';
import { ENCODINGS, decodeToBytes, encodeBytes, type ByteEncoding } from './encodings';
import { HASHES, hashHex, type HashId } from './hash';
import { PackError, packLimits, type PackLimits } from './limits';
import { MINIFIERS, minify, type MinifyKind } from './minify';
import { cborDecode, cborEncode, toWire } from './serialize';

export type Stage =
  | { op: 'minify'; kind: MinifyKind; mangle?: boolean }
  | { op: 'normalize' }
  | { op: 'serialize'; format: 'msgpack' | 'cbor' }
  | { op: 'deserialize'; format: 'msgpack' | 'cbor' }
  | { op: 'compress'; algo: AlgoId; level?: number; options?: Omit<CompressOptions, 'level' | 'dictionary'> }
  | { op: 'decompress'; algo: AlgoId }
  | { op: 'encode'; encoding: ByteEncoding }
  | { op: 'decode'; encoding: ByteEncoding }
  | { op: 'checksum'; hash: HashId };

export const STAGE_OPS: { op: Stage['op']; name: string; reversible: boolean; note: string }[] = [
  { op: 'minify', name: 'Minify', reversible: false, note: 'JSON, XML, HTML, CSS or JS. One-way: formatting is not restored.' },
  { op: 'normalize', name: 'Normalize whitespace', reversible: false, note: 'LF line endings, no trailing spaces, at most one blank line. One-way.' },
  { op: 'serialize', name: 'Serialize JSON', reversible: true, note: 'JSON text → MessagePack or CBOR bytes.' },
  { op: 'deserialize', name: 'Deserialize to JSON', reversible: true, note: 'MessagePack or CBOR bytes → minified JSON text.' },
  { op: 'compress', name: 'Compress', reversible: true, note: 'Any algorithm and level.' },
  { op: 'decompress', name: 'Decompress', reversible: true, note: 'Unpack with the given algorithm.' },
  { op: 'encode', name: 'Encode as text', reversible: true, note: 'Base64, hex, Base85 and others.' },
  { op: 'decode', name: 'Decode from text', reversible: true, note: 'Back to bytes.' },
  { op: 'checksum', name: 'Checksum', reversible: true, note: 'Records a digest; the data passes through unchanged.' },
];

export const stageName = (s: Stage): string => {
  switch (s.op) {
    case 'minify':
      return `Minify ${MINIFIERS.find((m) => m.id === s.kind)?.name ?? s.kind}`;
    case 'normalize':
      return 'Normalize whitespace';
    case 'serialize':
    case 'deserialize':
      return `${s.op === 'serialize' ? 'Serialize to' : 'Deserialize from'} ${s.format === 'msgpack' ? 'MessagePack' : 'CBOR'}`;
    case 'compress':
    case 'decompress': {
      const a = ALGORITHMS.find((x) => x.id === s.algo)?.name ?? s.algo;
      return `${s.op === 'compress' ? 'Compress' : 'Decompress'} ${a}${s.op === 'compress' && s.level !== undefined ? ` ${s.level}` : ''}`;
    }
    case 'encode':
    case 'decode':
      return `${s.op === 'encode' ? 'Encode' : 'Decode'} ${ENCODINGS.find((e) => e.id === s.encoding)?.name ?? s.encoding}`;
    case 'checksum':
      return `Checksum ${HASHES.find((h) => h.id === s.hash)?.name ?? s.hash}`;
  }
};

/** The inverse of a stage, or null when it is one-way. */
export const inverse = (s: Stage): Stage | null => {
  switch (s.op) {
    case 'serialize':
      return { op: 'deserialize', format: s.format };
    case 'deserialize':
      return { op: 'serialize', format: s.format };
    case 'compress':
      return { op: 'decompress', algo: s.algo };
    case 'decompress':
      return { op: 'compress', algo: s.algo };
    case 'encode':
      return { op: 'decode', encoding: s.encoding };
    case 'decode':
      return { op: 'encode', encoding: s.encoding };
    case 'checksum':
      return s;
    default:
      return null;
  }
};

export interface StageResult {
  stage: Stage;
  name: string;
  size: number;
  ms: number;
  digest?: string;
  error?: string;
  /** Output is text (encode/minify/deserialize) rather than binary. */
  text: boolean;
}

const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: true });
const asText = (b: Uint8Array, what: string) => {
  try {
    return dec.decode(b);
  } catch {
    throw new PackError(`${what} needs text, but the data at this point is binary. Put it before compression or after decoding.`);
  }
};

const runStage = async (s: Stage, b: Uint8Array, l: PackLimits): Promise<{ out: Uint8Array; digest?: string; text: boolean }> => {
  switch (s.op) {
    case 'minify':
      return { out: enc.encode((await minify(asText(b, 'Minify'), s.kind, { mangle: s.mangle })).output), text: true };
    case 'normalize':
      return { out: enc.encode((await minify(asText(b, 'Normalize'), 'whitespace')).output), text: true };
    case 'serialize': {
      const v = toWire(parseValue(asText(b, 'Serialize'), 'json'), new Set());
      return { out: s.format === 'msgpack' ? mpEncode(v, { useBigInt64: true }) : cborEncode(v), text: false };
    }
    case 'deserialize': {
      let v: unknown;
      try {
        v = s.format === 'msgpack' ? mpDecode(b, { useBigInt64: true }) : cborDecode(b);
      } catch (e) {
        throw new PackError(`This is not valid ${s.format === 'msgpack' ? 'MessagePack' : 'CBOR'}: ${(e as Error).message}`);
      }
      return { out: enc.encode(stringify(adopt(v), { indent: 0 })), text: true };
    }
    case 'compress':
      return { out: await compress(s.algo, b, { ...s.options, level: s.level }), text: s.algo === 'lzstring' && !!s.options?.lzFormat && s.options.lzFormat !== 'bytes' };
    case 'decompress':
      return { out: await decompress(s.algo, b, { limits: l }), text: false };
    case 'encode':
      return { out: enc.encode(encodeBytes(b, s.encoding)), text: true };
    case 'decode':
      return { out: decodeToBytes(asText(b, 'Decode'), s.encoding), text: false };
    case 'checksum':
      return { out: b, digest: await hashHex(b, s.hash), text: false };
  }
};

export interface PipelineRun {
  steps: StageResult[];
  output: Uint8Array;
  input: number;
  totalMs: number;
  /** Set when a stage failed: later stages did not run. */
  failedAt?: number;
}

export const runPipeline = async (stages: Stage[], input: Uint8Array, o: { limits?: PackLimits; signal?: AbortSignal; onStep?: (i: number) => void } = {}): Promise<PipelineRun> => {
  const l = o.limits ?? packLimits();
  const steps: StageResult[] = [];
  let cur = input;
  let total = 0;
  for (let i = 0; i < stages.length; i++) {
    if (o.signal?.aborted) throw new PackError('Stopped.');
    o.onStep?.(i);
    const s = stages[i];
    const t = performance.now();
    try {
      const r = await runStage(s, cur, l);
      const ms = performance.now() - t;
      total += ms;
      cur = r.out;
      steps.push({ stage: s, name: stageName(s), size: cur.length, ms, digest: r.digest, text: r.text });
    } catch (e) {
      steps.push({ stage: s, name: stageName(s), size: 0, ms: performance.now() - t, error: (e as Error).message, text: false });
      return { steps, output: cur, input: input.length, totalMs: total, failedAt: i };
    }
  }
  return { steps, output: cur, input: input.length, totalMs: total };
};

/**
 * Runs the pipeline backwards from its output. Returns the reverse run and whether it matches
 * the data right after the last one-way stage (or the input when every stage is reversible).
 */
export const verifyPipeline = async (stages: Stage[], forward: PipelineRun, input: Uint8Array, limits?: PackLimits) => {
  let lastOneWay = -1;
  stages.forEach((s, i) => {
    if (!inverse(s)) lastOneWay = i;
  });
  const tail = stages.slice(lastOneWay + 1);
  const back = tail
    .map(inverse)
    .reverse()
    .filter((s): s is Stage => !!s);
  // what the reversed tail should reproduce
  let target = input;
  if (lastOneWay >= 0) {
    const head = await runPipeline(stages.slice(0, lastOneWay + 1), input, { limits });
    target = head.output;
  }
  const run = await runPipeline(back, forward.output, { limits });
  const ok = run.failedAt === undefined && run.output.length === target.length && run.output.every((x, i) => x === target[i]);
  return { run, ok, oneWay: lastOneWay >= 0 ? stages.slice(0, lastOneWay + 1).map(stageName) : [] };
};

/* ---------------- import / export ---------------- */

export interface PipelineFile {
  format: 'freetool-pipeline';
  version: 1;
  name?: string;
  stages: Stage[];
}

export const exportPipeline = (stages: Stage[], name = ''): string => JSON.stringify({ format: 'freetool-pipeline', version: 1, name: name.slice(0, 120), stages } satisfies PipelineFile, null, 2);

const HASH_IDS = new Set(HASHES.map((h) => h.id));
const ENC_IDS = new Set(ENCODINGS.map((e) => e.id));
const MIN_IDS = new Set(MINIFIERS.map((m) => m.id));

/** Validates a stage from untrusted JSON; returns a clean copy. */
export const validateStage = (x: unknown, i: number): Stage => {
  const bad = (why: string) => new PackError(`Stage ${i + 1}: ${why}`);
  if (!x || typeof x !== 'object') throw bad('not an object.');
  const s = x as Record<string, unknown>;
  switch (s.op) {
    case 'minify':
      if (!MIN_IDS.has(s.kind as MinifyKind)) throw bad(`unknown minifier "${String(s.kind)}".`);
      return { op: 'minify', kind: s.kind as MinifyKind, mangle: s.mangle === true };
    case 'normalize':
      return { op: 'normalize' };
    case 'serialize':
    case 'deserialize':
      if (s.format !== 'msgpack' && s.format !== 'cbor') throw bad('format must be "msgpack" or "cbor".');
      return { op: s.op, format: s.format };
    case 'compress':
    case 'decompress': {
      if (typeof s.algo !== 'string' || !isAlgo(s.algo)) throw bad(`unknown algorithm "${String(s.algo)}".`);
      if (s.op === 'decompress') return { op: 'decompress', algo: s.algo };
      const info = ALGORITHMS.find((a) => a.id === s.algo)!;
      let level: number | undefined;
      if (s.level !== undefined) {
        if (!info.level || typeof s.level !== 'number' || !Number.isInteger(s.level) || s.level < info.level.min || s.level > info.level.max) throw bad(`level must be ${info.level ? `${info.level.min}–${info.level.max}` : 'absent'} for ${info.name}.`);
        level = s.level;
      }
      const opts = s.options && typeof s.options === 'object' ? (s.options as Record<string, unknown>) : {};
      const options: Omit<CompressOptions, 'level' | 'dictionary'> = {};
      if (typeof opts.window === 'number' && Number.isInteger(opts.window) && opts.window >= 8 && opts.window <= 31) options.window = opts.window;
      if (typeof opts.memLevel === 'number' && Number.isInteger(opts.memLevel) && opts.memLevel >= 1 && opts.memLevel <= 9) options.memLevel = opts.memLevel;
      if (['default', 'filtered', 'huffman', 'rle', 'fixed'].includes(opts.strategy as string)) options.strategy = opts.strategy as CompressOptions['strategy'];
      if (['bytes', 'base64', 'uri', 'utf16'].includes(opts.lzFormat as string)) options.lzFormat = opts.lzFormat as CompressOptions['lzFormat'];
      return { op: 'compress', algo: s.algo, level, options };
    }
    case 'encode':
    case 'decode':
      if (!ENC_IDS.has(s.encoding as ByteEncoding)) throw bad(`unknown encoding "${String(s.encoding)}".`);
      return { op: s.op, encoding: s.encoding as ByteEncoding };
    case 'checksum':
      if (!HASH_IDS.has(s.hash as HashId)) throw bad(`unknown checksum "${String(s.hash)}".`);
      return { op: 'checksum', hash: s.hash as HashId };
  }
  throw bad(`unknown operation "${String(s.op).slice(0, 40)}".`);
};

export const importPipeline = (text: string): { name: string; stages: Stage[] } => {
  if (text.length > 200_000) throw new PackError('This pipeline file is too large.');
  let j: unknown;
  try {
    j = JSON.parse(text);
  } catch {
    throw new PackError('This is not a pipeline file (not valid JSON).');
  }
  const f = j as Partial<PipelineFile>;
  if (!f || f.format !== 'freetool-pipeline') throw new PackError('This is not a FreeTool pipeline file (missing "format": "freetool-pipeline").');
  if (f.version !== 1) throw new PackError(`Pipeline version ${String(f.version)} is not supported.`);
  if (!Array.isArray(f.stages) || f.stages.length > 50) throw new PackError('A pipeline needs a list of at most 50 stages.');
  return { name: typeof f.name === 'string' ? f.name.slice(0, 120) : '', stages: f.stages.map(validateStage) };
};

export const PIPELINE_PRESETS: { name: string; stages: Stage[] }[] = [
  { name: 'JSON → minify → Brotli → Base64', stages: [{ op: 'minify', kind: 'json' }, { op: 'compress', algo: 'brotli', level: 11 }, { op: 'encode', encoding: 'base64' }] },
  { name: 'JSON → MessagePack → Zstandard', stages: [{ op: 'serialize', format: 'msgpack' }, { op: 'compress', algo: 'zstd', level: 3 }] },
  { name: 'Text → gzip → Base64URL (URL-safe)', stages: [{ op: 'compress', algo: 'gzip', level: 9 }, { op: 'encode', encoding: 'base64url' }] },
  { name: 'Checksum → gzip → checksum', stages: [{ op: 'checksum', hash: 'sha256' }, { op: 'compress', algo: 'gzip', level: 6 }, { op: 'checksum', hash: 'sha256' }] },
];
