'use client';
/* Compress and Decompress: the everyday workspaces, kept as simple as the original tool. */
import { useEffect, useMemo, useState } from 'react';
import { ArrowUpDown, BarChart3, FileSearch, Upload } from 'lucide-react';
import { PanelSection, toolbarSecondary } from '@/components/tools/Editor';
import { Choice, Note, Range, Toggle, smallButton } from '@/components/tools/PanelControls';
import { ChoiceTile, CopyAction, DownloadAction, Page, PageSection } from '@/components/tools/TextKit';
import { cn } from '@/lib/utils';
import { ALGORITHMS, algoInfo, canStream, streamTransform, type AlgoId, type LzFormat, type Strategy } from '@/lib/pack/codecs';
import { ENCODINGS, decodeToBytes, encodeBytes, guessEncoding, type ByteEncoding } from '@/lib/pack/encodings';
import type { Detection } from '@/lib/pack/detect';
import { packLimits, mb } from '@/lib/pack/limits';
import { useToolStore } from '@/store/toolStore';
import { Shell, useStudio } from './shell';
import { FileCard, HexView, InputArea, InputButtons, Pill, StopButton, cleanName, fmtBytes, fmtMs, saveBytes, savedPct, sourceBytes, sourceEmpty, sourceName, sourceSize, sourceText, useJob, useKept, type Source } from './kit';

const PREVIEW = 150_000;
const STREAM_AT = 96 * 1024 * 1024;

const strictText = (b: Uint8Array): string | null => {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(b);
  } catch {
    return null;
  }
};

/* ---------------- shared option controls ---------------- */

export interface AlgoOpts {
  algo: AlgoId;
  level: Record<AlgoId, number>;
  window: number;
  memLevel: number;
  strategy: Strategy;
  lzFormat: LzFormat;
  dict: { name: string; bytes: Uint8Array } | null;
}

export const defaultAlgoOpts = (): AlgoOpts => ({
  algo: 'zlib',
  level: Object.fromEntries(ALGORITHMS.map((a) => [a.id, a.id === 'zlib' || a.id === 'gzip' || a.id === 'deflate' ? 9 : (a.level?.def ?? 0)])) as Record<AlgoId, number>,
  window: 15,
  memLevel: 8,
  strategy: 'default',
  lzFormat: 'bytes',
  dict: null,
});

const pickFile = (accept: string, onPick: (f: File) => void) => {
  const i = document.createElement('input');
  i.type = 'file';
  i.accept = accept;
  i.onchange = () => i.files?.[0] && onPick(i.files[0]);
  i.click();
};

export const DictionaryPicker = ({ dict, onChange, algo }: { dict: AlgoOpts['dict']; onChange: (d: AlgoOpts['dict']) => void; algo: AlgoId }) =>
  algoInfo(algo).dictionary ? (
    <div className="py-2">
      <p className="mb-1.5 text-[13px] font-medium text-gray-600 dark:text-gray-300">Dictionary</p>
      {dict ? (
        <FileCard name={dict.name} size={dict.bytes.length} onRemove={() => onChange(null)} />
      ) : (
        <button type="button" className={smallButton} onClick={() => pickFile('*/*', async (f) => onChange({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }))}>
          <Upload className="w-4 h-4" /> Add a dictionary
        </button>
      )}
      <p className="mt-1.5 text-[12px] text-gray-500">Whoever unpacks the data needs exactly the same dictionary. Train one in the Dictionary workspace.</p>
    </div>
  ) : null;

const AlgoPanel = ({ o, set }: { o: AlgoOpts; set: (p: Partial<AlgoOpts>) => void }) => {
  const info = algoInfo(o.algo);
  const groups: { title: string; kind: string }[] = [
    { title: 'With a header (framed)', kind: 'framed' },
    { title: 'Raw (no header)', kind: 'raw' },
    { title: 'For text', kind: 'string' },
  ];
  return (
    <>
      {groups.map((g) => (
        <PanelSection key={g.kind} title={g.title}>
          <div className="grid grid-cols-2 gap-2">
            {ALGORITHMS.filter((a) => a.kind === g.kind).map((a) => (
              <ChoiceTile key={a.id} selected={o.algo === a.id} onClick={() => set({ algo: a.id })} title={a.name} hint={a.http ? `HTTP: ${a.http}` : undefined} />
            ))}
          </div>
        </PanelSection>
      ))}
      <PanelSection>
        <p className="text-[13px] text-gray-600 dark:text-gray-300">{info.note}</p>
        <p className="mt-1.5 text-[12px] text-gray-500">
          {info.library} · {info.licence}
          {info.buffered ? ' · needs the whole input in memory' : ''}
        </p>
        {info.level && <Range id="pk-level" label={info.level.label} value={o.level[o.algo]} min={info.level.min} max={info.level.max} onChange={(v) => set({ level: { ...o.level, [o.algo]: v } })} hint={`${info.level.min} is fastest, ${info.level.max} packs smallest. Any level unpacks the same way.`} />}
        {o.algo === 'zstd' && o.level.zstd > 19 && <Note tone="warn">Levels above 19 use much more memory to unpack (large windows).</Note>}
      </PanelSection>
      {(info.window || info.strategy || info.dictionary || o.algo === 'lzstring') && (
        <PanelSection title="Advanced">
          {info.window && <Range id="pk-window" label="Window bits" value={o.window} min={o.algo === 'zlib' ? 8 : 9} max={15} onChange={(v) => set({ window: v })} hint="Smaller windows use less memory but find fewer matches. The reader must allow at least this window." />}
          {info.strategy && <Range id="pk-mem" label="Memory level" value={o.memLevel} min={1} max={9} onChange={(v) => set({ memLevel: v })} hint="Memory used while packing. It does not affect unpacking." />}
          {info.strategy && (
            <Choice
              label="Strategy"
              value={o.strategy}
              cols={3}
              onChange={(v) => set({ strategy: v })}
              options={[
                { value: 'default', label: 'Default' },
                { value: 'filtered', label: 'Filtered', title: 'For data with small values (filters, images)' },
                { value: 'huffman', label: 'Huffman', title: 'No matches, only Huffman coding' },
                { value: 'rle', label: 'RLE', title: 'Only runs of the same byte' },
                { value: 'fixed', label: 'Fixed', title: 'Fixed Huffman codes (no tables)' },
              ]}
            />
          )}
          {o.algo === 'lzstring' && (
            <Choice
              label="LZ-String form"
              value={o.lzFormat}
              cols={2}
              onChange={(v) => set({ lzFormat: v })}
              options={[
                { value: 'bytes', label: 'Bytes' },
                { value: 'base64', label: 'Base64 text' },
                { value: 'uri', label: 'URI-safe text' },
                { value: 'utf16', label: 'UTF-16 text' },
              ]}
            />
          )}
          <DictionaryPicker dict={o.dict} onChange={(d) => set({ dict: d })} algo={o.algo} />
        </PanelSection>
      )}
    </>
  );
};

const optsFor = (o: AlgoOpts) => ({
  level: algoInfo(o.algo).level ? o.level[o.algo] : undefined,
  window: algoInfo(o.algo).window ? o.window : undefined,
  memLevel: algoInfo(o.algo).strategy ? o.memLevel : undefined,
  strategy: algoInfo(o.algo).strategy ? o.strategy : undefined,
  lzFormat: o.algo === 'lzstring' ? o.lzFormat : undefined,
  dictionary: algoInfo(o.algo).dictionary ? o.dict?.bytes : undefined,
});

/* ---------------- Compress ---------------- */

type Packed = { bytes: Uint8Array; inBytes: number; algo: AlgoId; level?: number; key: unknown; src: Source; ms: number; initMs: number; streamed?: boolean };

export const CompressWs = () => {
  const s = useStudio();
  const setOutputGlobal = useToolStore((x) => x.setOutput);
  const [o, setO] = useKept<AlgoOpts>('pk-opts', defaultAlgoOpts);
  const [encoding, setEncoding] = useKept<ByteEncoding | 'none'>('pk-enc', 'base64');
  const [stream, setStream] = useKept('pk-stream', false);
  const [result, setResult] = useState<Packed | null>(null);
  const [text, setText] = useState<string | null>(null);
  const job = useJob();
  const set = (p: Partial<AlgoOpts>) => setO((x) => ({ ...x, ...p }));
  const size = sourceSize(s.src);
  const streamable = canStream(o.algo) && s.src.kind === 'file';
  const useStream = streamable && (stream || size > STREAM_AT);

  useEffect(() => {
    if (sourceEmpty(s.src)) {
      setResult(null);
      job.setError('');
      return;
    }
    let live = true;
    const t = window.setTimeout(
      async () => {
        if (useStream && s.src.kind === 'file') {
          const ac = new AbortController();
          const t0 = performance.now();
          try {
            const blob = await streamTransform(o.algo, new Blob([s.src.bytes as BlobPart]).stream(), 'compress', { signal: ac.signal });
            const bytes = new Uint8Array(await blob.arrayBuffer());
            if (live) setResult({ bytes, inBytes: size, algo: o.algo, key: o, src: s.src, ms: performance.now() - t0, initMs: 0, streamed: true });
          } catch (e) {
            if (live) job.setError((e as Error).message);
          }
          return;
        }
        const r = await job.run('compress', [o.algo, sourceBytes(s.src), optsFor(o)]);
        if (live && r) setResult({ bytes: r.out, inBytes: size, algo: o.algo, level: optsFor(o).level, key: o, src: s.src, ms: r.ms, initMs: r.initMs });
      },
      size > 500_000 ? 400 : 150,
    );
    return () => {
      live = false;
      window.clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- job is stable enough; re-run on inputs only
  }, [s.src, o, useStream]);

  // the encoded text form of the result
  useEffect(() => {
    if (!result || encoding === 'none' || result.bytes.length > 30 * 1024 * 1024 || (encoding === 'base58' && result.bytes.length > 65536)) return setText(null);
    try {
      setText(encodeBytes(result.bytes, encoding));
    } catch {
      setText(null);
    }
  }, [result, encoding]);

  useEffect(() => setOutputGlobal(text), [text, setOutputGlobal]);

  // the result describes what it was made with; while a newer one is being made it is marked as old
  const rInfo = algoInfo(result?.algo ?? o.algo);
  const current = !!result && result.key === o && result.src === s.src && !job.busy;
  const name = `${sourceName(s.src).replace(/\.[a-z0-9]{1,5}$/i, '')}.${rInfo.ext}`;
  const saved = result ? savedPct(result.bytes.length, result.inBytes) : 0;

  const panel = (
    <>
      <AlgoPanel o={o} set={set} />
      <PanelSection title="Write it as" hint="Packed data is binary. A text encoding makes it pasteable; Download always gives the real bytes.">
        <select aria-label="Text encoding" value={encoding} onChange={(e) => setEncoding(e.target.value as ByteEncoding | 'none')} className="w-full h-10 rounded-lg border-[1.5px] border-gray-200 dark:border-white/15 bg-white dark:bg-white/5 px-3 text-sm">
          <option value="none">Binary only (download)</option>
          {ENCODINGS.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </select>
        {encoding !== 'none' && <p className="mt-1.5 text-[12px] text-gray-500">{ENCODINGS.find((e) => e.id === encoding)?.note}</p>}
      </PanelSection>
      {streamable && (
        <PanelSection title="Large files">
          <Toggle label="Stream with the browser" checked={useStream} onChange={setStream} hint={size > STREAM_AT ? 'On for files over 96 MB. Uses the browser\u2019s built-in compressor at its default level, chunk by chunk.' : 'Uses the browser\u2019s built-in compressor at its default level (your level is ignored).'} />
        </PanelSection>
      )}
      <PanelSection>
        <Note>Compression and Base64 do not hide anything: anyone can unpack and read the data. Use encryption for confidentiality.</Note>
      </PanelSection>
    </>
  );

  const canvas = (
    <Page onFile={async (f) => s.setSrc({ kind: 'file', name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })}>
      <PageSection className="basis-[42%] grow-0">
        <InputArea src={s.src} setSrc={s.setSrc} label={s.src.kind === 'file' ? 'File to compress' : 'Text to compress'} />
      </PageSection>
      <PageSection
        label={result ? `Compressed · ${rInfo.name}${result.level !== undefined ? ` ${result.level}` : ''}${text !== null && encoding !== 'none' ? ` · ${ENCODINGS.find((e) => e.id === encoding)?.name}` : ''}${current ? '' : ' · updating…'}` : 'Compressed'}
        accent
        tint
        divider
        action={
          result ? (
            <span className="text-xs tabular-nums text-gray-500">
              {fmtBytes(result.inBytes)} → {fmtBytes(result.bytes.length)}
              <span className={cn('ml-1.5', saved >= 0 ? 'text-ft-purple' : 'text-amber-600')}>{saved >= 0 ? `−${saved.toFixed(1)}%` : `+${(-saved).toFixed(1)}%`}</span>
            </span>
          ) : null
        }
      >
        {job.error ? (
          <p className="text-[15px] text-[#be123c] dark:text-ft-pink">{job.error}</p>
        ) : !result ? (
          <p className="text-[15px] text-gray-300 dark:text-gray-600">{job.busy ? 'Compressing…' : 'The compressed result shows here.'}</p>
        ) : text === null ? (
          <FileCard name={name} size={result.bytes.length} detail={encoding === 'base58' && result.bytes.length > 65536 ? 'Base58 is limited to 64 KB; download the file instead' : 'binary'} />
        ) : (
          <div className="flex-1 min-h-0 overflow-auto break-all font-mono text-[12.5px] sm:text-[13px] leading-relaxed text-ft-ink dark:text-white select-text">{text.length > PREVIEW ? `${text.slice(0, PREVIEW)}…` : text}</div>
        )}
        {result && saved < 0 && <p className="mt-2 text-[13px] text-amber-700 dark:text-amber-300">The output is bigger than the input. That is normal for short, random or already-compressed data.</p>}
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
          <InputButtons src={s.src} setSrc={s.setSrc} onNote={s.note} />
          <button
            type="button"
            className={toolbarSecondary}
            disabled={!current}
            title="Open the result in Decompress to check it unpacks"
            onClick={() => {
              if (!result) return;
              s.setSrc(text !== null && encoding !== 'none' ? { kind: 'text', text } : { kind: 'file', name, bytes: result.bytes });
              s.go('decompress');
            }}
          >
            <ArrowUpDown className="w-4 h-4" />
            <span className="hidden sm:inline">Use result</span>
          </button>
          <button type="button" className={toolbarSecondary} onClick={() => s.go('benchmark')} disabled={sourceEmpty(s.src)} title="Compare every algorithm on this input">
            <BarChart3 className="w-4 h-4" />
            <span className="hidden sm:inline">Compare</span>
          </button>
          <StopButton busy={job.busy} onStop={job.stop} />
        </>
      }
      actions={
        <>
          <DownloadAction
            onClick={() => {
              if (!result) return;
              saveBytes(result.bytes, name, rInfo.mime);
              s.store.record({ op: 'compress', detail: `${rInfo.name}${result.level !== undefined ? ` ${result.level}` : ''}`, inputBytes: result.inBytes, outputBytes: result.bytes.length, ms: result.ms });
              s.note(`Saved ${name} · ${fmtBytes(result.bytes.length)} (${rInfo.mime})`);
            }}
            disabled={!current}
            primary={text === null}
            label={`Download .${rInfo.ext}`}
          />
          {text !== null && <CopyAction text={text} />}
        </>
      }
      footer={result ? `${saved >= 0 ? `${saved.toFixed(1)}% smaller` : `${(-saved).toFixed(1)}% bigger`} · ${fmtMs(result.ms)}${result.initMs ? ` (+${fmtMs(result.initMs)} to load the engine)` : ''}${result.streamed ? ' · streamed' : ''}` : 'Compressed on your device. Nothing is uploaded.'}
    />
  );
};

/* ---------------- Decompress ---------------- */

type Unpacked = { bytes: Uint8Array; inBytes: number; algo: AlgoId; ms: number; via?: ByteEncoding };

const confTone = (c: Detection['confidence']) => (c === 'high' ? 'green' : c === 'medium' ? 'amber' : 'gray');

export const DecompressWs = () => {
  const s = useStudio();
  const [choice, setChoice] = useKept<AlgoId | 'auto'>('un-algo', 'auto');
  const [textAs, setTextAs] = useKept<ByteEncoding | 'auto' | 'raw'>('un-text', 'auto');
  const [lzFormat, setLzFormat] = useKept<LzFormat>('un-lz', 'base64');
  const [dict, setDict] = useKept<AlgoOpts['dict']>('un-dict', null);
  const [wbits, setWbits] = useKept('un-window', 15);
  const [det, setDet] = useState<{ for: unknown; list: Detection[] }>({ for: null, list: [] });
  const [result, setResult] = useState<Unpacked | null>(null);
  const [prep, setPrep] = useState<{ bytes: Uint8Array; via?: ByteEncoding; err?: string } | null>(null);
  const job = useJob();
  const detectJob = useJob();
  const limits = useMemo(() => packLimits(), []);

  // text input: decode its text encoding first
  useEffect(() => {
    if (sourceEmpty(s.src)) return setPrep(null);
    if (s.src.kind === 'file' && textAs === 'auto') {
      const t = sourceText(s.src);
      const g = t && t.length < 50_000_000 ? guessEncoding(t.trim()) : [];
      if (!g.length) return setPrep({ bytes: s.src.bytes });
    }
    if (choice === 'lzstring' && lzFormat !== 'bytes') return setPrep({ bytes: sourceBytes(s.src) });
    const t = sourceText(s.src);
    if (t === null || textAs === 'raw') return setPrep({ bytes: sourceBytes(s.src) });
    const tries: ByteEncoding[] = textAs === 'auto' ? guessEncoding(t.trim()) : [textAs];
    for (const e of tries) {
      try {
        return setPrep({ bytes: decodeToBytes(t.trim(), e), via: e });
      } catch (err) {
        if (textAs !== 'auto') return setPrep({ bytes: new Uint8Array(), err: (err as Error).message });
      }
    }
    setPrep({ bytes: sourceBytes(s.src), err: textAs === 'auto' && s.src.kind === 'text' ? 'This text is not Base64, hex or another encoding we recognise. Paste the encoded text, upload the compressed file, or pick the encoding.' : undefined });
  }, [s.src, textAs, choice, lzFormat]);

  // detection (its own job, so unpacking never cancels it); results belong to one input
  useEffect(() => {
    if (!prep || prep.err || !prep.bytes.length) return;
    let live = true;
    detectJob.run('detect', [prep.bytes.length > 64 * 1024 * 1024 ? prep.bytes.subarray(0, 1 << 20) : prep.bytes, s.src.kind === 'file' ? s.src.name : ''], { quiet: true }).then((d) => live && d && setDet({ for: prep, list: d }));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prep]);
  const detections = det.for === prep ? det.list : [];

  const auto = detections.find((d) => d.algo && !d.unsupported && d.confidence !== 'low') ?? null;
  const container = detections.find((d) => d.container && d.confidence === 'high');
  const algo: AlgoId | null = choice === 'auto' ? (auto?.algo ?? null) : choice;

  useEffect(() => {
    setResult(null);
    if (!prep || prep.err || !algo) return;
    let live = true;
    (async () => {
      if (s.src.kind === 'file' && canStream(algo) && prep.bytes.length > STREAM_AT && !prep.via) {
        const t0 = performance.now();
        try {
          const blob = await streamTransform(algo, new Blob([prep.bytes as BlobPart]).stream(), 'decompress', { limits });
          const bytes = new Uint8Array(await blob.arrayBuffer());
          if (live) setResult({ bytes, inBytes: prep.bytes.length, algo, ms: performance.now() - t0 });
        } catch (e) {
          if (live) job.setError((e as Error).message);
        }
        return;
      }
      const r = await job.run('decompress', [algo, prep.bytes, { dictionary: dict?.bytes, lzFormat: algo === 'lzstring' ? lzFormat : undefined, window: algo === 'deflate' ? wbits : undefined }]);
      if (live && r) setResult({ bytes: r.out, inBytes: prep.bytes.length, algo, ms: r.ms, via: prep.via });
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prep, algo, dict, lzFormat, wbits]);

  const outText = useMemo(() => (result && result.bytes.length < 50_000_000 ? strictText(result.bytes) : null), [result]);
  const outName = (() => {
    const base = cleanName(sourceName(s.src, 'unpacked').replace(/\.(gz|gzip|tgz|zz|z|deflate|zlib|br|zst|zstd|lz4|snappy|sz|lzma|bz2|txt|b64)$/i, ''), 'unpacked');
    return /\.[a-z0-9]{1,5}$/i.test(base) ? base : `${base}.${outText !== null ? 'txt' : 'bin'}`;
  })();
  const isJson = useMemo(() => {
    if (!outText) return false;
    const t = outText.trimStart();
    if (!/^[[{]/.test(t)) return false;
    try {
      JSON.parse(outText);
      return true;
    } catch {
      return false;
    }
  }, [outText]);

  const panel = (
    <>
      <PanelSection title="Detected" hint="Magic bytes and headers first, the file extension second, then trial decodes. Raw formats (raw Deflate, Brotli, Snappy) have no header, so they can only ever be guesses.">
        {!detections.length ? (
          <p className="text-[13px] text-gray-500">{sourceEmpty(s.src) ? 'Add compressed data to detect its format.' : 'No known format recognised. Pick the algorithm below.'}</p>
        ) : (
          <ul className="space-y-2">
            {detections.slice(0, 6).map((d, i) => (
              <li key={i} className="rounded-xl border border-gray-200 dark:border-white/10 px-3 py-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[14px] font-medium text-ft-ink dark:text-white">{d.label}</span>
                  <Pill tone={confTone(d.confidence)}>{d.confidence}</Pill>
                </div>
                <p className="mt-1 text-[12px] text-gray-500">{d.evidence.join(' · ')}</p>
                {d.unsupported && <p className="mt-1 text-[12px] text-amber-700 dark:text-amber-300">{d.unsupported}</p>}
              </li>
            ))}
          </ul>
        )}
        {container && (
          <button type="button" className={cn(smallButton, 'mt-3')} onClick={() => s.go('archives')}>
            Open in Archives
          </button>
        )}
      </PanelSection>
      <PanelSection title="Unpack with">
        <div className="grid grid-cols-2 gap-2">
          <ChoiceTile selected={choice === 'auto'} onClick={() => setChoice('auto')} title="Detect" hint={auto ? auto.label : 'Recommended'} />
          {ALGORITHMS.map((a) => (
            <ChoiceTile key={a.id} selected={choice === a.id} onClick={() => setChoice(a.id)} title={a.name} />
          ))}
        </div>
      </PanelSection>
      <PanelSection title="Input text is">
        <select aria-label="Input text encoding" value={textAs} onChange={(e) => setTextAs(e.target.value as ByteEncoding | 'auto' | 'raw')} className="w-full h-10 rounded-lg border-[1.5px] border-gray-200 dark:border-white/15 bg-white dark:bg-white/5 px-3 text-sm">
          <option value="auto">Detect (Base64, hex…)</option>
          <option value="raw">Raw bytes (no text encoding)</option>
          {ENCODINGS.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </select>
        {prep?.via && <p className="mt-1.5 text-[12px] text-gray-500">Read as {ENCODINGS.find((e) => e.id === prep.via)?.name}: {fmtBytes(prep.bytes.length)}.</p>}
      </PanelSection>
      {(algo === 'lzstring' || (algo && algoInfo(algo).dictionary) || algo === 'deflate') && (
        <PanelSection title="Options">
          {algo === 'lzstring' && (
            <Choice
              label="LZ-String form"
              value={lzFormat}
              cols={2}
              onChange={setLzFormat}
              options={[
                { value: 'base64', label: 'Base64 text' },
                { value: 'uri', label: 'URI-safe text' },
                { value: 'utf16', label: 'UTF-16 text' },
                { value: 'bytes', label: 'Bytes' },
              ]}
            />
          )}
          {algo === 'deflate' && <Range id="un-window" label="Window bits" value={wbits} min={9} max={15} onChange={setWbits} hint="Must be at least the window the data was packed with (15 is safe)." />}
          {algo && <DictionaryPicker dict={dict} onChange={setDict} algo={algo} />}
          {algo === 'zstd' && dict && <Note tone="warn">A wrong raw-content Zstandard dictionary cannot be detected: the output may be wrong without an error. Compare checksums with the original.</Note>}
        </PanelSection>
      )}
      <PanelSection title="Safety limits">
        <p className="text-[12px] text-gray-500">
          Output is capped at {mb(limits.maxOutput)} on this device and at {limits.maxRatio}× the input above 1 MB, to stop decompression bombs. Archives: at most {limits.maxEntries.toLocaleString('en-US')} entries.
        </p>
      </PanelSection>
    </>
  );

  const canvas = (
    <Page onFile={async (f) => s.setSrc({ kind: 'file', name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })}>
      <PageSection className="basis-[38%] grow-0">
        <InputArea src={s.src} setSrc={s.setSrc} label={s.src.kind === 'file' ? 'Compressed file' : 'Compressed text'} placeholder="Paste Base64 or hex compressed text, or drop a .gz, .br, .zst, .lz4, .bz2, .lzma or other file here." />
      </PageSection>
      <PageSection label={result ? `Unpacked · ${algoInfo(result.algo).name}` : 'Unpacked'} accent tint divider action={result ? <span className="text-xs tabular-nums text-gray-500">{fmtBytes(result.inBytes)} → {fmtBytes(result.bytes.length)}</span> : null}>
        {prep?.err ? (
          <p className="text-[15px] text-[#be123c] dark:text-ft-pink">{prep.err}</p>
        ) : job.error ? (
          <p className="text-[15px] text-[#be123c] dark:text-ft-pink">{job.error}</p>
        ) : !result ? (
          <p className="text-[15px] text-gray-300 dark:text-gray-600">{job.busy ? 'Working…' : sourceEmpty(s.src) ? 'The original data shows here.' : !algo ? 'Pick the algorithm in the panel: the format could not be recognised.' : ''}</p>
        ) : outText !== null ? (
          <div className="flex-1 min-h-0 overflow-auto whitespace-pre-wrap break-words font-mono text-[12.5px] sm:text-[13px] leading-relaxed text-ft-ink dark:text-white select-text">{outText.length > PREVIEW ? `${outText.slice(0, PREVIEW)}…` : outText}</div>
        ) : (
          <div className="flex-1 min-h-0 flex flex-col gap-3">
            <FileCard name={outName} size={result.bytes.length} detail="binary" />
            <HexView bytes={result.bytes.subarray(0, 1 << 20)} height={220} />
          </div>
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
          <InputButtons src={s.src} setSrc={s.setSrc} onNote={s.note} />
          <button
            type="button"
            className={toolbarSecondary}
            disabled={!result}
            onClick={() => {
              if (!result) return;
              s.setSrc(outText !== null ? { kind: 'text', text: outText } : { kind: 'file', name: outName, bytes: result.bytes });
              s.go('compress');
            }}
            title="Use the unpacked data as input in Compress"
          >
            <ArrowUpDown className="w-4 h-4" />
            <span className="hidden sm:inline">Use result</span>
          </button>
          <button
            type="button"
            className={toolbarSecondary}
            disabled={!result}
            onClick={() => {
              if (!result) return;
              s.setSrc({ kind: 'file', name: outName, bytes: result.bytes } as Source);
              s.go('inspect');
            }}
          >
            <FileSearch className="w-4 h-4" />
            <span className="hidden sm:inline">Inspect</span>
          </button>
          {isJson && outText && (
            <button type="button" className={toolbarSecondary} onClick={() => s.sendTo('json-formatter', outText, outName.replace(/\.(txt|bin)$/, '.json'))}>
              JSON Studio
            </button>
          )}
          <StopButton busy={job.busy} onStop={job.stop} />
        </>
      }
      actions={
        <>
          <DownloadAction
            onClick={() => {
              if (!result) return;
              saveBytes(result.bytes, outName);
              s.store.record({ op: 'decompress', detail: algoInfo(result.algo).name, inputBytes: result.inBytes, outputBytes: result.bytes.length, ms: result.ms });
              s.note(`Saved ${outName} · ${fmtBytes(result.bytes.length)}`);
            }}
            disabled={!result}
            primary={outText === null}
          />
          {outText !== null && <CopyAction text={outText} />}
        </>
      }
      footer={result ? `${(result.bytes.length / Math.max(1, result.inBytes)).toFixed(2)}× bigger once unpacked · ${fmtMs(result.ms)}` : 'Unpacked on your device. Nothing is uploaded.'}
    />
  );
};

