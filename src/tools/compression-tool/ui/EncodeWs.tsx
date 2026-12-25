'use client';
/* Encode / decode: binary-to-text encodings and character encodings, with exact error positions. */
import { useMemo } from 'react';
import { ArrowUpDown } from 'lucide-react';
import { PanelSection, ToolbarSegment, toolbarSecondary } from '@/components/tools/Editor';
import { Choice, Note, Toggle } from '@/components/tools/PanelControls';
import { CopyAction, DownloadAction, Page, PageSection } from '@/components/tools/TextKit';
import { ENCODINGS, EncodingError, bytesToText, decodeToBytes, encodeBytes, encodingInfo, firstInvalidUtf8, textToBytes, type ByteEncoding, type Charset } from '@/lib/pack/encodings';
import { Shell, useStudio } from './shell';
import { FileCard, HexView, InputArea, InputButtons, fmtBytes, saveBytes, sourceText, useKept } from './kit';

const CHARSETS: { value: Charset; label: string }[] = [
  { value: 'utf-8', label: 'UTF-8' },
  { value: 'utf-16le', label: 'UTF-16 LE' },
  { value: 'utf-16be', label: 'UTF-16 BE' },
  { value: 'latin1', label: 'Latin-1' },
  { value: 'ascii', label: 'ASCII' },
];

export const EncodeWs = () => {
  const s = useStudio();
  const [dir, setDir] = useKept<'encode' | 'decode'>('en-dir', 'encode');
  const [e, setE] = useKept<ByteEncoding>('en-enc', 'base64');
  const [cs, setCs] = useKept<Charset>('en-cs', 'utf-8');
  const [bom, setBom] = useKept('en-bom', false);
  const [pad, setPad] = useKept('en-pad', true);
  const [upper, setUpper] = useKept('en-upper', false);
  const [sep, setSep] = useKept('en-sep', '');
  const [wrap, setWrap] = useKept('en-wrap', 0);
  const info = encodingInfo(e);

  const out = useMemo((): { text?: string; bytes?: Uint8Array; err?: string; at?: number } => {
    try {
      if (dir === 'encode') {
        const bytes = s.src.kind === 'file' ? s.src.bytes : textToBytes(s.src.text, cs, bom);
        if (!bytes.length) return {};
        return { text: encodeBytes(bytes, e, { pad, upper, separator: sep, wrap }), bytes };
      }
      const t = sourceText(s.src);
      if (t === null) return { err: 'Decoding needs text input. This file is binary.' };
      if (!t.trim()) return {};
      const bytes = decodeToBytes(t, e);
      return { bytes };
    } catch (err) {
      return { err: (err as Error).message, at: err instanceof EncodingError ? err.at : undefined };
    }
  }, [s.src, dir, e, cs, bom, pad, upper, sep, wrap]);

  const decodedText = useMemo(() => {
    if (dir !== 'decode' || !out.bytes) return null;
    if (cs === 'utf-8' && firstInvalidUtf8(out.bytes) >= 0) return null;
    try {
      return bytesToText(out.bytes, cs);
    } catch {
      return null;
    }
  }, [dir, out.bytes, cs]);

  const panel = (
    <>
      <PanelSection title="Encoding">
        <select aria-label="Encoding" value={e} onChange={(x) => setE(x.target.value as ByteEncoding)} className="w-full h-10 rounded-lg border-[1.5px] border-gray-200 dark:border-white/15 bg-white dark:bg-white/5 px-3 text-sm">
          {ENCODINGS.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
        <p className="mt-1.5 text-[12px] text-gray-500">{info.note}</p>
      </PanelSection>
      {dir === 'encode' && (
        <PanelSection title="Format">
          {(e === 'base64' || e === 'base64url' || e === 'base32' || e === 'base32hex') && <Toggle label="Padding (=)" checked={pad} onChange={setPad} />}
          {(e === 'hex' || e === 'base32' || e === 'base32hex' || e === 'c-escape' || e === 'percent') && <Toggle label="Upper case" checked={upper} onChange={setUpper} />}
          {(e === 'hex' || e === 'binary' || e === 'decimal') && (
            <Choice
              label="Between bytes"
              value={sep}
              cols={4}
              onChange={setSep}
              options={[
                { value: '', label: 'None' },
                { value: ' ', label: 'Space' },
                { value: ':', label: ':' },
                { value: ',', label: ',' },
                { value: '-', label: '-' },
                { value: '0x', label: '0x' },
                { value: '\\x', label: '\\x' },
              ]}
            />
          )}
          <Choice
            label="Line breaks"
            value={wrap}
            cols={4}
            onChange={setWrap}
            options={[
              { value: 0, label: 'None' },
              { value: 64, label: '64' },
              { value: 76, label: '76 (MIME)' },
              { value: 120, label: '120' },
            ]}
          />
        </PanelSection>
      )}
      <PanelSection title="Character encoding" hint="How text becomes bytes (encode) or bytes become text (decode). Files are used byte for byte.">
        <Choice label="" value={cs} cols={3} onChange={setCs} options={CHARSETS} />
        {dir === 'encode' && cs !== 'ascii' && cs !== 'latin1' && <Toggle label="Byte order mark" checked={bom} onChange={setBom} hint="Adds EF BB BF (UTF-8) or FF FE / FE FF (UTF-16) at the start." />}
      </PanelSection>
      <PanelSection>
        <Note>Encoding is not encryption. Base64, hex and the others are reversible by anyone; they only make bytes safe to paste into text.</Note>
      </PanelSection>
    </>
  );

  const canvas = (
    <Page>
      <PageSection className="basis-[42%] grow-0">
        <InputArea src={s.src} setSrc={s.setSrc} label={dir === 'encode' ? 'Text or file to encode' : `${info.name} text to decode`} id="en-in" />
      </PageSection>
      <PageSection
        label={dir === 'encode' ? `Encoded · ${info.name}` : 'Decoded'}
        accent
        tint
        divider
        action={out.bytes ? <span className="text-xs tabular-nums text-gray-500">{dir === 'encode' ? `${fmtBytes(out.bytes.length)} → ${(out.text?.length ?? 0).toLocaleString('en-US')} characters` : fmtBytes(out.bytes.length)}</span> : null}
      >
        {out.err ? (
          <p className="text-[15px] text-[#be123c] dark:text-ft-pink">{out.err}</p>
        ) : dir === 'encode' ? (
          out.text ? <div className="flex-1 min-h-0 overflow-auto break-all whitespace-pre-wrap font-mono text-[12.5px] sm:text-[13px] leading-relaxed text-ft-ink dark:text-white select-text">{out.text.length > 200_000 ? `${out.text.slice(0, 200_000)}…` : out.text}</div> : <p className="text-[15px] text-gray-300 dark:text-gray-600">The encoded text shows here.</p>
        ) : decodedText !== null ? (
          <div className="flex-1 min-h-0 overflow-auto whitespace-pre-wrap break-words font-mono text-[12.5px] sm:text-[13px] leading-relaxed text-ft-ink dark:text-white select-text">{decodedText.slice(0, 200_000)}</div>
        ) : out.bytes ? (
          <div className="flex-1 min-h-0 flex flex-col gap-3">
            <FileCard name="decoded.bin" size={out.bytes.length} detail={`not valid ${CHARSETS.find((c) => c.value === cs)?.label} text`} />
            <HexView bytes={out.bytes.subarray(0, 1 << 20)} height={200} />
          </div>
        ) : (
          <p className="text-[15px] text-gray-300 dark:text-gray-600">The decoded data shows here.</p>
        )}
      </PageSection>
    </Page>
  );

  return (
    <Shell
      aspect={1.35}
      panel={panel}
      canvas={canvas}
      toolbar={
        <>
          <ToolbarSegment
            label="Direction"
            value={dir}
            onChange={setDir}
            options={[
              { value: 'encode', label: 'Encode' },
              { value: 'decode', label: 'Decode' },
            ]}
          />
          <InputButtons src={s.src} setSrc={s.setSrc} onNote={s.note} />
          <button
            type="button"
            className={toolbarSecondary}
            disabled={!out.bytes || !!out.err}
            onClick={() => {
              if (dir === 'encode' && out.text) s.setSrc({ kind: 'text', text: out.text });
              else if (out.bytes) s.setSrc(decodedText !== null ? { kind: 'text', text: decodedText } : { kind: 'file', name: 'decoded.bin', bytes: out.bytes });
              setDir(dir === 'encode' ? 'decode' : 'encode');
            }}
          >
            <ArrowUpDown className="w-4 h-4" />
            <span className="hidden sm:inline">Swap</span>
          </button>
        </>
      }
      actions={
        <>
          <DownloadAction
            onClick={() => (dir === 'encode' ? out.text && saveBytes(out.text, `encoded.${e === 'hex' ? 'hex' : 'txt'}`, 'text/plain;charset=utf-8') : out.bytes && saveBytes(out.bytes, decodedText !== null ? 'decoded.txt' : 'decoded.bin'))}
            disabled={!out.bytes || !!out.err}
          />
          {dir === 'encode' ? out.text && <CopyAction text={out.text} /> : decodedText !== null && <CopyAction text={decodedText} />}
        </>
      }
      footer={out.bytes && dir === 'encode' && out.text ? `${info.name}: ${((out.text.length / Math.max(1, out.bytes.length) - 1) * 100).toFixed(0)}% bigger than the bytes` : 'Encoded on your device. Nothing is uploaded.'}
    />
  );
};

export const LearnWs = () => {
  const s = useStudio();
  const items: [string, string][] = [
    ['Character encoding (UTF-8, UTF-16, Latin-1)', 'How text becomes bytes. "é" is 2 bytes in UTF-8 and 1 in Latin-1. Changing it changes the bytes but not the meaning, as long as both sides agree.'],
    ['Binary-to-text encoding (Base64, hex, Base32, Base85)', 'Writes arbitrary bytes using safe characters, so they survive JSON, email, URLs and copy-paste. Always makes data bigger: Base64 +33%, hex +100%. Anyone can decode it.'],
    ['Compression (gzip, Brotli, Zstandard, LZ4…)', 'Finds repetition and writes it shorter. Lossless: unpacking gives the exact bytes back. Works on text and structured data; random, encrypted and already-compressed data does not shrink.'],
    ['Encryption (AES, ChaCha20)', 'Hides content from anyone without the key. Neither compression nor Base64 does this. If you need both, compress first, then encrypt (encrypted data cannot be compressed).'],
    ['Framed vs raw vs container', 'Framed formats (gzip, zlib, Zstandard, LZ4 frame, bzip2, .lzma) have a header that identifies them and usually a checksum. Raw formats (raw Deflate, Brotli, raw Snappy) have neither, so they cannot be reliably detected. Containers (ZIP, TAR) hold many files.'],
    ['Levels', 'Higher levels search harder for matches: smaller output, slower packing. Unpacking speed barely changes. Pre-compressed static files can use the maximum level; live responses use a middle one.'],
    ['Dictionaries', 'Small messages have little repetition of their own. A dictionary of common text, shared by both sides, gives the compressor something to refer to. Both sides need the identical dictionary.'],
    ['Entropy', 'Bits of information per byte (0–8), from how evenly byte values are spread. Near 8 means compressed, encrypted or random — entropy alone cannot tell which.'],
    ['Measuring', 'Benchmarks here run in your browser, on your device, with JavaScript and WebAssembly builds. Native tools are often faster. Compare on your real data and target hardware.'],
  ];
  return (
    <Shell
      panel={
        <PanelSection>
          <p className="text-[14px] text-gray-600 dark:text-gray-300">Short explanations of the ideas behind the studio.</p>
          <button type="button" className="mt-3 text-[14px] font-medium text-ft-purple" onClick={() => s.go('compress')}>
            Back to Compress
          </button>
        </PanelSection>
      }
      canvas={
        <div className="absolute inset-0 overflow-auto bg-white dark:bg-[#141414]">
          <div className="mx-auto max-w-3xl px-6 py-8 space-y-5">
            {items.map(([t, d]) => (
              <section key={t}>
                <h3 className="text-[16px] font-semibold text-ft-ink dark:text-white">{t}</h3>
                <p className="mt-1 text-[14.5px] leading-relaxed text-gray-600 dark:text-gray-300">{d}</p>
              </section>
            ))}
          </div>
        </div>
      }
      footer="Everything in this studio runs locally in your browser."
    />
  );
};
