'use client';

/*
 * Compression tool in the Canva-style editor:
 *   panels Method / Sizes on the left,
 *   a page with your text or file on top and the packed (or unpacked) result below,
 *   Pack / Unpack, Paste / Upload / Clear and "Use result" in the top bar, Download and Copy on the right.
 */
import { useEffect, useRef, useState } from 'react';
import { ArrowUpDown, BarChart3, FileArchive, SlidersHorizontal, X } from 'lucide-react';
import { SEOHelmet } from '../../components/SEOHelmet';
import { Editor, PanelSection, ToolbarSegment, toolbarSecondary } from '@/components/tools/Editor';
import { Range } from '@/components/tools/PanelControls';
import { ChoiceTile, CopyAction, DownloadAction, Page, PageSection, PageTextarea, StatTile, TextInputButtons, usePageAspect } from '@/components/tools/TextKit';
import { useToolStore } from '../../store/toolStore';
import { ToolChainer } from '../../components/ToolChainer';
import { cn } from '@/lib/utils';
import {
  ALGOS,
  ENCODINGS,
  SAMPLE,
  asText,
  compareAll,
  compressBytes,
  decodeText,
  decompressBytes,
  encode,
  encodedSize,
  formatBytes,
  type Algo,
  type Encoding,
} from './utils';

type Mode = 'pack' | 'unpack';
type InFile = { name: string; bytes: Uint8Array };
type Result = {
  bytes: Uint8Array;
  text: string | null; // encoded text (pack) or decoded text (unpack); null for binary results
  inBytes: number;
  algo: Algo;
  encoding?: Encoding;
  ms: number;
};

const PREVIEW = 150_000;
const EXT: Record<Algo, string> = { gzip: 'gz', zlib: 'zz', raw: 'deflate' };

const pct = (a: number, b: number) => (b ? Math.round((1 - a / b) * 100) : 0);

export default function CompressionTool() {
  const currentInput = useToolStore((s) => s.currentInput);
  const sourceToolId = useToolStore((s) => s.sourceToolId);
  const setInputGlobal = useToolStore((s) => s.setInput);
  const setSourceToolGlobal = useToolStore((s) => s.setSourceTool);
  const setOutputGlobal = useToolStore((s) => s.setOutput);

  const [mode, setMode] = useState<Mode>('pack');
  const [text, setText] = useState(() => currentInput || '');
  const [file, setFile] = useState<InFile | null>(null);
  const [algo, setAlgo] = useState<Algo>('zlib');
  const [unAlgo, setUnAlgo] = useState<Algo | 'auto'>('auto');
  const [level, setLevel] = useState(9);
  const [encoding, setEncoding] = useState<Encoding>('base64');
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState('');
  const [sizes, setSizes] = useState<{ algo: Algo; bytes: number }[]>([]);
  const [note, setNote] = useState('');
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const aspect = usePageAspect(1.35, 0.6);

  // hand-off from another tool, only when addressed to us
  useEffect(() => {
    if (currentInput && sourceToolId === 'compression-tool') {
      const t = window.setTimeout(() => {
        setFile(null);
        setText(currentInput);
        setInputGlobal(null);
        setSourceToolGlobal(null);
      }, 0);
      return () => window.clearTimeout(t);
    }
  }, [currentInput, sourceToolId, setInputGlobal, setSourceToolGlobal]);

  useEffect(() => {
    setOutputGlobal(result?.text ?? null);
  }, [result, setOutputGlobal]);

  useEffect(() => {
    if (!note) return;
    const t = window.setTimeout(() => setNote(''), 2600);
    return () => window.clearTimeout(t);
  }, [note]);

  // run on every change (debounced)
  useEffect(() => {
    let live = true;
    const hasInput = !!file || !!text.trim();
    const t = window.setTimeout(
      async () => {
        if (!hasInput) {
          setResult(null);
          setError('');
          setSizes([]);
          return;
        }
        const t0 = performance.now();
        try {
          if (mode === 'pack') {
            const raw = file ? file.bytes : new TextEncoder().encode(text);
            const packed = await compressBytes(raw, algo, level);
            const big = packed.length > 30 * 1024 * 1024;
            const r: Result = { bytes: packed, text: big ? null : encode(packed, encoding), inBytes: raw.length, algo, encoding, ms: performance.now() - t0 };
            const all = raw.length < 20 * 1024 * 1024 ? await compareAll(raw, level) : [];
            if (!live) return;
            setResult(r);
            setSizes(all);
            setError('');
          } else {
            const src = file ? { bytes: file.bytes, encoding: undefined } : decodeText(text);
            const { bytes, algo: used } = await decompressBytes(src.bytes, unAlgo);
            if (!live) return;
            setResult({ bytes, text: asText(bytes), inBytes: src.bytes.length, algo: used, encoding: src.encoding, ms: performance.now() - t0 });
            setSizes([]);
            setError('');
          }
        } catch (e) {
          if (!live) return;
          setResult(null);
          setError((e as Error).message);
        }
      },
      (file?.bytes.length ?? text.length) > 500_000 ? 400 : 150,
    );
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [mode, text, file, algo, unAlgo, level, encoding]);

  const openFile = async (f: File) => {
    const bytes = new Uint8Array(await f.arrayBuffer());
    // a packed file (.gz etc.) switches to Unpack; a text file in Unpack mode is read as packed text
    if (/\.(gz|gzip|zz|z|deflate|zlib)$/i.test(f.name) || (bytes[0] === 0x1f && bytes[1] === 0x8b)) {
      setMode('unpack');
      setUnAlgo('auto');
      setText('');
      setFile({ name: f.name, bytes });
      return;
    }
    const asTxt = asText(bytes);
    if (asTxt !== null && (mode === 'unpack' || bytes.length < 5_000_000)) {
      setFile(null);
      setText(asTxt);
    } else {
      setMode('pack');
      setText('');
      setFile({ name: f.name, bytes });
    }
  };

  const setInput = (v: string) => {
    setFile(null);
    setText(v);
  };

  /** Puts the result in the input and flips the mode, to check a round trip. */
  const takeResult = () => {
    if (!result) return;
    if (mode === 'pack') {
      setFile(null);
      setText(result.text ?? '');
      if (result.text === null) setFile({ name: `packed.${EXT[result.algo]}`, bytes: result.bytes });
      setUnAlgo('auto');
      setMode('unpack');
    } else {
      if (result.text !== null) setInput(result.text);
      else setFile({ name: 'unpacked.bin', bytes: result.bytes });
      setMode('pack');
    }
  };

  const baseName = (file?.name ?? (mode === 'pack' ? 'text.txt' : 'unpacked')).replace(/\.(gz|gzip|zz|z|deflate|zlib)$/i, '');

  const download = () => {
    if (!result) return;
    const name = mode === 'pack' ? `${baseName}.${EXT[result.algo]}` : /\.[a-z0-9]{1,5}$/i.test(baseName) ? baseName : `${baseName}.${result.text !== null ? 'txt' : 'bin'}`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([new Uint8Array(result.bytes)], { type: 'application/octet-stream' }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    setNote(`Saved ${name} · ${formatBytes(result.bytes.length)}`);
  };

  const saved = result && mode === 'pack' ? pct(result.bytes.length, result.inBytes) : 0;
  const asTextSize = result && mode === 'pack' && result.encoding ? encodedSize(result.bytes.length, result.encoding) : 0;

  /* ---------- panels ---------- */

  const methodPanel =
    mode === 'pack' ? (
      <>
        <PanelSection title="Pack with">
          <div className="grid grid-cols-1 gap-2">
            {ALGOS.map((a) => (
              <ChoiceTile key={a.id} selected={algo === a.id} onClick={() => setAlgo(a.id)} title={a.label} hint={a.hint} />
            ))}
          </div>
        </PanelSection>
        <PanelSection>
          <Range id="cmp-level" label="Strength" value={level} min={1} max={9} onChange={setLevel} hint="9 packs smallest; 1 is fastest. The result unpacks the same way." />
        </PanelSection>
        <PanelSection title="Write it as" hint="Packed data is binary. This turns it into text you can paste. Download gives the real file.">
          <div className="grid grid-cols-1 gap-2">
            {ENCODINGS.map((e) => (
              <ChoiceTile key={e.id} selected={encoding === e.id} onClick={() => setEncoding(e.id)} title={e.label} hint={e.hint} />
            ))}
          </div>
        </PanelSection>
      </>
    ) : (
      <PanelSection title="Packed with" hint="Detect works for gzip, zlib and raw deflate. Base64, URL-safe and hex are read automatically.">
        <div className="grid grid-cols-2 gap-2">
          <ChoiceTile selected={unAlgo === 'auto'} onClick={() => setUnAlgo('auto')} title="Detect" hint="Recommended" />
          {ALGOS.map((a) => (
            <ChoiceTile key={a.id} selected={unAlgo === a.id} onClick={() => setUnAlgo(a.id)} title={a.label} />
          ))}
        </div>
      </PanelSection>
    );

  const best = sizes.length ? Math.min(...sizes.map((s) => s.bytes)) : 0;
  const sizesPanel = !result ? (
    <p className="text-sm text-gray-500 dark:text-gray-400">Add text or a file to see the sizes.</p>
  ) : (
    <>
      <PanelSection>
        <div className="grid grid-cols-2 gap-2">
          <StatTile label={mode === 'pack' ? 'Original' : 'Packed'} value={formatBytes(result.inBytes)} />
          <StatTile label={mode === 'pack' ? 'Packed' : 'Unpacked'} value={formatBytes(result.bytes.length)} />
          {mode === 'pack' ? <StatTile label="Smaller by" value={`${saved}%`} /> : <StatTile label="Grew by" value={`${(result.bytes.length / Math.max(1, result.inBytes)).toFixed(1)}×`} />}
          {mode === 'pack' ? <StatTile label={`As ${ENCODINGS.find((e) => e.id === encoding)?.label} text`} value={formatBytes(asTextSize)} /> : <StatTile label="Method" value={ALGOS.find((a) => a.id === result.algo)?.label} />}
        </div>
        {mode === 'pack' && asTextSize > result.inBytes && (
          <p className="mt-3 text-sm text-gray-500">As text it’s bigger than the original. That’s normal for short input: packing pays off on longer text and files.</p>
        )}
      </PanelSection>
      {sizes.length > 0 && (
        <PanelSection title="Every method" hint={`At strength ${level}`}>
          <ul className="space-y-2.5">
            {sizes.map((s) => (
              <li key={s.algo}>
                <button type="button" onClick={() => setAlgo(s.algo)} className="w-full text-left">
                  <span className="flex justify-between text-sm">
                    <span className={cn('font-medium', s.algo === algo ? 'text-ft-purple' : 'text-ft-ink dark:text-white')}>{ALGOS.find((a) => a.id === s.algo)?.label}</span>
                    <span className="tabular-nums text-gray-500">
                      {formatBytes(s.bytes)} {s.bytes === best && <span className="text-ft-purple">· smallest</span>}
                    </span>
                  </span>
                  <span className="mt-1 block h-1.5 rounded-full bg-ft-mist dark:bg-white/10">
                    <span className={cn('block h-full rounded-full', s.algo === algo ? 'bg-ft-purple' : 'bg-gray-300 dark:bg-white/30')} style={{ width: `${Math.max(3, (s.bytes / Math.max(1, result.inBytes)) * 100)}%` }} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </PanelSection>
      )}
    </>
  );

  /* ---------- page ---------- */

  const fileCard = (f: { name: string; size: number }, onRemove?: () => void) => (
    <div className="flex items-center gap-3 rounded-2xl border border-gray-200 dark:border-white/10 px-4 py-3">
      <FileArchive className="w-5 h-5 shrink-0 text-ft-purple" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-medium text-ft-ink dark:text-white">{f.name}</p>
        <p className="text-xs text-gray-500">{formatBytes(f.size)}</p>
      </div>
      {onRemove && (
        <button type="button" onClick={onRemove} className="rounded-full p-2 text-gray-500 hover:bg-ft-mist hover:text-ft-ink" aria-label="Remove file">
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );

  const inputSection = file ? (
    <PageSection label={mode === 'pack' ? 'File to pack' : 'Packed file'} className="grow-0 basis-auto">
      {fileCard({ name: file.name, size: file.bytes.length }, () => setFile(null))}
    </PageSection>
  ) : (
    <PageSection label={mode === 'pack' ? 'Text to pack' : 'Packed text'} htmlFor="cmp-in" className="basis-[42%] grow-0">
      <PageTextarea
        id="cmp-in"
        ref={inputRef}
        value={text}
        onChange={setInput}
        mono
        placeholder={mode === 'pack' ? 'Paste text, JSON or code, or drop a file here.' : 'Paste Base64 or hex packed text, or drop a .gz file here.'}
      />
    </PageSection>
  );

  const resultLabel = result
    ? mode === 'pack'
      ? `Packed · ${ALGOS.find((a) => a.id === result.algo)?.label} · ${ENCODINGS.find((e) => e.id === result.encoding)?.label}`
      : `Unpacked · ${ALGOS.find((a) => a.id === result.algo)?.label}`
    : mode === 'pack'
      ? 'Packed'
      : 'Unpacked';

  const resultBody = error ? (
    <p className="text-[15px] text-[#be123c] dark:text-ft-pink">{error}</p>
  ) : !result ? (
    <p className="text-[15px] text-gray-300 dark:text-gray-600">{mode === 'pack' ? 'The packed text shows here.' : 'The original text shows here.'}</p>
  ) : result.text === null ? (
    fileCard({ name: mode === 'pack' ? `${baseName}.${EXT[result.algo]}` : `${baseName} (binary)`, size: result.bytes.length })
  ) : (
    <div className={cn('flex-1 min-h-0 overflow-auto font-mono text-[12.5px] sm:text-[13px] leading-relaxed text-ft-ink dark:text-white select-text', mode === 'pack' ? 'break-all' : 'whitespace-pre-wrap break-words')}>
      {result.text.length > PREVIEW ? `${result.text.slice(0, PREVIEW)}…` : result.text}
    </div>
  );

  const page = (
    <Page onFile={openFile}>
      {inputSection}
      <PageSection
        label={resultLabel}
        accent
        tint
        divider
        action={
          result ? (
            <span className="text-xs tabular-nums text-gray-500">
              <span className={cn(mode === 'pack' && 'hidden sm:inline')}>
                {formatBytes(result.inBytes)} → {formatBytes(result.bytes.length)}
              </span>
              {mode === 'pack' && saved > 0 && <span className="ml-1.5 text-ft-purple">−{saved}%</span>}
            </span>
          ) : null
        }
      >
        {resultBody}
      </PageSection>
    </Page>
  );

  return (
    <div className="w-full">
      <SEOHelmet
        title="Compression Tool — Gzip, Zlib and Deflate to Base64, Online"
        description="Pack text, JSON or files with gzip, zlib or raw deflate and get Base64, URL-safe or hex text. Unpack it again with automatic detection. Runs in your browser."
      />
      <Editor
        hints="info"
        tabs={[
          { id: 'method', label: 'Method', icon: SlidersHorizontal, content: methodPanel },
          { id: 'sizes', label: 'Sizes', icon: BarChart3, content: sizesPanel },
        ]}
        aspect={aspect}
        toolbar={
          <>
            <ToolbarSegment
              label="Mode"
              value={mode}
              onChange={(m) => {
                setMode(m);
                setResult(null);
              }}
              options={[
                { value: 'pack', label: 'Pack' },
                { value: 'unpack', label: 'Unpack' },
              ]}
            />
            <TextInputButtons
              value={text || file?.name || ''}
              onChange={(v) => (v ? setInput(v) : (setFile(null), setInput('')))}
              sample={mode === 'pack' ? SAMPLE : undefined}
              accept="*/*"
              onFile={openFile}
              onNote={setNote}
              focusRef={inputRef}
            />
            <button type="button" className={toolbarSecondary} onClick={takeResult} disabled={!result} title="Use the result as the input and switch mode, to check it unpacks">
              <ArrowUpDown className="w-4 h-4" />
              <span className="hidden sm:inline">Use result</span>
            </button>
          </>
        }
        actions={
          <>
            <DownloadAction onClick={download} disabled={!result} primary={!result?.text} label={mode === 'pack' ? `Download .${EXT[algo]}` : 'Download'} />
            {result?.text !== null && <CopyAction text={result?.text ?? ''} />}
          </>
        }
        canvas={page}
        footer={note || (result ? `${mode === 'pack' ? `${saved}% smaller` : `${(result.bytes.length / Math.max(1, result.inBytes)).toFixed(1)}× bigger once unpacked`} · ${Math.max(1, Math.round(result.ms))} ms` : 'Packed on your device. Nothing is uploaded.')}
      />
      <ToolChainer currentToolId="compression-tool" />
    </div>
  );
}
