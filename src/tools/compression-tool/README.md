# Compression Studio (`/compression-tool/`)

A browser-only studio for compression, encoding, serialization and benchmarking. Nothing is uploaded:
all work happens in Web Workers in the visitor's browser.

## Workspaces

Each workspace is deep-linkable by URL hash (for example `/compression-tool/#benchmark`).

| Hash | What it does |
|---|---|
| `compress` | Compress text or files with gzip, zlib, raw Deflate, Brotli, Zstandard, LZ4, Snappy, LZMA, Bzip2 or LZ-String. Offers level, window, memLevel, strategy, dictionary and output encoding. Files over 96 MB are streamed. |
| `decompress` | Detects the format from magic bytes and text encodings, then decompresses within safety limits. Supports overriding the algorithm, setting zlib `wbits` and supplying a dictionary. |
| `encode` | Hex, Base32/Base32hex, Base58, Base64/Base64url, Ascii85, Z85, percent (URL), C escapes, binary and decimal, with charsets and BOM, both encode and decode, showing where an error occurs. |
| `benchmark` | Runs many algorithms and levels over several runs, timing engine load, compression, decompression and encoding separately. Every round trip is checked with SHA-256. Shows charts and deterministic recommendations, and exports CSV, JSON, HTML or PDF. |
| `http` | Simulates `Content-Encoding` for dynamic and static responses: headers, threshold and transfer time at a chosen bandwidth. |
| `serialize` | Compares JSON, minified JSON, MessagePack, CBOR, BSON, Protobuf, Avro and Arrow, alone or followed by compression, and reports value differences. |
| `pipeline` | Builds chains of stages (minify → serialize → compress → encode…), verifies them in reverse, and saves, imports or exports them. |
| `archives` | Lists, searches and extracts ZIP, TAR, TGZ and gzip archives, and creates them. Opens nested archives; zip-slip paths are blocked. |
| `batch` | Compresses many files in parallel worker lanes, with an automatic algorithm choice, and downloads them all as a ZIP. |
| `inspect` | Shows entropy, byte histogram, signatures and header fields, with a virtualised hex view. |
| `checksums` | CRC-32, Adler-32, MD5, SHA-1/256/384/512, and round-trip verification. |
| `optimize` | Minifies JSON, XML, HTML, CSS and JS before compression, and analyses redundancy. |
| `dictionary` | Trains a zstd/zlib dictionary from samples and measures the gain. |
| `code` | Generates compress/decompress snippets for Node, browser, TypeScript, Python, Java, Go, Rust, C#, PHP and Bash. |
| `saved` | Presets, pipelines, benchmark settings, IndexedDB projects (saved only when asked) and metadata-only history. |
| `learn` | Guide: picking an algorithm, and why compression and Base64 are **not** encryption. |

## Layout

- `index.tsx` — entry: studio context, hand-offs (`takeHandoff('compression-tool')` and the toolStore input), SEO.
- `ui/` — `shell.tsx` (Editor shell with the top rail), `kit.tsx` (shared inputs, tables, charts, hex view) and one file per group of workspaces.
- `worker/` — `pack.worker.ts` plus `client.ts` (`PackPool`: one job per worker, cancelling terminates the worker, falls back to the main thread).
- `samples.ts` — built-in sample inputs.
- `utils.ts` — the legacy API, kept for the pipeline engine and devdata.
- Engine code lives in `src/lib/pack/` (`codecs`, `detect`, `encodings`, `hash`, `inspect`, `archive`, `tar`, `bench`, `serialize`, `minify`, `pipeline`, `http`, `dictionary`, `codegen`, `store`, `report`, `ops`, `limits`).

## Safety

- Limits (`src/lib/pack/limits.ts`) scale with device memory:
  - decompressed output 256 MB–1 GB, with a 2000:1 ratio cap;
  - at most 20 000 archive entries;
  - nesting depth at most 2.
- Headers are validated before decoding.
- Archive paths with `..`, absolute paths or drive letters are blocked.
- Uploaded code is never executed. Previews are rendered as text only.
- Exported HTML reports carry a strict CSP and escape every user value. CSV cells are guarded against formula injection.
- No content is sent to analytics. History stores metadata only; input and output are stored only when the visitor explicitly saves a project.

## Tests

```bash
npm run test:compression-tool        # or: node scripts/test-tools.mjs compression-tool
ONLY=bench node scripts/test-tools.mjs compression-tool
```

The suites cover codecs, formats and limits, benchmarking and serialization, and tools (minify,
pipeline, HTTP, dictionary, codegen, store, reports). They include cross-checks against the system
`gzip`/`zstd` CLIs and generated Python and Node snippets.

## Licences

See [THIRD_PARTY_LICENSES.md](./THIRD_PARTY_LICENSES.md).
