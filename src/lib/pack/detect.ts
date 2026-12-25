/*
 * Recognising compressed data. Signatures (magic bytes) come first; the file extension is only
 * supporting evidence. Raw formats with no header (raw Deflate, Brotli, raw Snappy, LZ-String)
 * cannot be recognised from their bytes: they are only suggested after a trial decode succeeds,
 * and always at low confidence, because random bytes sometimes decode by chance.
 */
import { decompress, zstdContentSize, lzmaContentSize, type AlgoId } from './codecs';
import { packLimits } from './limits';

export type Container = 'zip' | 'tar' | '7z' | 'rar' | 'xz' | 'snappy-framed' | 'lz4-legacy';
export type Confidence = 'high' | 'medium' | 'low';

export interface Detection {
  /** What it is, in words. */
  label: string;
  algo?: AlgoId;
  container?: Container;
  confidence: Confidence;
  evidence: string[];
  /** Recognised but not unpackable here. */
  unsupported?: string;
}

const EXT: Record<string, { algo?: AlgoId; container?: Container; label: string }> = {
  gz: { algo: 'gzip', label: 'gzip' },
  tgz: { algo: 'gzip', label: 'tar.gz' },
  zz: { algo: 'zlib', label: 'zlib' },
  zlib: { algo: 'zlib', label: 'zlib' },
  deflate: { algo: 'deflate', label: 'raw Deflate' },
  br: { algo: 'brotli', label: 'Brotli' },
  zst: { algo: 'zstd', label: 'Zstandard' },
  zstd: { algo: 'zstd', label: 'Zstandard' },
  tzst: { algo: 'zstd', label: 'tar.zst' },
  lz4: { algo: 'lz4', label: 'LZ4' },
  snappy: { algo: 'snappy', label: 'Snappy' },
  sz: { container: 'snappy-framed', label: 'framed Snappy' },
  lzma: { algo: 'lzma', label: 'LZMA' },
  bz2: { algo: 'bzip2', label: 'bzip2' },
  tbz2: { algo: 'bzip2', label: 'tar.bz2' },
  tbz: { algo: 'bzip2', label: 'tar.bz2' },
  lzs: { algo: 'lzstring', label: 'LZ-String' },
  xz: { container: 'xz', label: 'xz' },
  zip: { container: 'zip', label: 'ZIP' },
  tar: { container: 'tar', label: 'TAR' },
  '7z': { container: '7z', label: '7z' },
  rar: { container: 'rar', label: 'RAR' },
};

const startsWith = (b: Uint8Array, sig: number[], at = 0) => b.length >= at + sig.length && sig.every((x, i) => b[at + i] === x);

/** A tar header is 512 bytes with an octal checksum over itself. */
export const tarChecksumOk = (b: Uint8Array): boolean => {
  if (b.length < 512) return false;
  const field = new TextDecoder().decode(b.subarray(148, 156)).replace(/\0.*$/, '').trim();
  if (!/^[0-7]+$/.test(field)) return false;
  let sum = 0;
  for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : b[i];
  return sum === parseInt(field, 8);
};

/** Signature-based detection: instant, no decoding. Most likely first. */
export const detectSignature = (b: Uint8Array, name = ''): Detection[] => {
  const out: Detection[] = [];
  const add = (d: Detection) => out.push(d);
  if (startsWith(b, [0x1f, 0x8b, 0x08])) add({ label: 'gzip', algo: 'gzip', confidence: 'high', evidence: ['Starts with 1F 8B 08 (gzip magic, Deflate method)'] });
  if (startsWith(b, [0x28, 0xb5, 0x2f, 0xfd])) {
    const size = zstdContentSize(b);
    add({ label: 'Zstandard', algo: 'zstd', confidence: 'high', evidence: ['Starts with 28 B5 2F FD (Zstandard frame magic)', ...(size !== undefined ? [`Frame records ${size.toLocaleString('en-US')} bytes of content`] : [])] });
  }
  if (b.length >= 8 && b[1] === 0x2a && b[2] === 0x4d && b[3] === 0x18 && (b[0] & 0xf0) === 0x50) add({ label: 'Zstandard (skippable frame first)', algo: 'zstd', confidence: 'medium', evidence: ['Starts with a Zstandard skippable frame (5? 2A 4D 18)'] });
  if (startsWith(b, [0x04, 0x22, 0x4d, 0x18])) add({ label: 'LZ4 frame', algo: 'lz4', confidence: 'high', evidence: ['Starts with 04 22 4D 18 (LZ4 frame magic)'] });
  if (startsWith(b, [0x02, 0x21, 0x4c, 0x18])) add({ label: 'LZ4 legacy frame', container: 'lz4-legacy', confidence: 'high', evidence: ['Starts with 02 21 4C 18 (old LZ4 format)'], unsupported: 'The legacy LZ4 format is not supported; repack with a current lz4.' });
  if (startsWith(b, [0x42, 0x5a, 0x68]) && b[3] >= 0x31 && b[3] <= 0x39 && (startsWith(b, [0x31, 0x41, 0x59, 0x26, 0x53, 0x59], 4) || startsWith(b, [0x17, 0x72, 0x45, 0x38, 0x50, 0x90], 4)))
    add({ label: 'bzip2', algo: 'bzip2', confidence: 'high', evidence: [`Starts with "BZh${String.fromCharCode(b[3])}" and a block marker (bzip2, ${b[3] - 0x30}00 KB blocks)`] });
  if (startsWith(b, [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00])) add({ label: 'xz', container: 'xz', confidence: 'high', evidence: ['Starts with FD 37 7A 58 5A 00 (xz magic)'], unsupported: 'xz (LZMA2) is recognised but not supported here; .lzma files are.' });
  if (startsWith(b, [0x50, 0x4b, 0x03, 0x04]) || startsWith(b, [0x50, 0x4b, 0x05, 0x06])) add({ label: 'ZIP archive', container: 'zip', confidence: 'high', evidence: ['Starts with "PK" and a ZIP record'] });
  if (startsWith(b, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])) add({ label: '7z archive', container: '7z', confidence: 'high', evidence: ['Starts with 37 7A BC AF 27 1C (7z magic)'], unsupported: '7z archives are recognised but cannot be opened here: no reliable, permissively licensed browser decoder exists.' });
  if (startsWith(b, [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07])) add({ label: 'RAR archive', container: 'rar', confidence: 'high', evidence: ['Starts with "Rar!" (RAR magic)'], unsupported: 'RAR is a proprietary format and is not supported.' });
  if (startsWith(b, [0xff, 0x06, 0x00, 0x00, 0x73, 0x4e, 0x61, 0x50, 0x70, 0x59])) add({ label: 'framed Snappy (.sz)', container: 'snappy-framed', confidence: 'high', evidence: ['Starts with the Snappy stream identifier "sNaPpY"'], unsupported: 'The framed Snappy stream format is recognised but not supported; raw Snappy blocks are.' });
  if (b.length >= 262 && new TextDecoder().decode(b.subarray(257, 262)) === 'ustar') add({ label: 'TAR archive', container: 'tar', confidence: 'high', evidence: ['"ustar" at offset 257 (POSIX tar header)'] });
  else if (tarChecksumOk(b)) add({ label: 'TAR archive (old format)', container: 'tar', confidence: 'medium', evidence: ['The first 512 bytes form a tar header with a valid checksum'] });
  if (b.length >= 2 && (b[0] & 0x0f) === 8 && b[0] >> 4 <= 7 && ((b[0] << 8) | b[1]) % 31 === 0)
    add({ label: 'zlib', algo: 'zlib', confidence: 'medium', evidence: [`Two-byte zlib header ${b[0].toString(16).toUpperCase()} ${b[1].toString(16).toUpperCase().padStart(2, '0')} (only 2 bytes, so it can match by chance)`] });
  if (b.length >= 13 && b[0] < 225 && !out.length) {
    const dict = (b[1] | (b[2] << 8) | (b[3] << 16) | (b[4] << 24)) >>> 0;
    // encoders write 2^n or 2^n + 2^(n-1)
    let pow2ish = false;
    for (let n = 12; n <= 30 && !pow2ish; n++) pow2ish = dict === 2 ** n || dict === 2 ** n + 2 ** (n - 1);
    const size = lzmaContentSize(b);
    if (b[0] === 0x5d && pow2ish && (size === undefined || size < 2 ** 40)) add({ label: 'LZMA (.lzma)', algo: 'lzma', confidence: 'medium', evidence: ['Properties byte 5D and a plausible dictionary size (the .lzma header has no magic number)'] });
  }

  // the extension is secondary evidence
  const ext = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? '';
  const e = EXT[ext];
  if (e) {
    const match = out.find((d) => (e.algo && d.algo === e.algo) || (e.container && d.container === e.container));
    if (match) match.evidence.push(`The name ends in .${ext}`);
    else out.push({ label: e.label, algo: e.algo, container: e.container, confidence: 'low', evidence: [`Only the name (.${ext}) suggests this; the bytes do not confirm it`] });
  }
  const rank: Record<Confidence, number> = { high: 0, medium: 1, low: 2 };
  return out.sort((x, y) => rank[x.confidence] - rank[y.confidence]);
};

/**
 * Full detection: signatures, then trial decodes. A signature match that also decodes becomes
 * "verified"; formats without headers are tried last and reported at low confidence.
 */
export const detectFormat = async (b: Uint8Array, name = ''): Promise<Detection[]> => {
  const found = detectSignature(b, name);
  const l = { ...packLimits(), maxOutput: 64 * 1024 * 1024 };
  for (const d of found) {
    if (!d.algo || d.unsupported) continue;
    try {
      await decompress(d.algo, b, { limits: l });
      d.evidence.push('Unpacks without errors');
      if (d.confidence === 'medium') d.confidence = 'high';
    } catch (e) {
      d.evidence.push(`Does not unpack: ${(e as Error).message}`);
      d.confidence = 'low';
    }
  }
  if (!found.some((d) => d.confidence === 'high')) {
    // raw formats: only a successful trial decode, never more than low confidence
    for (const algo of ['deflate', 'brotli', 'snappy'] as AlgoId[]) {
      if (found.some((d) => d.algo === algo)) continue;
      try {
        const out = await decompress(algo, b, { limits: l });
        if (out.length) found.push({ label: algo === 'deflate' ? 'raw Deflate' : algo === 'brotli' ? 'Brotli' : 'raw Snappy', algo, confidence: 'low', evidence: ['No header to recognise; a trial decode succeeded, which random data can also do'] });
      } catch {
        /* not this one */
      }
    }
  }
  const rank: Record<Confidence, number> = { high: 0, medium: 1, low: 2 };
  return found.sort((x, y) => rank[x.confidence] - rank[y.confidence]);
};
