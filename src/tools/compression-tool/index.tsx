'use client';

/*
 * Compression Studio: compression, encoding, serialization and benchmarks in the browser.
 *   Top bar: the workspaces (Compress is first and opens by default, as the tool always did).
 *   Left panel: the open workspace's settings. Canvas: its input and results.
 *   Bottom bar: input buttons and workspace tools, then downloads and Copy on the right.
 * Heavy jobs run in background workers on this device; nothing is uploaded or sent to analytics.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SEOHelmet } from '../../components/SEOHelmet';
import { useToolStore } from '../../store/toolStore';
import { ToolChainer } from '../../components/ToolChainer';
import { PackStore } from '@/lib/pack/store';
import { HANDOFF_TARGETS, sendHandoff, takeHandoff } from '@/lib/handoff/client';
import { StudioContext, WORKSPACES, type Studio, type WsId } from './ui/shell';
import { EMPTY, type Source } from './ui/kit';
import { CompressWs, DecompressWs } from './ui/CompressWs';
import { EncodeWs, LearnWs } from './ui/EncodeWs';
import { BenchmarkWs, HttpWs } from './ui/BenchmarkWs';
import { PipelineWs, SerializeWs } from './ui/SerializeWs';
import { ArchiveWs, BatchWs } from './ui/ArchiveWs';
import { ChecksumsWs, InspectWs } from './ui/InspectWs';
import { CodeWs, DictionaryWs, OptimizeWs, SavedWs } from './ui/MoreWs';

const VIEWS: Record<WsId, () => React.JSX.Element> = {
  compress: CompressWs,
  decompress: DecompressWs,
  encode: EncodeWs,
  benchmark: BenchmarkWs,
  http: HttpWs,
  serialize: SerializeWs,
  pipeline: PipelineWs,
  archives: ArchiveWs,
  batch: BatchWs,
  inspect: InspectWs,
  checksums: ChecksumsWs,
  optimize: OptimizeWs,
  dictionary: DictionaryWs,
  code: CodeWs,
  saved: SavedWs,
  learn: LearnWs,
};

const fromHash = (): WsId => {
  if (typeof window === 'undefined') return 'compress';
  const h = window.location.hash.replace(/^#/, '');
  return (WORKSPACES.find((w) => w.id === h)?.id ?? 'compress') as WsId;
};

export default function CompressionTool() {
  const currentInput = useToolStore((s) => s.currentInput);
  const sourceToolId = useToolStore((s) => s.sourceToolId);
  const setInputGlobal = useToolStore((s) => s.setInput);
  const setSourceToolGlobal = useToolStore((s) => s.setSourceTool);

  const [src, setSrc] = useState<Source>(() => (currentInput && sourceToolId === 'compression-tool' ? { kind: 'text', text: currentInput } : EMPTY));
  const [ws, setWs] = useState<WsId>('compress');
  const [panelOpen, setPanelOpen] = useState(true);
  const [flash, setFlash] = useState('');
  const [full, setFull] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const store = useMemo(() => new PackStore(), []);

  // deep links: /compression-tool/#benchmark
  useEffect(() => {
    const on = () => setWs(fromHash());
    const t = window.setTimeout(on, 0);
    window.addEventListener('hashchange', on);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('hashchange', on);
    };
  }, []);

  const go = useCallback((id: WsId) => {
    setWs(id);
    const url = id === 'compress' ? window.location.pathname + window.location.search : `#${id}`;
    window.history.replaceState(null, '', url);
  }, []);

  // hand-off from another tool via the tool chain, only when addressed to us
  useEffect(() => {
    if (currentInput && sourceToolId === 'compression-tool') {
      const t = window.setTimeout(() => {
        setSrc({ kind: 'text', text: currentInput });
        setInputGlobal(null);
        setSourceToolGlobal(null);
      }, 0);
      return () => window.clearTimeout(t);
    }
  }, [currentInput, sourceToolId, setInputGlobal, setSourceToolGlobal]);

  // hand-off from another tool via IndexedDB (text or files)
  useEffect(() => {
    let live = true;
    takeHandoff('compression-tool').then(async (h) => {
      if (!live || !h) return;
      if (h.text) setSrc({ kind: 'text', text: h.text, name: h.textName });
      else if (h.files?.[0]) setSrc({ kind: 'file', name: h.fileNames?.[0] ?? 'file', bytes: new Uint8Array(await h.files[0].arrayBuffer()) });
    });
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!flash) return;
    const t = window.setTimeout(() => setFlash(''), 3200);
    return () => window.clearTimeout(t);
  }, [flash]);

  useEffect(() => {
    const on = () => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);

  const studio: Studio = {
    src,
    setSrc,
    ws,
    go,
    note: setFlash,
    store,
    panelOpen,
    setPanelOpen,
    flash,
    full,
    toggleFull: () => {
      if (document.fullscreenElement) void document.exitFullscreen();
      else void root.current?.requestFullscreen?.().catch(() => undefined);
    },
    sendTo: (to, text, name) => {
      sendHandoff({ from: 'compression-tool', to, colors: [], text, textName: name })
        .then(() => window.location.assign(HANDOFF_TARGETS[to]))
        .catch(() => setFlash('Could not hand the data over in this browser.'));
    },
  };

  const View = VIEWS[ws];
  const info = WORKSPACES.find((w) => w.id === ws)!;

  return (
    <div className="w-full">
      <SEOHelmet
        title="Compression Tool — Gzip, Brotli, Zstandard, LZ4, Base64 and Benchmarks Online"
        description="Compress and decompress with gzip, zlib, Deflate, Brotli, Zstandard, LZ4, Snappy, LZMA, bzip2 and LZ-String; encode Base64, hex and Base85; benchmark algorithms, compare JSON with MessagePack, CBOR, Protobuf and Avro, open ZIP and TAR archives. Runs in your browser."
      />
      <StudioContext.Provider value={studio}>
        <div ref={root} className={full ? 'h-screen overflow-auto bg-white p-2 dark:bg-[#0b0b0b] [&_[data-editor]]:lg:h-[calc(100vh-16px)]' : undefined}>
          <p className="sr-only" aria-live="polite">
            {info.label}: {info.blurb}
          </p>
          <View />
        </div>
      </StudioContext.Provider>
      <ToolChainer currentToolId="compression-tool" />
    </div>
  );
}
