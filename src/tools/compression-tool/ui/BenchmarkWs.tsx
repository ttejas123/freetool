'use client';
/* Benchmark studio and HTTP simulator: measured results only, with deterministic recommendations. */
import { useMemo, useState } from 'react';
import { Play, Save } from 'lucide-react';
import { PanelSection, toolbarPrimary, toolbarSecondary } from '@/components/tools/Editor';
import { Choice, Note } from '@/components/tools/PanelControls';
import { cn } from '@/lib/utils';
import { ALGORITHMS, algoInfo, type AlgoId } from '@/lib/pack/codecs';
import { ENCODINGS, type ByteEncoding } from '@/lib/pack/encodings';
import { levelSweep, recommend, type BenchConfig, type BenchRow } from '@/lib/pack/bench';
import { HTTP_ENCODINGS, HTTP_NOTES, acceptEncoding, type ContentKind, type HttpEncoding, type HttpProfile, type HttpRow } from '@/lib/pack/http';
import { environment, packReportCsv, packReportHtml, packReportJson, packReportPdf, type PackReport } from '@/lib/pack/report';
import { Shell, useStudio } from './shell';
import { Bars, Card, DataTable, Empty, ErrorBox, InputArea, InputButtons, Num, Pill, Scatter, Select, StopButton, Surface, describeSource, fmtBytes, fmtMs, saveBytes, sourceBytes, sourceEmpty, sourceSize, useJob, useKept, type Column } from './kit';

const loadFont = (file: string) => fetch(`/fonts/doc/${file}`).then(async (r) => new Uint8Array(await r.arrayBuffer()));

type LevelMode = 'default' | 'fast' | 'max' | 'three' | 'sweep';

const configsFor = (algos: AlgoId[], mode: LevelMode, sweepAlgo: AlgoId): BenchConfig[] => {
  if (mode === 'sweep') return levelSweep(sweepAlgo, sweepAlgo === 'zstd' ? 3 : sweepAlgo === 'brotli' ? 1 : 1);
  const out: BenchConfig[] = [];
  for (const a of algos) {
    const l = algoInfo(a).level;
    if (!l) out.push({ algo: a });
    else if (mode === 'default') out.push({ algo: a, level: l.def });
    else if (mode === 'fast') out.push({ algo: a, level: l.min === 0 ? 1 : l.min });
    else if (mode === 'max') out.push({ algo: a, level: l.max });
    else for (const v of [...new Set([l.min === 0 ? 1 : l.min, l.def, l.max])]) out.push({ algo: a, level: v });
  }
  return out;
};

const exportReport = async (kind: 'csv' | 'json' | 'html' | 'pdf', r: PackReport, base: string) => {
  if (kind === 'csv') saveBytes(packReportCsv(r), `${base}.csv`, 'text/csv;charset=utf-8');
  else if (kind === 'json') saveBytes(packReportJson(r), `${base}.json`, 'application/json');
  else if (kind === 'html') saveBytes(packReportHtml(r), `${base}.html`, 'text/html;charset=utf-8');
  else saveBytes(await packReportPdf(r, loadFont), `${base}.pdf`, 'application/pdf');
};

export const ExportButtons = ({ make, base }: { make: () => PackReport; base: string }) => {
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex flex-wrap gap-2">
      {(['csv', 'json', 'html', 'pdf'] as const).map((k) => (
        <button
          key={k}
          type="button"
          disabled={busy}
          className="h-8 rounded-lg border border-gray-200 dark:border-white/15 px-3 text-[13px] font-medium hover:border-gray-900 dark:hover:border-white disabled:opacity-50"
          onClick={async () => {
            setBusy(true);
            try {
              await exportReport(k, make(), base);
            } finally {
              setBusy(false);
            }
          }}
        >
          {k.toUpperCase()}
        </button>
      ))}
    </div>
  );
};

export const BenchmarkWs = () => {
  const s = useStudio();
  const [algos, setAlgos] = useKept<AlgoId[]>('bn-algos', ['gzip', 'zlib', 'deflate', 'brotli', 'zstd', 'lz4', 'snappy', 'lzma', 'bzip2']);
  const [mode, setMode] = useKept<LevelMode>('bn-mode', 'default');
  const [sweepAlgo, setSweepAlgo] = useKept<AlgoId>('bn-sweep', 'zstd');
  const [iterations, setIterations] = useKept('bn-iter', 5);
  const [warmup, setWarmup] = useKept('bn-warm', 1);
  const [encoding, setEncoding] = useKept<ByteEncoding | 'none'>('bn-enc', 'base64');
  const [rows, setRows] = useKept<BenchRow[]>('bn-rows', []);
  const [ranAt, setRanAt] = useKept('bn-when', '');
  const job = useJob();
  const configs = configsFor(algos, mode, sweepAlgo);
  const size = sourceSize(s.src);

  const run = async () => {
    const r = await job.run('benchmark', [sourceBytes(s.src), configs, { iterations, warmup, encoding }]);
    if (r) {
      setRows(r);
      setRanAt(new Date().toISOString());
      s.store.record({ op: 'benchmark', detail: `${configs.length} configurations × ${iterations}`, inputBytes: size, outputBytes: 0, ms: r.reduce((n, x) => n + x.compress.mean * x.compress.runs + x.decompress.mean * x.decompress.runs, 0) });
    }
  };

  const ok = rows.filter((r) => !r.error);
  const recs = useMemo(() => recommend(rows), [rows]);
  const smallest = ok.length ? Math.min(...ok.map((r) => r.compressed)) : 0;
  const fastest = ok.length ? Math.min(...ok.map((r) => r.compress.median)) : 0;

  const cols: Column<BenchRow>[] = [
    { key: 'name', label: 'Configuration', value: (r) => r.name, render: (r) => <span className="font-medium">{r.name}{r.compressed === smallest && <Pill tone="purple">smallest</Pill>}{r.compress.median === fastest && <> <Pill tone="green">fastest</Pill></>}</span> },
    { key: 'size', label: 'Size', num: true, value: (r) => r.compressed, render: (r) => (r.error ? '—' : fmtBytes(r.compressed)) },
    { key: 'ratio', label: 'Ratio', num: true, value: (r) => r.ratio, render: (r) => (r.error ? '—' : `${r.ratio.toFixed(2)}×`) },
    { key: 'saved', label: 'Saved', num: true, value: (r) => r.saved, render: (r) => (r.error ? '—' : `${r.saved.toFixed(1)}%`) },
    { key: 'ct', label: 'Compress (median)', num: true, value: (r) => r.compress.median, render: (r) => (r.error ? '—' : fmtMs(r.compress.median)) },
    { key: 'cp90', label: 'p90', num: true, value: (r) => r.compress.p90, render: (r) => (r.error ? '—' : fmtMs(r.compress.p90)) },
    { key: 'cmb', label: 'MB/s', num: true, value: (r) => r.compressMBps, render: (r) => (r.error ? '—' : r.compressMBps.toFixed(1)) },
    { key: 'dt', label: 'Decompress (median)', num: true, value: (r) => r.decompress.median, render: (r) => (r.error ? '—' : fmtMs(r.decompress.median)) },
    { key: 'dmb', label: 'MB/s', num: true, value: (r) => r.decompressMBps, render: (r) => (r.error ? '—' : r.decompressMBps.toFixed(1)) },
    ...(encoding !== 'none' ? [{ key: 'enc', label: `As ${ENCODINGS.find((e) => e.id === encoding)?.name}`, num: true, value: (r: BenchRow) => r.encoded?.bytes ?? 0, render: (r: BenchRow) => (r.encoded ? fmtBytes(r.encoded.bytes) : '—') }] : []),
    { key: 'init', label: 'Engine load', num: true, value: (r) => r.initMs, render: (r) => (r.initMs ? fmtMs(r.initMs) : '—') },
    { key: 'rt', label: 'Round trip', value: (r) => (r.error ? 0 : r.roundTrip && r.sha256Match ? 2 : 1), render: (r) => (r.error ? <span className="text-red-600" title={r.error}>Error</span> : r.roundTrip && r.sha256Match ? <Pill tone="green">exact</Pill> : <Pill tone="red">mismatch{r.firstDiff !== undefined ? ` @${r.firstDiff}` : ''}</Pill>) },
  ];

  const report = (): PackReport => ({
    title: 'Compression benchmark',
    kind: 'Compression benchmark',
    when: ranAt || new Date().toISOString(),
    settings: [['Input', `${describeSource(s.src)}, ${fmtBytes(size)} (${size} bytes)`], ['Iterations', `${iterations} timed, ${warmup} warm-up`], ['Statistic', 'Median and 90th percentile of the timed runs'], ...environment()],
    tables: [
      {
        title: 'Results',
        head: ['Configuration', 'Library', 'Original bytes', 'Compressed bytes', 'Ratio', 'Saved %', 'Compress median ms', 'Compress p90 ms', 'Compress MB/s', 'Decompress median ms', 'Decompress p90 ms', 'Decompress MB/s', 'Engine load ms', 'Encoded bytes', 'Round trip', 'Runs'],
        rows: rows.map((r) => [r.name, algoInfo(r.algo).library, r.original, r.compressed, +r.ratio.toFixed(3), +r.saved.toFixed(2), +r.compress.median.toFixed(3), +r.compress.p90.toFixed(3), +r.compressMBps.toFixed(2), +r.decompress.median.toFixed(3), +r.decompress.p90.toFixed(3), +r.decompressMBps.toFixed(2), +r.initMs.toFixed(2), r.encoded?.bytes ?? '', r.error ? `error: ${r.error}` : r.roundTrip && r.sha256Match ? 'exact' : 'mismatch', r.compress.runs]),
      },
      { title: 'Recommendations (deterministic rules over these results)', head: ['Goal', 'Pick', 'Why'], rows: recs.map((x) => [x.goal, x.pick?.name ?? '—', x.why]) },
    ],
    notes: ['Measured in this browser with JavaScript and WebAssembly builds; native tools are often faster.', 'Results depend on hardware, browser, input and library versions.'],
  });

  const panel = (
    <>
      <PanelSection title="Algorithms">
        <div className="grid grid-cols-2 gap-x-3">
          {ALGORITHMS.map((a) => (
            <label key={a.id} className="flex items-center gap-2 py-1.5 text-[14px] text-ft-ink dark:text-white">
              <input type="checkbox" checked={algos.includes(a.id)} onChange={(e) => setAlgos(e.target.checked ? [...algos, a.id] : algos.filter((x) => x !== a.id))} className="h-4 w-4 accent-[#7c3aed]" disabled={mode === 'sweep'} />
              {a.name}
            </label>
          ))}
        </div>
      </PanelSection>
      <PanelSection title="Levels">
        <Choice
          value={mode}
          cols={2}
          onChange={setMode}
          options={[
            { value: 'default', label: 'Default' },
            { value: 'fast', label: 'Fastest' },
            { value: 'max', label: 'Maximum' },
            { value: 'three', label: 'Fast, default, max' },
            { value: 'sweep', label: 'Every level of one' },
          ]}
        />
        {mode === 'sweep' && (
          <Select
            id="bn-sweep"
            label="Algorithm"
            value={sweepAlgo}
            onChange={setSweepAlgo}
            options={ALGORITHMS.filter((a) => a.level).map((a) => ({ value: a.id, label: a.name }))}
          />
        )}
        <p className="text-[12px] text-gray-500">{configs.length} configurations.</p>
      </PanelSection>
      <PanelSection title="Runs">
        <Num id="bn-it" label="Timed runs per configuration" value={iterations} min={1} max={50} onChange={setIterations} />
        <Num id="bn-wu" label="Warm-up runs (not timed)" value={warmup} min={0} max={5} onChange={setWarmup} />
        <Select id="bn-enc" label="Measure text-encoding overhead" value={encoding} onChange={setEncoding} options={[{ value: 'none', label: 'None' }, ...ENCODINGS.map((e) => ({ value: e.id, label: e.name }))]} />
        <p className="text-[12px] text-gray-500">Engine loading, compression, decompression and encoding are timed separately. Each configuration stops adding runs after 20 s.</p>
      </PanelSection>
      <PanelSection>
        <button type="button" className={cn(toolbarSecondary, 'w-full justify-center')} onClick={() => s.store.addBench(`${configs.length} configurations`, configs.map((c) => ({ algo: c.algo, level: c.level })), iterations, warmup) && s.note('Benchmark settings saved (in Saved).')}>
          <Save className="w-4 h-4" /> Save these settings
        </button>
      </PanelSection>
    </>
  );

  const canvas = (
    <Surface onFiles={async (fs) => s.setSrc({ kind: 'file', name: fs[0].name, bytes: new Uint8Array(await fs[0].arrayBuffer()) })}>
      <Card>
        <InputArea src={s.src} setSrc={s.setSrc} label="Data to benchmark" className="h-40" id="bn-in" />
      </Card>
      <ErrorBox>{job.error}</ErrorBox>
      {job.busy && job.progress && (
        <div aria-live="polite" className="rounded-xl bg-ft-mist/70 dark:bg-white/[0.04] px-4 py-3 text-[14px]">
          Running {job.progress.label || '…'} ({job.progress.done + 1} of {job.progress.total})
          <div className="mt-2 h-1.5 rounded-full bg-white dark:bg-white/10">
            <div className="h-full rounded-full bg-ft-purple transition-all" style={{ width: `${(job.progress.done / Math.max(1, job.progress.total)) * 100}%` }} />
          </div>
        </div>
      )}
      {!rows.length ? (
        <Empty>{sourceEmpty(s.src) ? 'Add data (or pick a sample), then run the benchmark.' : 'Choose algorithms and levels in the panel, then press Run.'}</Empty>
      ) : (
        <>
          <Card title="Results" action={<ExportButtons make={report} base="compression-benchmark" />}>
            <DataTable rows={rows} cols={cols} rowKey={(r) => r.key} initialSort="size" caption="Benchmark results" />
            <p className="mt-3 text-[12px] text-gray-500">Measured on this device in this browser ({ranAt.replace('T', ' ').slice(0, 19)} UTC). Results depend on hardware, browser, input and library; native tools are often faster.</p>
          </Card>
          <div className="grid gap-5 lg:grid-cols-2">
            <Card title="Compressed size">
              <Bars items={[...ok].sort((a, b) => a.compressed - b.compressed).map((r) => ({ label: r.name, value: r.compressed, on: r.compressed === smallest, note: `${r.saved.toFixed(1)}%` }))} format={fmtBytes} max={ok[0]?.original} />
            </Card>
            <Card title="Ratio against compression speed">
              <Scatter points={ok.map((r) => ({ label: r.name, x: r.compressMBps, y: r.ratio, on: r.compressed === smallest }))} xLabel="Compression MB/s (log)" yLabel="Ratio" />
            </Card>
            <Card title="Ratio against decompression speed">
              <Scatter points={ok.map((r) => ({ label: r.name, x: r.decompressMBps, y: r.ratio }))} xLabel="Decompression MB/s (log)" yLabel="Ratio" />
            </Card>
            <Card title="Recommendations">
              <ul className="space-y-3">
                {recs.map((x) => (
                  <li key={x.goal}>
                    <p className="text-[14px]">
                      <span className="font-semibold text-ft-ink dark:text-white">{x.goal}:</span> <span className="text-ft-purple font-medium">{x.pick?.name ?? '—'}</span>
                    </p>
                    <p className="text-[13px] text-gray-500">{x.why}</p>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-[12px] text-gray-500">Fixed rules applied to the measured rows above (no AI). Only configurations that round-tripped exactly are considered.</p>
            </Card>
          </div>
        </>
      )}
    </Surface>
  );

  return (
    <Shell
      panel={panel}
      canvas={canvas}
      toolbar={
        <>
          <InputButtons src={s.src} setSrc={s.setSrc} onNote={s.note} />
          <StopButton busy={job.busy} onStop={job.stop} progress={job.progress} />
        </>
      }
      actions={
        <button type="button" className={toolbarPrimary} onClick={run} disabled={job.busy || sourceEmpty(s.src) || !configs.length}>
          <Play className="w-4 h-4" /> Run
        </button>
      }
      footer={rows.length ? `${ok.length} of ${rows.length} configurations measured · input ${fmtBytes(size)}` : 'Benchmarks run in a background worker on this device.'}
    />
  );
};

/* ---------------- HTTP ---------------- */

const KINDS: { value: ContentKind; label: string }[] = [
  { value: 'json', label: 'JSON' },
  { value: 'html', label: 'HTML' },
  { value: 'css', label: 'CSS' },
  { value: 'js', label: 'JavaScript' },
  { value: 'svg', label: 'SVG' },
  { value: 'text', label: 'Text' },
  { value: 'other', label: 'Other' },
];

const guessKind = (d: string): ContentKind => (d === 'JSON' ? 'json' : d.startsWith('HTML') || d.startsWith('XML') ? 'html' : d === 'SVG' ? 'svg' : d === 'Code' ? 'js' : d.startsWith('Text') ? 'text' : 'other');

export const HttpWs = () => {
  const s = useStudio();
  const [encs, setEncs] = useKept<HttpEncoding[]>('ht-encs', ['identity', 'gzip', 'br', 'zstd', 'deflate']);
  const [profile, setProfile] = useKept<HttpProfile>('ht-prof', 'dynamic');
  const [bw, setBw] = useKept('ht-bw', 10);
  const [rtt, setRtt] = useKept('ht-rtt', 50);
  const [threshold, setThreshold] = useKept('ht-th', 1024);
  const [kindSel, setKindSel] = useKept<ContentKind | 'auto'>('ht-kind', 'auto');
  const [rows, setRows] = useState<HttpRow[]>([]);
  const job = useJob();
  const kind = kindSel === 'auto' ? guessKind(describeSource(s.src)) : kindSel;

  const run = async () => {
    const r = await job.run('http', [sourceBytes(s.src), { encodings: encs, profile, bandwidthMbit: bw, rttMs: rtt, thresholdBytes: threshold, kind }]);
    if (r) setRows(r);
  };
  const best = rows.filter((r) => !r.error).reduce<HttpRow | null>((b, r) => (!b || r.totalMs < b.totalMs ? r : b), null);

  const report = (): PackReport => ({
    title: 'HTTP compression simulation',
    kind: 'HTTP compression simulation',
    when: new Date().toISOString(),
    settings: [['Content', `${kind}, ${fmtBytes(sourceSize(s.src))}`], ['Profile', profile], ['Bandwidth (estimate)', `${bw} Mbit/s`], ['Round trip (estimate)', `${rtt} ms`], ['Threshold', `${threshold} bytes`], ...environment()],
    tables: [{ title: 'Encodings', head: ['Content-Encoding', 'Level', 'Bytes', 'Compress ms (measured)', 'Decompress ms (measured)', 'Transfer ms (estimate)', 'Total ms (estimate)'], rows: rows.map((r) => [r.encoding, r.level ?? '', r.bytes, +r.compressMs.toFixed(3), +r.decompressMs.toFixed(3), +r.transferMs.toFixed(1), +r.totalMs.toFixed(1)]) }],
    notes: HTTP_NOTES,
  });

  const panel = (
    <>
      <PanelSection title="Encodings">
        {HTTP_ENCODINGS.map((e) => (
          <label key={e.id} className="flex items-start gap-2 py-1.5">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#7c3aed]" checked={encs.includes(e.id)} onChange={(x) => setEncs(x.target.checked ? [...encs, e.id] : encs.filter((y) => y !== e.id))} />
            <span>
              <span className="block text-[14px] font-medium text-ft-ink dark:text-white">{e.name}</span>
              <span className="block text-[12px] text-gray-500">{e.support}</span>
            </span>
          </label>
        ))}
      </PanelSection>
      <PanelSection title="Server">
        <Choice
          value={profile}
          cols={2}
          onChange={setProfile}
          options={[
            { value: 'dynamic', label: 'Dynamic responses' },
            { value: 'static', label: 'Pre-compressed files' },
          ]}
        />
        <p className="text-[12px] text-gray-500">{profile === 'dynamic' ? 'gzip 6, Brotli 5, zlib 6, Zstandard 3: packed on every request.' : 'gzip 9, Brotli 11, zlib 9, Zstandard 19: packed once at build time, so packing time is not counted.'}</p>
        <Select id="ht-kind" label="Content type" value={kindSel} onChange={setKindSel} options={[{ value: 'auto', label: `Detect (${kind})` }, ...KINDS]} />
        <Num id="ht-th" label="Compress responses from" unit="bytes" value={threshold} min={0} max={1_000_000} onChange={setThreshold} />
      </PanelSection>
      <PanelSection title="Network (estimate)">
        <Num id="ht-bw" label="Bandwidth" unit="Mbit/s" value={bw} min={0.1} max={10000} step={0.1} onChange={setBw} />
        <Num id="ht-rtt" label="Round trip" unit="ms" value={rtt} min={0} max={2000} onChange={setRtt} />
        <Note>Transfer times are estimates from these numbers. Compression and decompression times are measured on this device.</Note>
      </PanelSection>
    </>
  );

  const canvas = (
    <Surface>
      <Card>
        <InputArea src={s.src} setSrc={s.setSrc} label="Response body" className="h-40" id="ht-in" />
      </Card>
      <ErrorBox>{job.error}</ErrorBox>
      {!rows.length ? (
        <Empty>Paste a JSON, HTML, CSS, JavaScript or SVG response, then press Simulate.</Empty>
      ) : (
        <>
          <Card title="Responses" action={<ExportButtons make={report} base="http-compression" />}>
            <DataTable
              rows={rows}
              rowKey={(r) => r.encoding}
              initialSort="total"
              highlight={(r) => r === best}
              cols={[
                { key: 'enc', label: 'Content-Encoding', value: (r) => r.encoding, render: (r) => <span className="font-medium">{r.encoding}{r.level !== undefined ? ` (${r.level})` : ''}{r.belowThreshold && <> <Pill tone="amber">below threshold</Pill></>}</span> },
                { key: 'bytes', label: 'Content-Length', num: true, value: (r) => r.bytes, render: (r) => (r.error ? <span className="text-red-600">{r.error}</span> : fmtBytes(r.bytes)) },
                { key: 'c', label: 'Compress (measured)', num: true, value: (r) => r.compressMs, render: (r) => fmtMs(r.compressMs) },
                { key: 'd', label: 'Decompress (measured)', num: true, value: (r) => r.decompressMs, render: (r) => fmtMs(r.decompressMs) },
                { key: 't', label: 'Transfer (estimate)', num: true, value: (r) => r.transferMs, render: (r) => fmtMs(r.transferMs) },
                { key: 'total', label: 'Total (estimate)', num: true, value: (r) => r.totalMs, render: (r) => fmtMs(r.totalMs) },
              ]}
            />
          </Card>
          <div className="grid gap-5 lg:grid-cols-2">
            <Card title="Headers">
              <p className="mb-2 text-[13px] text-gray-500">Request</p>
              <pre className="rounded-lg bg-ft-mist/70 dark:bg-white/5 p-3 text-[12.5px] overflow-auto">{`GET /resource HTTP/1.1\nAccept-Encoding: ${acceptEncoding(encs)}`}</pre>
              {best && (
                <>
                  <p className="mb-2 mt-3 text-[13px] text-gray-500">Response ({best.encoding}, lowest estimated total)</p>
                  <pre className="rounded-lg bg-ft-mist/70 dark:bg-white/5 p-3 text-[12.5px] overflow-auto">{`HTTP/1.1 200 OK\n${best.headers.map(([k, v]) => `${k}: ${v}`).join('\n')}`}</pre>
                </>
              )}
            </Card>
            <Card title="How it works">
              <ul className="list-disc space-y-1.5 pl-5 text-[13px] text-gray-600 dark:text-gray-300">
                {HTTP_NOTES.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            </Card>
          </div>
        </>
      )}
    </Surface>
  );

  return (
    <Shell
      panel={panel}
      canvas={canvas}
      toolbar={
        <>
          <InputButtons src={s.src} setSrc={s.setSrc} onNote={s.note} />
          <StopButton busy={job.busy} onStop={job.stop} />
        </>
      }
      actions={
        <button type="button" className={toolbarPrimary} onClick={run} disabled={job.busy || sourceEmpty(s.src) || !encs.length}>
          <Play className="w-4 h-4" /> Simulate
        </button>
      }
      footer="Simulated estimates for transfer; compression times measured locally."
    />
  );
};

