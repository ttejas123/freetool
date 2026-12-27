/*
 * Code snippets that reproduce what the studio does, in ten languages. Every snippet produces or
 * reads the same format as the studio: LZ4 as frames, Snappy as raw blocks, LZMA as the
 * "LZMA alone" (.lzma) format, zlib for HTTP "deflate". Combinations without a maintained,
 * permissively licensed library are left out instead of guessed (they are listed as such).
 */
import type { AlgoId } from './codecs';

export type Lang = 'node' | 'browser' | 'typescript' | 'python' | 'java' | 'go' | 'rust' | 'csharp' | 'php' | 'bash';
export type Task = 'compress' | 'decompress' | 'compress-base64' | 'base64-decompress' | 'checksum';

export const LANGS: { id: Lang; name: string; ext: string }[] = [
  { id: 'node', name: 'Node.js', ext: 'mjs' },
  { id: 'browser', name: 'Browser JavaScript', ext: 'js' },
  { id: 'typescript', name: 'TypeScript', ext: 'ts' },
  { id: 'python', name: 'Python', ext: 'py' },
  { id: 'java', name: 'Java', ext: 'java' },
  { id: 'go', name: 'Go', ext: 'go' },
  { id: 'rust', name: 'Rust', ext: 'rs' },
  { id: 'csharp', name: 'C#', ext: 'cs' },
  { id: 'php', name: 'PHP', ext: 'php' },
  { id: 'bash', name: 'Bash', ext: 'sh' },
];

export const TASKS: { id: Task; name: string }[] = [
  { id: 'compress', name: 'Compress' },
  { id: 'decompress', name: 'Decompress' },
  { id: 'compress-base64', name: 'Compress, then Base64' },
  { id: 'base64-decompress', name: 'Base64-decode, then decompress' },
  { id: 'checksum', name: 'SHA-256 checksum' },
];

interface Recipe {
  install?: string;
  imports: string;
  /** Uses `data` (bytes) and assigns `packed`. {L} is the level. */
  pack: string;
  /** Uses `packed` and assigns `out`. */
  unpack: string;
  note?: string;
}

type Book = Partial<Record<AlgoId, Recipe>>;

/* ---------------- recipes ---------------- */

const node: Book = {
  gzip: { imports: "import zlib from 'node:zlib';", pack: 'const packed = zlib.gzipSync(data, { level: {L} });', unpack: 'const out = zlib.gunzipSync(packed);' },
  zlib: { imports: "import zlib from 'node:zlib';", pack: 'const packed = zlib.deflateSync(data, { level: {L} });', unpack: 'const out = zlib.inflateSync(packed);' },
  deflate: { imports: "import zlib from 'node:zlib';", pack: 'const packed = zlib.deflateRawSync(data, { level: {L} });', unpack: 'const out = zlib.inflateRawSync(packed);' },
  brotli: { imports: "import zlib from 'node:zlib';", pack: 'const packed = zlib.brotliCompressSync(data, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: {L} } });', unpack: 'const out = zlib.brotliDecompressSync(packed);' },
  zstd: { imports: "import zlib from 'node:zlib';", pack: 'const packed = zlib.zstdCompressSync(data, { params: { [zlib.constants.ZSTD_c_compressionLevel]: {L} } });', unpack: 'const out = zlib.zstdDecompressSync(packed);', note: 'Built into Node 22.15+ and 23.8+.' },
  lz4: { install: 'npm install lz4js', imports: "import lz4 from 'lz4js';", pack: 'const packed = Buffer.from(lz4.compress(data));', unpack: 'const out = Buffer.from(lz4.decompress(packed));' },
  snappy: { install: 'npm install snappyjs', imports: "import SnappyJS from 'snappyjs';", pack: 'const packed = SnappyJS.compress(data);', unpack: 'const out = SnappyJS.uncompress(packed);' },
  lzma: { install: 'npm install lzma', imports: "import { createRequire } from 'node:module';\nconst LZMA = createRequire(import.meta.url)('lzma');", pack: '// without a callback it runs synchronously and returns signed bytes\nconst packed = Buffer.from(Int8Array.from(LZMA.compress(data, {L})).buffer);', unpack: 'const out = Buffer.from(Int8Array.from(LZMA.decompress(packed)).buffer);' },
  lzstring: { install: 'npm install lz-string', imports: "import LZString from 'lz-string';", pack: 'const packed = Buffer.from(LZString.compressToUint8Array(data.toString()));', unpack: "const out = Buffer.from(LZString.decompressFromUint8Array(packed) ?? '');" },
};

const stream = (fmt: string): Recipe => ({
  imports: '',
  pack: `// CompressionStream uses the default level (it has no level setting)\nconst packed = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('${fmt}'))).arrayBuffer());`,
  unpack: `const out = new Uint8Array(await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('${fmt}'))).arrayBuffer());`,
});

const browser: Book = {
  gzip: stream('gzip'),
  zlib: stream('deflate'),
  deflate: stream('deflate-raw'),
  brotli: { install: 'npm install brotli-wasm', imports: "import brotliPromise from 'brotli-wasm';\nconst brotli = await brotliPromise;", pack: 'const packed = brotli.compress(data, { quality: {L} });', unpack: 'const out = brotli.decompress(packed);' },
  zstd: { install: 'npm install @bokuweb/zstd-wasm', imports: "import { init, compress, decompress } from '@bokuweb/zstd-wasm';\nawait init();", pack: 'const packed = compress(data, {L});', unpack: 'const out = decompress(packed);' },
  lz4: { install: 'npm install lz4js', imports: "import lz4 from 'lz4js';", pack: 'const packed = Uint8Array.from(lz4.compress(data));', unpack: 'const out = Uint8Array.from(lz4.decompress(packed));' },
  snappy: { install: 'npm install snappyjs', imports: "import SnappyJS from 'snappyjs';", pack: 'const packed = SnappyJS.compress(data);', unpack: 'const out = SnappyJS.uncompress(packed);' },
  lzstring: { install: 'npm install lz-string', imports: "import LZString from 'lz-string';", pack: 'const packed = LZString.compressToUint8Array(new TextDecoder().decode(data));', unpack: "const out = new TextEncoder().encode(LZString.decompressFromUint8Array(packed) ?? '');" },
};

const python: Book = {
  gzip: { imports: 'import gzip', pack: 'packed = gzip.compress(data, compresslevel={L})', unpack: 'out = gzip.decompress(packed)' },
  zlib: { imports: 'import zlib', pack: 'packed = zlib.compress(data, {L})', unpack: 'out = zlib.decompress(packed)' },
  deflate: { imports: 'import zlib', pack: 'c = zlib.compressobj({L}, zlib.DEFLATED, -15)  # -15: raw Deflate, no header\npacked = c.compress(data) + c.flush()', unpack: 'out = zlib.decompress(packed, -15)' },
  brotli: { install: 'pip install brotli', imports: 'import brotli', pack: 'packed = brotli.compress(data, quality={L})', unpack: 'out = brotli.decompress(packed)' },
  zstd: { install: 'pip install zstandard', imports: 'import zstandard', pack: 'packed = zstandard.ZstdCompressor(level={L}).compress(data)', unpack: 'out = zstandard.ZstdDecompressor().decompressobj().decompress(packed)' },
  lz4: { install: 'pip install lz4', imports: 'import lz4.frame', pack: 'packed = lz4.frame.compress(data)', unpack: 'out = lz4.frame.decompress(packed)' },
  snappy: { install: 'pip install python-snappy', imports: 'import snappy', pack: 'packed = snappy.compress(data)  # raw block format', unpack: 'out = snappy.decompress(packed)' },
  lzma: { imports: 'import lzma', pack: 'packed = lzma.compress(data, format=lzma.FORMAT_ALONE, preset={L})', unpack: 'out = lzma.decompress(packed, format=lzma.FORMAT_ALONE)' },
  bzip2: { imports: 'import bz2', pack: 'packed = bz2.compress(data, {L})', unpack: 'out = bz2.decompress(packed)' },
};

const java: Book = {
  gzip: { imports: 'import java.io.*;\nimport java.util.zip.*;', pack: 'ByteArrayOutputStream bos = new ByteArrayOutputStream();\ntry (GZIPOutputStream gz = new GZIPOutputStream(bos) {{ def.setLevel({L}); }}) { gz.write(data); }\nbyte[] packed = bos.toByteArray();', unpack: 'byte[] out = new GZIPInputStream(new ByteArrayInputStream(packed)).readAllBytes();' },
  zlib: { imports: 'import java.io.*;\nimport java.util.zip.*;', pack: 'ByteArrayOutputStream bos = new ByteArrayOutputStream();\ntry (DeflaterOutputStream z = new DeflaterOutputStream(bos, new Deflater({L}))) { z.write(data); }\nbyte[] packed = bos.toByteArray();', unpack: 'byte[] out = new InflaterInputStream(new ByteArrayInputStream(packed)).readAllBytes();' },
  deflate: { imports: 'import java.io.*;\nimport java.util.zip.*;', pack: 'ByteArrayOutputStream bos = new ByteArrayOutputStream();\ntry (DeflaterOutputStream z = new DeflaterOutputStream(bos, new Deflater({L}, true))) { z.write(data); } // true: raw, no header\nbyte[] packed = bos.toByteArray();', unpack: 'byte[] out = new InflaterInputStream(new ByteArrayInputStream(packed), new Inflater(true)).readAllBytes();' },
  brotli: { install: 'Maven: com.aayushatharva.brotli4j:brotli4j (plus the native artifact for your platform)', imports: 'import com.aayushatharva.brotli4j.Brotli4jLoader;\nimport com.aayushatharva.brotli4j.encoder.Encoder;\nimport com.aayushatharva.brotli4j.decoder.Decoder;', pack: 'Brotli4jLoader.ensureAvailability();\nbyte[] packed = Encoder.compress(data, new Encoder.Parameters().setQuality({L}));', unpack: 'byte[] out = Decoder.decompress(packed).getDecompressedData();' },
  zstd: { install: 'Maven: com.github.luben:zstd-jni', imports: 'import com.github.luben.zstd.Zstd;', pack: 'byte[] packed = Zstd.compress(data, {L});', unpack: 'byte[] out = Zstd.decompress(packed, (int) Zstd.getFrameContentSize(packed));' },
  lz4: { install: 'Maven: org.lz4:lz4-java', imports: 'import java.io.*;\nimport net.jpountz.lz4.*;', pack: 'ByteArrayOutputStream bos = new ByteArrayOutputStream();\ntry (LZ4FrameOutputStream z = new LZ4FrameOutputStream(bos)) { z.write(data); }\nbyte[] packed = bos.toByteArray();', unpack: 'byte[] out = new LZ4FrameInputStream(new ByteArrayInputStream(packed)).readAllBytes();' },
  snappy: { install: 'Maven: org.xerial.snappy:snappy-java', imports: 'import org.xerial.snappy.Snappy;', pack: 'byte[] packed = Snappy.compress(data);', unpack: 'byte[] out = Snappy.uncompress(packed);' },
  bzip2: { install: 'Maven: org.apache.commons:commons-compress', imports: 'import java.io.*;\nimport org.apache.commons.compress.compressors.bzip2.*;', pack: 'ByteArrayOutputStream bos = new ByteArrayOutputStream();\ntry (BZip2CompressorOutputStream z = new BZip2CompressorOutputStream(bos, {L})) { z.write(data); }\nbyte[] packed = bos.toByteArray();', unpack: 'byte[] out = new BZip2CompressorInputStream(new ByteArrayInputStream(packed)).readAllBytes();' },
  lzma: { install: 'Maven: org.apache.commons:commons-compress and org.tukaani:xz', imports: 'import java.io.*;\nimport org.apache.commons.compress.compressors.lzma.*;', pack: 'ByteArrayOutputStream bos = new ByteArrayOutputStream();\ntry (LZMACompressorOutputStream z = new LZMACompressorOutputStream(bos)) { z.write(data); }\nbyte[] packed = bos.toByteArray();', unpack: 'byte[] out = new LZMACompressorInputStream(new ByteArrayInputStream(packed)).readAllBytes();', note: 'Uses the default preset (6).' },
};

const goWriter = (ctor: string): Pick<Recipe, 'pack'> => ({ pack: `var buf bytes.Buffer\nw, err := ${ctor}\nif err != nil { return err }\nw.Write(data)\nw.Close()\npacked := buf.Bytes()` });
const go: Book = {
  gzip: { imports: 'import (\n\t"bytes"\n\t"compress/gzip"\n\t"io"\n)', ...goWriter('gzip.NewWriterLevel(&buf, {L})'), unpack: 'r, err := gzip.NewReader(bytes.NewReader(packed))\nif err != nil { return err }\nout, err := io.ReadAll(r)' },
  zlib: { imports: 'import (\n\t"bytes"\n\t"compress/zlib"\n\t"io"\n)', ...goWriter('zlib.NewWriterLevel(&buf, {L})'), unpack: 'r, err := zlib.NewReader(bytes.NewReader(packed))\nif err != nil { return err }\nout, err := io.ReadAll(r)' },
  deflate: { imports: 'import (\n\t"bytes"\n\t"compress/flate"\n\t"io"\n)', ...goWriter('flate.NewWriter(&buf, {L})'), unpack: 'out, err := io.ReadAll(flate.NewReader(bytes.NewReader(packed)))' },
  brotli: { install: 'go get github.com/andybalholm/brotli', imports: 'import (\n\t"bytes"\n\t"io"\n\t"github.com/andybalholm/brotli"\n)', pack: 'var buf bytes.Buffer\nw := brotli.NewWriterLevel(&buf, {L})\nw.Write(data)\nw.Close()\npacked := buf.Bytes()', unpack: 'out, err := io.ReadAll(brotli.NewReader(bytes.NewReader(packed)))' },
  zstd: { install: 'go get github.com/klauspost/compress/zstd', imports: 'import "github.com/klauspost/compress/zstd"', pack: 'enc, _ := zstd.NewWriter(nil, zstd.WithEncoderLevel(zstd.EncoderLevelFromZstd({L})))\npacked := enc.EncodeAll(data, nil)', unpack: 'dec, _ := zstd.NewReader(nil)\nout, err := dec.DecodeAll(packed, nil)' },
  lz4: { install: 'go get github.com/pierrec/lz4/v4', imports: 'import (\n\t"bytes"\n\t"io"\n\t"github.com/pierrec/lz4/v4"\n)', pack: 'var buf bytes.Buffer\nw := lz4.NewWriter(&buf)\nw.Write(data)\nw.Close()\npacked := buf.Bytes()', unpack: 'out, err := io.ReadAll(lz4.NewReader(bytes.NewReader(packed)))' },
  snappy: { install: 'go get github.com/golang/snappy', imports: 'import "github.com/golang/snappy"', pack: 'packed := snappy.Encode(nil, data) // raw block format', unpack: 'out, err := snappy.Decode(nil, packed)' },
  bzip2: { install: 'go get github.com/dsnet/compress/bzip2', imports: 'import (\n\t"bytes"\n\t"io"\n\t"github.com/dsnet/compress/bzip2"\n)', ...goWriter('bzip2.NewWriter(&buf, &bzip2.WriterConfig{Level: {L}})'), unpack: 'r, err := bzip2.NewReader(bytes.NewReader(packed), nil)\nif err != nil { return err }\nout, err := io.ReadAll(r)' },
  lzma: { install: 'go get github.com/ulikunitz/xz', imports: 'import (\n\t"bytes"\n\t"io"\n\t"github.com/ulikunitz/xz/lzma"\n)', ...goWriter('lzma.NewWriter(&buf)'), unpack: 'r, err := lzma.NewReader(bytes.NewReader(packed))\nif err != nil { return err }\nout, err := io.ReadAll(r)', note: 'Uses the library\u2019s default settings.' },
};

const flate2 = (kind: 'Gz' | 'Zlib' | 'Deflate'): Recipe => ({
  install: 'cargo add flate2',
  imports: `use std::io::{Read, Write};\nuse flate2::{Compression, write::${kind}Encoder, read::${kind}Decoder};`,
  pack: `let mut e = ${kind}Encoder::new(Vec::new(), Compression::new({L}));\ne.write_all(&data)?;\nlet packed = e.finish()?;`,
  unpack: `let mut out = Vec::new();\n${kind}Decoder::new(&packed[..]).read_to_end(&mut out)?;`,
});
const rust: Book = {
  gzip: flate2('Gz'),
  zlib: flate2('Zlib'),
  deflate: flate2('Deflate'),
  brotli: { install: 'cargo add brotli', imports: 'use brotli::enc::BrotliEncoderParams;', pack: 'let mut packed = Vec::new();\nlet params = BrotliEncoderParams { quality: {L}, ..Default::default() };\nbrotli::BrotliCompress(&mut &data[..], &mut packed, &params)?;', unpack: 'let mut out = Vec::new();\nbrotli::BrotliDecompress(&mut &packed[..], &mut out)?;' },
  zstd: { install: 'cargo add zstd', imports: '', pack: 'let packed = zstd::encode_all(&data[..], {L})?;', unpack: 'let out = zstd::decode_all(&packed[..])?;' },
  lz4: { install: 'cargo add lz4_flex', imports: 'use std::io::{Read, Write};\nuse lz4_flex::frame::{FrameDecoder, FrameEncoder};', pack: 'let mut e = FrameEncoder::new(Vec::new());\ne.write_all(&data)?;\nlet packed = e.finish()?;', unpack: 'let mut out = Vec::new();\nFrameDecoder::new(&packed[..]).read_to_end(&mut out)?;' },
  snappy: { install: 'cargo add snap', imports: '', pack: 'let packed = snap::raw::Encoder::new().compress_vec(&data)?;', unpack: 'let out = snap::raw::Decoder::new().decompress_vec(&packed)?;' },
  bzip2: { install: 'cargo add bzip2', imports: 'use std::io::{Read, Write};\nuse bzip2::{Compression, read::BzDecoder, write::BzEncoder};', pack: 'let mut e = BzEncoder::new(Vec::new(), Compression::new({L}));\ne.write_all(&data)?;\nlet packed = e.finish()?;', unpack: 'let mut out = Vec::new();\nBzDecoder::new(&packed[..]).read_to_end(&mut out)?;' },
  lzma: { install: 'cargo add lzma-rs', imports: '', pack: 'let mut packed = Vec::new();\nlzma_rs::lzma_compress(&mut &data[..], &mut packed)?;', unpack: 'let mut out = Vec::new();\nlzma_rs::lzma_decompress(&mut &packed[..], &mut out)?;', note: 'lzma-rs has no level setting.' },
};

const dotnet = (cls: string, note?: string): Recipe => ({
  imports: 'using System.IO;\nusing System.IO.Compression;',
  pack: `using var ms = new MemoryStream();\nusing (var z = new ${cls}(ms, CompressionLevel.SmallestSize)) z.Write(data);\nvar packed = ms.ToArray();`,
  unpack: `using var z2 = new ${cls}(new MemoryStream(packed), CompressionMode.Decompress);\nusing var outMs = new MemoryStream();\nz2.CopyTo(outMs);\nvar output = outMs.ToArray();`,
  note: note ?? '.NET has named levels only (Fastest, Optimal, SmallestSize), not numbers.',
});
const csharp: Book = {
  gzip: dotnet('GZipStream'),
  zlib: dotnet('ZLibStream', 'ZLibStream needs .NET 6 or later. .NET has named levels only.'),
  deflate: dotnet('DeflateStream', 'DeflateStream is raw Deflate (no header). .NET has named levels only.'),
  brotli: dotnet('BrotliStream'),
  zstd: { install: 'dotnet add package ZstdSharp.Port', imports: 'using ZstdSharp;', pack: 'using var c = new Compressor({L});\nvar packed = c.Wrap(data).ToArray();', unpack: 'using var d = new Decompressor();\nvar output = d.Unwrap(packed).ToArray();' },
  lz4: { install: 'dotnet add package K4os.Compression.LZ4.Streams', imports: 'using System.IO;\nusing K4os.Compression.LZ4.Streams;', pack: 'using var ms = new MemoryStream();\nusing (var z = LZ4Stream.Encode(ms)) z.Write(data);\nvar packed = ms.ToArray();', unpack: 'using var z2 = LZ4Stream.Decode(new MemoryStream(packed));\nusing var outMs = new MemoryStream();\nz2.CopyTo(outMs);\nvar output = outMs.ToArray();' },
  snappy: { install: 'dotnet add package Snappier', imports: 'using Snappier;', pack: 'var packed = Snappy.CompressToArray(data);', unpack: 'var output = Snappy.DecompressToArray(packed);' },
  bzip2: { install: 'dotnet add package SharpZipLib', imports: 'using System.IO;\nusing ICSharpCode.SharpZipLib.BZip2;', pack: 'using var ms = new MemoryStream();\nBZip2.Compress(new MemoryStream(data), ms, false, {L});\nvar packed = ms.ToArray();', unpack: 'using var outMs = new MemoryStream();\nBZip2.Decompress(new MemoryStream(packed), outMs, false);\nvar output = outMs.ToArray();' },
};

const php: Book = {
  gzip: { imports: '', pack: '$packed = gzencode($data, {L});', unpack: '$out = gzdecode($packed);' },
  zlib: { imports: '', pack: '$packed = gzcompress($data, {L});', unpack: '$out = gzuncompress($packed);' },
  deflate: { imports: '', pack: '$packed = gzdeflate($data, {L});', unpack: '$out = gzinflate($packed);' },
  brotli: { install: 'pecl install brotli', imports: '', pack: '$packed = brotli_compress($data, {L});', unpack: '$out = brotli_uncompress($packed);' },
  zstd: { install: 'pecl install zstd', imports: '', pack: '$packed = zstd_compress($data, {L});', unpack: '$out = zstd_uncompress($packed);' },
  snappy: { install: 'pecl install snappy', imports: '', pack: '$packed = snappy_compress($data);', unpack: '$out = snappy_uncompress($packed);' },
  bzip2: { imports: '', pack: '$packed = bzcompress($data, {L});', unpack: '$out = bzdecompress($packed);', note: 'Needs PHP built with bz2 (ext-bz2).' },
};

const bash: Book = {
  gzip: { imports: '', pack: 'gzip -{L} -c input > input.gz', unpack: 'gzip -dc input.gz > output' },
  zlib: { install: 'pigz (brew install pigz / apt install pigz)', imports: '', pack: 'pigz -z -{L} -c input > input.zz', unpack: 'pigz -dz -c input.zz > output' },
  brotli: { install: 'brotli (brew install brotli / apt install brotli)', imports: '', pack: 'brotli -q {L} -c input > input.br', unpack: 'brotli -d -c input.br > output' },
  zstd: { install: 'zstd (brew install zstd / apt install zstd)', imports: '', pack: 'zstd --ultra -{L} -c input > input.zst', unpack: 'zstd -dc input.zst > output' },
  lz4: { install: 'lz4 (brew install lz4 / apt install lz4)', imports: '', pack: 'lz4 -c input > input.lz4', unpack: 'lz4 -dc input.lz4 > output' },
  lzma: { install: 'xz-utils', imports: '', pack: 'xz --format=lzma -{L} -c input > input.lzma', unpack: 'xz --format=lzma -dc input.lzma > output' },
  bzip2: { imports: '', pack: 'bzip2 -{L} -c input > input.bz2', unpack: 'bzip2 -dc input.bz2 > output' },
};

const BOOKS: Record<Lang, Book> = { node, browser, typescript: browser, python, java, go, rust, csharp, php, bash };

/* ---------------- Base64 and checksum per language ---------------- */

const B64: Record<Lang, { enc: string; dec: string; sha: string; shaImports?: string; b64Imports?: string }> = {
  node: { enc: "const text = packed.toString('base64');", dec: "const packed = Buffer.from(text, 'base64');", sha: "const digest = createHash('sha256').update(data).digest('hex');", shaImports: "import { createHash } from 'node:crypto';" },
  browser: { enc: 'const text = btoa(Array.from(packed, (b) => String.fromCharCode(b)).join(\'\'));', dec: 'const packed = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));', sha: "const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), (b) => b.toString(16).padStart(2, '0')).join('');" },
  typescript: { enc: 'const text: string = btoa(Array.from(packed, (b) => String.fromCharCode(b)).join(\'\'));', dec: 'const packed: Uint8Array = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));', sha: "const digest: string = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), (b) => b.toString(16).padStart(2, '0')).join('');" },
  python: { enc: 'text = base64.b64encode(packed).decode("ascii")', dec: 'packed = base64.b64decode(text)', sha: 'digest = hashlib.sha256(data).hexdigest()', shaImports: 'import hashlib', b64Imports: 'import base64' },
  java: { enc: 'String text = java.util.Base64.getEncoder().encodeToString(packed);', dec: 'byte[] packed = java.util.Base64.getDecoder().decode(text);', sha: 'byte[] digest = java.security.MessageDigest.getInstance("SHA-256").digest(data);\nString hex = java.util.HexFormat.of().formatHex(digest);' },
  go: { enc: 'text := base64.StdEncoding.EncodeToString(packed)', dec: 'packed, err := base64.StdEncoding.DecodeString(text)', sha: 'sum := sha256.Sum256(data)\ndigest := hex.EncodeToString(sum[:])', shaImports: 'import (\n\t"crypto/sha256"\n\t"encoding/hex"\n)', b64Imports: 'import "encoding/base64"' },
  rust: { enc: 'use base64::Engine;\nlet text = base64::engine::general_purpose::STANDARD.encode(&packed); // cargo add base64', dec: 'use base64::Engine;\nlet packed = base64::engine::general_purpose::STANDARD.decode(text)?; // cargo add base64', sha: 'use sha2::{Digest, Sha256}; // cargo add sha2 hex\nlet digest = hex::encode(Sha256::digest(&data));' },
  csharp: { enc: 'var text = Convert.ToBase64String(packed);', dec: 'var packed = Convert.FromBase64String(text);', sha: 'var digest = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(data)).ToLowerInvariant();' },
  php: { enc: '$text = base64_encode($packed);', dec: '$packed = base64_decode($text, true);', sha: "$digest = hash('sha256', $data);" },
  bash: { enc: 'base64 < input.gz > input.gz.b64', dec: 'base64 -d < input.gz.b64 > input.gz', sha: 'shasum -a 256 input   # or: sha256sum input' },
};

const comment = (lang: Lang) => (lang === 'python' || lang === 'bash' ? '#' : '//');

export interface Snippet {
  code: string;
  install?: string;
  note?: string;
}

/** Whether a language has a snippet for an algorithm. */
export const supported = (lang: Lang, algo: AlgoId) => !!BOOKS[lang][algo];

export const unsupportedReason = (lang: Lang, algo: AlgoId): string =>
  `No ${LANGS.find((l) => l.id === lang)!.name} snippet for ${algo}: there is no maintained, permissively licensed library producing the same format, so none is offered rather than guessing.`;

export const snippet = (lang: Lang, task: Task, algo: AlgoId, level?: number): Snippet | null => {
  const b = B64[lang];
  const c = comment(lang);
  if (task === 'checksum') {
    const imp = b.shaImports ? `${b.shaImports}\n\n` : '';
    return { code: `${imp}${c} data: the bytes to check\n${b.sha}` };
  }
  const r = BOOKS[lang][algo];
  if (!r) return null;
  const L = String(level ?? defaultLevel(algo));
  const fill = (s: string) => s.replace(/\{L\}/g, L);
  const parts: string[] = [];
  const imps = [r.imports, task.includes('base64') ? b.b64Imports : ''].filter(Boolean).join('\n');
  if (imps) parts.push(imps, '');
  if (task === 'compress') parts.push(`${c} data: the bytes to compress`, fill(r.pack));
  else if (task === 'decompress') parts.push(`${c} packed: the compressed bytes`, fill(r.unpack));
  else if (task === 'compress-base64') parts.push(`${c} data: the bytes to compress`, fill(r.pack), b.enc);
  else parts.push(`${c} text: the Base64 string`, b.dec, fill(r.unpack));
  return { code: parts.join('\n'), install: r.install, note: r.note };
};

const defaultLevel = (a: AlgoId) => ({ gzip: 6, zlib: 6, deflate: 6, brotli: 11, zstd: 3, lzma: 6, bzip2: 9 })[a as 'gzip'] ?? 6;
