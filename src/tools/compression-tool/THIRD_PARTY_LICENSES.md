# Third-party licences — Compression Studio

The Compression Studio (`/compression-tool/`) runs entirely in the browser. It bundles the libraries
below. Each licence was checked against the installed package (its `LICENSE` file and `package.json`)
on 2026-12-25. No GPL or AGPL code is included.

## Added for the studio

| Package | Version | Licence | Used for | Notes |
|---|---|---|---|---|
| brotli-wasm | 3.0.1 | Apache-2.0 | Brotli compress/decompress | WASM build of the Rust `brotli` crate (BSD-3-Clause / MIT). |
| @bokuweb/zstd-wasm | 0.0.28 | MIT | Zstandard compress/decompress, dictionaries | The package ships no LICENSE file; `package.json` declares MIT. The WASM is compiled from facebook/zstd, which is dual-licensed BSD-3-Clause **or** GPL-2.0; it is used under BSD-3-Clause. |
| lz4js | 0.2.0 | ISC | LZ4 frame format | |
| snappyjs | 0.7.0 | MIT | Snappy (raw block) | |
| lzma (LZMA-JS) | 2.3.2 | MIT | LZMA (`.lzma` alone format) | Vendored as `src/lib/pack/vendor/lzma.ts`, licence header kept in the file. © 2015–2016 Nathan Rugg. |
| lz-string | 1.5.0 | MIT | LZ-String (base64, URI, UTF-16 forms) | |
| terser | 5.51.4 | BSD-2-Clause | JavaScript minification (Optimize workspace) | Transitive: acorn (MIT), commander (MIT), source-map-support (MIT), buffer-from (MIT), source-map (BSD-3-Clause), @jridgewell/* (MIT). |
| csso | 5.0.5 | MIT | CSS minification (Optimize workspace) | Transitive: css-tree (MIT), mdn-data (CC0-1.0), source-map-js (BSD-3-Clause). |

## Already in the project and reused

| Package | Licence | Used for |
|---|---|---|
| pako | MIT AND Zlib | Deflate / zlib / gzip with full options, streaming |
| fflate | MIT | ZIP read/write |
| fzstd | MIT | Streaming Zstandard decode |
| @msgpack/msgpack | ISC | MessagePack |
| bson | Apache-2.0 | BSON |
| protobufjs | BSD-3-Clause | Protobuf schema parsing (via the Data Converter reader) |
| apache-arrow | Apache-2.0 | Arrow IPC |

## Written for FreeTool (no third-party code)

Bzip2 encoder/decoder (`bzip2.ts`), CBOR and Avro binary codecs (`serialize.ts`), TAR reader/writer
(`tar.ts`), dictionary trainer (`dictionary.ts`), format detection, checksums (CRC-32, Adler-32), and the
encodings (hex, Base32, Base58, Base64, Ascii85, Z85, percent, C escapes).

## Rejected during evaluation

- **compressjs** — GPL-2.0 licensed; not used.
- **@foxglove/wasm-bz2**, **bzip2-wasm** — not used; bzip2 was implemented in-house instead.

## Licence texts

The full MIT, ISC, BSD-2-Clause, BSD-3-Clause and Apache-2.0 texts ship with each package under
`node_modules/<package>/LICENSE`. When the site is bundled, these notices must stay reachable, for
example through this file or a site-wide licences page.
