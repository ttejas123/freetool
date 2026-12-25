'use client';
/* Archives (open, inspect, extract, create) and batch compression. */
import { useMemo, useRef, useState } from 'react';
import { Download, FolderOpen, Play, Plus, Trash2, Upload } from 'lucide-react';
import { zipSync } from 'fflate';
import { PanelSection, ToolbarSegment, toolbarPrimary, toolbarSecondary } from '@/components/tools/Editor';
import { Choice, Note, Range, smallButton } from '@/components/tools/PanelControls';
import { cn } from '@/lib/utils';
import { ARCHIVE_KINDS, unsafePath, type ArchiveKind, type ArchiveListing } from '@/lib/pack/archive';
import { ALGORITHMS, algoInfo, type AlgoId } from '@/lib/pack/codecs';
import { concurrency, packLimits } from '@/lib/pack/limits';
import { environment, type PackReport } from '@/lib/pack/report';
import { PackPool } from '../worker/client';
import { Shell, useStudio } from './shell';
import { ExportButtons } from './BenchmarkWs';
import { Card, DataTable, Empty, ErrorBox, FileCard, Pill, Stat, StopButton, Surface, cleanName, dropHandlers, fmtBytes, fmtMs, inputClass, saveBytes, useJob, useKept } from './kit';

type Picked = { path: string; bytes: Uint8Array };

/** Files from an <input webkitdirectory> or drop keep their folder paths. */
const toPicked = async (fs: File[]): Promise<Picked[]> =>
  Promise.all(fs.map(async (f) => ({ path: ((f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name).replace(/^\/+/, ''), bytes: new Uint8Array(await f.arrayBuffer()) })));

export const ArchiveWs = () => {
  const s = useStudio();
  const [mode, setMode] = useKept<'open' | 'create'>('ar-mode', 'open');
  const [listing, setListing] = useState<ArchiveListing | null>(null);
  const [archive, setArchive] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [q, setQ] = useState('');
  const [files, setFiles] = useKept<Picked[]>('ar-files', []);
  const [kind, setKind] = useKept<ArchiveKind>('ar-kind', 'zip');
  const [level, setLevel] = useKept('ar-level', 6);
  const [sizes, setSizes] = useState<{ kind: ArchiveKind; bytes: number; ms: number }[]>([]);
  const job = useJob();
  const dirRef = useRef<HTMLInputElement>(null);
  const limits = useMemo(() => packLimits(), []);

  const openBytes = async (name: string, bytes: Uint8Array) => {
    setArchive({ name, bytes });
    setSelected(new Set());
    setListing(null);
    const l = await job.run('archiveList', [bytes, name, limits]);
    if (l) setListing(l);
  };
  const openFile = async (f: File) => openBytes(f.name, new Uint8Array(await f.arrayBuffer()));
  const fromInput = () => {
    if (s.src.kind === 'file') void openBytes(s.src.name, s.src.bytes);
  };

  const extract = async (paths?: string[]) => {
    if (!archive) return;
    const out = await job.run('archiveExtract', [archive.bytes, archive.name, paths, limits]);
    if (!out) return;
    if (out.length === 1) saveBytes(out[0].bytes, cleanName(out[0].path));
    else saveBytes(zipSync(Object.fromEntries(out.map((e) => [e.path, e.bytes])), { level: 0 }), `${cleanName(archive.name.replace(/\.(zip|tar|tgz|tar\.gz|tar\.bz2|tar\.zst|gz|bz2|zst)$/i, ''))}-extracted.zip`, 'application/zip');
    s.note(`Extracted ${out.length} file${out.length === 1 ? '' : 's'}.`);
  };

  const create = async () => {
    const out = await job.run('archiveCreate', [files.map((f) => ({ path: f.path, bytes: f.bytes })), kind, level]);
    if (!out) return;
    const k = ARCHIVE_KINDS.find((x) => x.id === kind)!;
    saveBytes(out, `archive.${k.ext}`, k.mime);
    s.note(`Created archive.${k.ext} · ${fmtBytes(out.length)} (${k.mime})`);
  };

  const compareKinds = async () => {
    const res: { kind: ArchiveKind; bytes: number; ms: number }[] = [];
    for (const k of ARCHIVE_KINDS.filter((x) => x.create && !['gz', 'bz2', 'zst'].includes(x.id))) {
      const t = performance.now();
      const out = await job.run('archiveCreate', [files.map((f) => ({ path: f.path, bytes: f.bytes })), k.id, level]);
      if (out) res.push({ kind: k.id, bytes: out.length, ms: performance.now() - t });
    }
    setSizes(res);
  };

  const entries = (listing?.entries ?? []).filter((e) => !q || e.path.toLowerCase().includes(q.toLowerCase()));
  const extractable = entries.filter((e) => !e.dir && !e.blocked);
  const total = files.reduce((n, f) => n + f.bytes.length, 0);
  const badNames = files.map((f) => [f.path, unsafePath(f.path)] as const).filter(([, b]) => b);

  const panel =
    mode === 'open' ? (
      <>
        <PanelSection title="Open">
          <p className="text-[13px] text-gray-600 dark:text-gray-300">ZIP (stored and Deflate), TAR, TAR.GZ, TAR.BZ2, TAR.ZST, and single .gz, .bz2 and .zst files.</p>
          <label className={cn(smallButton, 'mt-3 cursor-pointer')}>
            <Upload className="w-4 h-4" /> Choose an archive
            <input type="file" className="sr-only" onChange={(e) => e.target.files?.[0] && openFile(e.target.files[0])} />
          </label>
          {s.src.kind === 'file' && !archive && (
            <button type="button" className={cn(smallButton, 'mt-2')} onClick={fromInput}>
              Open {s.src.name}
            </button>
          )}
        </PanelSection>
        <PanelSection title="Not supported">
          <p className="text-[12.5px] text-gray-500">7z and RAR (no permissively licensed decoder), encrypted ZIP entries, ZIP methods other than stored and Deflate (e.g. LZMA, bzip2, Zstandard inside ZIP), ZIP64 and xz. These are listed with the reason, not silently skipped.</p>
        </PanelSection>
        <PanelSection title="Safety">
          <p className="text-[12.5px] text-gray-500">
            Paths with “..”, absolute paths, drive letters and control characters are blocked. Links and device files are listed, never created. Limits on this device: {(limits.maxOutput / 1048576).toFixed(0)} MB unpacked, {limits.maxEntries.toLocaleString('en-US')} entries, {limits.maxRatio}× expansion. Nested archives are flagged and opened only if you choose to.
          </p>
        </PanelSection>
      </>
    ) : (
      <>
        <PanelSection title="Format">
          <Choice value={kind} cols={3} onChange={setKind} options={ARCHIVE_KINDS.filter((k) => k.create).map((k) => ({ value: k.id, label: k.name }))} />
          {kind !== 'tar' && <Range id="ar-level" label={kind === 'zip' ? 'Deflate level' : 'Level'} value={level} min={1} max={9} onChange={setLevel} />}
          {['gz', 'bz2', 'zst'].includes(kind) && <Note>Single-file formats: add exactly one file.</Note>}
        </PanelSection>
        <PanelSection>
          <button type="button" className={smallButton} onClick={compareKinds} disabled={!files.length || job.busy}>
            Compare formats
          </button>
          {sizes.length > 0 && (
            <ul className="mt-3 space-y-1 text-[13px]">
              {sizes
                .sort((a, b) => a.bytes - b.bytes)
                .map((x) => (
                  <li key={x.kind} className="flex justify-between">
                    <span>{ARCHIVE_KINDS.find((k) => k.id === x.kind)?.name}</span>
                    <span className="tabular-nums text-gray-500">
                      {fmtBytes(x.bytes)} · {fmtMs(x.ms)}
                    </span>
                  </li>
                ))}
            </ul>
          )}
        </PanelSection>
      </>
    );

  const canvas =
    mode === 'open' ? (
      <Surface onFiles={(fs) => openFile(fs[0])}>
        {archive && <FileCard name={archive.name} size={archive.bytes.length} onRemove={() => (setArchive(null), setListing(null))} />}
        <ErrorBox>{job.error}</ErrorBox>
        {!listing ? (
          <Empty>{job.busy ? 'Reading…' : 'Drop an archive here, or choose one in the panel.'}</Empty>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Stat label="Format" value={listing.kind.toUpperCase()} />
              <Stat label="Entries" value={listing.entries.length.toLocaleString('en-US')} />
              <Stat label="Unpacked" value={fmtBytes(listing.totalSize)} />
              <Stat label="Packed" value={fmtBytes(listing.packedSize)} />
            </div>
            {listing.comment && <Note>Archive comment: {listing.comment.slice(0, 500)}</Note>}
            {listing.notes.map((n) => (
              <Note key={n}>{n}</Note>
            ))}
            <Card
              title="Contents"
              action={
                <span className="flex flex-wrap gap-2">
                  <input aria-label="Search entries" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" className={cn(inputClass, 'h-8 w-40')} />
                  <button type="button" className={smallButton} disabled={!selected.size} onClick={() => extract([...selected])}>
                    Extract selected ({selected.size})
                  </button>
                  <button type="button" className={smallButton} disabled={!extractable.length} onClick={() => extract()}>
                    Extract all
                  </button>
                </span>
              }
            >
              <DataTable
                rows={entries.slice(0, 5000)}
                rowKey={(e) => e.path}
                initialSort="path"
                cols={[
                  {
                    key: 'sel',
                    label: '',
                    value: () => 0,
                    render: (e) => (e.dir || e.blocked ? null : <input type="checkbox" aria-label={`Select ${e.path}`} className="h-4 w-4 accent-[#7c3aed]" checked={selected.has(e.path)} onChange={(x) => setSelected((p) => { const n = new Set(p); if (x.target.checked) n.add(e.path); else n.delete(e.path); return n; })} />),
                  },
                  { key: 'path', label: 'Path', value: (e) => e.path, render: (e) => <span className={cn('break-all', e.dir && 'text-gray-500')}>{e.path}{e.nested && <> <Pill tone="purple">archive</Pill></>}{e.encrypted && <> <Pill tone="amber">encrypted</Pill></>}</span> },
                  { key: 'size', label: 'Size', num: true, value: (e) => e.size, render: (e) => (e.dir ? '' : fmtBytes(e.size)) },
                  { key: 'packed', label: 'Packed', num: true, value: (e) => e.compressed ?? 0, render: (e) => (e.compressed !== undefined && !e.dir ? fmtBytes(e.compressed) : '') },
                  { key: 'method', label: 'Method', value: (e) => e.method ?? '' },
                  { key: 'mtime', label: 'Modified', value: (e) => e.mtime ?? '', render: (e) => (e.mtime ? e.mtime.replace('T', ' ').slice(0, 16) : '') },
                  {
                    key: 'act',
                    label: '',
                    value: () => 0,
                    render: (e) =>
                      e.blocked ? (
                        <span className="text-[12px] text-amber-700 dark:text-amber-300">{e.blocked}</span>
                      ) : e.dir ? null : (
                        <span className="flex gap-1">
                          <button type="button" aria-label={`Download ${e.path}`} className="text-gray-500 hover:text-ft-ink" onClick={() => extract([e.path])}>
                            <Download className="w-4 h-4" />
                          </button>
                          {e.nested && (
                            <button
                              type="button"
                              className="text-[12px] text-ft-purple"
                              onClick={async () => {
                                const out = await job.run('archiveExtract', [archive!.bytes, archive!.name, [e.path], limits]);
                                if (out?.[0]) void openBytes(out[0].path, out[0].bytes);
                              }}
                            >
                              Open
                            </button>
                          )}
                        </span>
                      ),
                  },
                ]}
              />
              {entries.length > 5000 && <p className="mt-2 text-[12px] text-gray-500">Showing the first 5,000 of {entries.length.toLocaleString('en-US')}; search to narrow down.</p>}
            </Card>
          </>
        )}
      </Surface>
    ) : (
      <Surface
        onFiles={async (fs) => {
          const p = await toPicked(fs);
          setFiles((x) => [...x.filter((y) => !p.some((z) => z.path === y.path)), ...p]);
        }}
      >
        <div
          className="rounded-2xl border-2 border-dashed border-gray-200 dark:border-white/15 p-6 text-center"
          {...dropHandlers(async (fs) => {
            const p = await toPicked(fs);
            setFiles((x) => [...x.filter((y) => !p.some((z) => z.path === y.path)), ...p]);
          })}
        >
          <p className="text-[15px] text-gray-600 dark:text-gray-300">Drop files here, or</p>
          <div className="mt-3 flex justify-center gap-2">
            <label className={cn(smallButton, 'cursor-pointer')}>
              <Plus className="w-4 h-4" /> Add files
              <input type="file" multiple className="sr-only" onChange={async (e) => { const p = await toPicked(Array.from(e.target.files ?? [])); e.target.value = ''; setFiles((x) => [...x.filter((y) => !p.some((z) => z.path === y.path)), ...p]); }} />
            </label>
            <button type="button" className={smallButton} onClick={() => dirRef.current?.click()}>
              <FolderOpen className="w-4 h-4" /> Add a folder
            </button>
            <input
              ref={dirRef}
              type="file"
              className="sr-only"
              {...({ webkitdirectory: '' } as Record<string, string>)}
              onChange={async (e) => {
                const p = await toPicked(Array.from(e.target.files ?? []));
                e.target.value = '';
                setFiles((x) => [...x.filter((y) => !p.some((z) => z.path === y.path)), ...p]);
              }}
            />
          </div>
        </div>
        <ErrorBox>{job.error}</ErrorBox>
        {badNames.length > 0 && <ErrorBox>{badNames.map(([p, b]) => `"${p}": ${b}`).join(' · ')}</ErrorBox>}
        {files.length > 0 && (
          <Card title={`${files.length} files · ${fmtBytes(total)}`} action={<button type="button" className={smallButton} onClick={() => setFiles([])}>Clear</button>}>
            <ul className="divide-y divide-gray-100 dark:divide-white/5">
              {files.slice(0, 2000).map((f) => (
                <li key={f.path} className="flex items-center gap-3 py-1.5 text-[13.5px]">
                  <input
                    aria-label={`Path of ${f.path}`}
                    value={f.path}
                    onChange={(e) => setFiles((x) => x.map((y) => (y === f ? { ...y, path: e.target.value } : y)))}
                    className="min-w-0 flex-1 bg-transparent font-mono text-[12.5px] focus:outline-none"
                  />
                  <span className="tabular-nums text-gray-500">{fmtBytes(f.bytes.length)}</span>
                  <button type="button" aria-label={`Remove ${f.path}`} className="text-gray-400 hover:text-red-600" onClick={() => setFiles((x) => x.filter((y) => y !== f))}>
                    <Trash2 className="w-4 h-4" />
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </Surface>
    );

  return (
    <Shell
      panel={panel}
      canvas={canvas}
      toolbar={
        <>
          <ToolbarSegment
            label="Mode"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'open', label: 'Open' },
              { value: 'create', label: 'Create' },
            ]}
          />
          <StopButton busy={job.busy} onStop={job.stop} />
        </>
      }
      actions={
        mode === 'create' ? (
          <button type="button" className={toolbarPrimary} onClick={create} disabled={!files.length || job.busy || badNames.length > 0}>
            <Download className="w-4 h-4" /> Create .{ARCHIVE_KINDS.find((k) => k.id === kind)?.ext}
          </button>
        ) : undefined
      }
      footer={mode === 'open' ? (listing ? `${listing.entries.length} entries · ${fmtBytes(listing.totalSize)} unpacked` : 'Archives are opened on your device.') : `${files.length} files · folders are kept as paths`}
    />
  );
};

/* ---------------- Batch ---------------- */

let itemId = 1;
type Item = { id: number; name: string; bytes: Uint8Array; state: 'waiting' | 'working' | 'done' | 'failed' | 'stopped'; out?: Uint8Array; algo?: AlgoId | null; level?: number; why?: string; ms?: number; error?: string; ext?: string };

export const BatchWs = () => {
  const [items, setItems] = useState<Item[]>([]);
  const [algo, setAlgo] = useKept<AlgoId | 'auto'>('bt-algo', 'gzip');
  const [level, setLevel] = useKept('bt-level', 6);
  const [workers, setWorkers] = useKept('bt-workers', concurrency());
  const [running, setRunning] = useState(false);
  const stopRef = useRef<AbortController | null>(null);

  const add = async (fs: File[]) => {
    const p = await Promise.all(fs.map(async (f) => ({ id: itemId++, name: f.name, bytes: new Uint8Array(await f.arrayBuffer()), state: 'waiting' as const })));
    setItems((x) => [...x, ...p]);
  };

  const run = async () => {
    const ac = new AbortController();
    stopRef.current = ac;
    setRunning(true);
    const pool = new PackPool(workers);
    const queue = items.filter((i) => i.state !== 'done');
    const update = (id: number, p: Partial<Item>) => setItems((x) => x.map((i) => (i.id === id ? { ...i, ...p } : i)));
    const lane = async () => {
      for (let it = queue.shift(); it; it = queue.shift()) {
        if (ac.signal.aborted) {
          update(it.id, { state: 'stopped' });
          continue;
        }
        update(it.id, { state: 'working', error: undefined });
        try {
          const r = await pool.run('batchFile', [it.bytes, algo, algo === 'auto' ? undefined : algoInfo(algo).level ? level : undefined], { signal: ac.signal, timeout: 300_000 });
          update(it.id, { state: 'done', out: r.out, algo: r.algo, level: r.level, why: r.why, ms: r.ms, ext: r.ext });
        } catch (e) {
          update(it.id, ac.signal.aborted ? { state: 'stopped' } : { state: 'failed', error: (e as Error).message });
        }
      }
    };
    await Promise.all(Array.from({ length: workers }, lane));
    pool.stopAll();
    setRunning(false);
  };

  const done = items.filter((i) => i.state === 'done');
  const inTotal = done.reduce((n, i) => n + i.bytes.length, 0);
  const outTotal = done.reduce((n, i) => n + (i.out?.length ?? 0), 0);
  const outName = (i: Item) => (i.algo ? `${i.name}.${i.ext}` : i.name);

  const report = (): PackReport => ({
    title: 'Batch compression',
    kind: 'Batch compression',
    when: new Date().toISOString(),
    settings: [['Algorithm', algo === 'auto' ? 'Automatic per file' : `${algoInfo(algo).name}${algoInfo(algo).level ? ` ${level}` : ''}`], ['Workers', String(workers)], ...environment()],
    tables: [{ title: 'Files', head: ['File', 'Original bytes', 'Output bytes', 'Saved %', 'Algorithm', 'ms', 'Status', 'Note'], rows: items.map((i) => [i.name, i.bytes.length, i.out?.length ?? '', i.out ? +((1 - i.out.length / Math.max(1, i.bytes.length)) * 100).toFixed(2) : '', i.algo ? `${algoInfo(i.algo).name}${i.level !== undefined ? ` ${i.level}` : ''}` : i.state === 'done' ? 'stored' : '', i.ms ? +i.ms.toFixed(1) : '', i.state, i.error ?? i.why ?? '']) }],
    notes: [],
  });

  const panel = (
    <>
      <PanelSection title="Algorithm">
        <select aria-label="Algorithm" value={algo} onChange={(e) => setAlgo(e.target.value as AlgoId | 'auto')} className="w-full h-10 rounded-lg border-[1.5px] border-gray-200 dark:border-white/15 bg-white dark:bg-white/5 px-3 text-sm">
          <option value="auto">Automatic per file</option>
          {ALGORITHMS.filter((a) => a.kind !== 'string').map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        {algo === 'auto' ? (
          <p className="mt-1.5 text-[12px] text-gray-500">Already-compressed files (very high entropy) are stored as they are; others get the smallest of gzip 6, Zstandard 6 and Brotli 6, tried on the first 1 MB.</p>
        ) : (
          algoInfo(algo).level && <Range id="bt-level" label="Level" value={Math.min(level, algoInfo(algo).level!.max)} min={algoInfo(algo).level!.min} max={algoInfo(algo).level!.max} onChange={setLevel} />
        )}
      </PanelSection>
      <PanelSection title="Workers">
        <Range id="bt-workers" label="Files at once" value={workers} min={1} max={Math.max(2, Math.min(8, (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4))} onChange={setWorkers} hint={`Suggested for this device: ${concurrency()} (from its cores and memory).`} />
      </PanelSection>
    </>
  );

  const canvas = (
    <Surface onFiles={add}>
      <div className="rounded-2xl border-2 border-dashed border-gray-200 dark:border-white/15 p-6 text-center" {...dropHandlers(add)}>
        <p className="text-[15px] text-gray-600 dark:text-gray-300">Drop files here, or</p>
        <label className={cn(smallButton, 'mt-3 cursor-pointer')}>
          <Plus className="w-4 h-4" /> Add files
          <input type="file" multiple className="sr-only" onChange={(e) => { const fs = Array.from(e.target.files ?? []); e.target.value = ''; void add(fs); }} />
        </label>
      </div>
      {items.length > 0 && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Files" value={`${done.length} / ${items.length}`} />
            <Stat label="Original" value={fmtBytes(inTotal)} />
            <Stat label="Compressed" value={fmtBytes(outTotal)} />
            <Stat label="Saved" value={inTotal ? `${((1 - outTotal / inTotal) * 100).toFixed(1)}%` : '—'} />
          </div>
          <div className="h-1.5 rounded-full bg-ft-mist dark:bg-white/10" role="progressbar" aria-valuenow={done.length} aria-valuemax={items.length}>
            <div className="h-full rounded-full bg-ft-purple transition-all" style={{ width: `${(items.filter((i) => i.state === 'done' || i.state === 'failed').length / items.length) * 100}%` }} />
          </div>
          <Card title="Files" action={<ExportButtons make={report} base="batch-compression" />}>
            <DataTable
              rows={items}
              rowKey={(i) => String(i.id)}
              cols={[
                { key: 'n', label: 'File', value: (i) => i.name, render: (i) => <span className="break-all">{i.name}</span> },
                { key: 's', label: 'Size', num: true, value: (i) => i.bytes.length, render: (i) => fmtBytes(i.bytes.length) },
                { key: 'o', label: 'Output', num: true, value: (i) => i.out?.length ?? 0, render: (i) => (i.out ? `${fmtBytes(i.out.length)} (${((1 - i.out.length / Math.max(1, i.bytes.length)) * 100).toFixed(1)}%)` : '') },
                { key: 'a', label: 'Algorithm', value: (i) => i.algo ?? '', render: (i) => (i.algo ? `${algoInfo(i.algo).name}${i.level !== undefined ? ` ${i.level}` : ''}` : i.state === 'done' ? <span title={i.why}>stored</span> : '') },
                { key: 't', label: 'Time', num: true, value: (i) => i.ms ?? 0, render: (i) => (i.ms ? fmtMs(i.ms) : '') },
                { key: 'st', label: 'Status', value: (i) => i.state, render: (i) => <Pill tone={i.state === 'done' ? 'green' : i.state === 'failed' ? 'red' : i.state === 'working' ? 'purple' : 'gray'}>{i.state}</Pill> },
                {
                  key: 'x',
                  label: '',
                  value: () => 0,
                  render: (i) => (
                    <span className="flex items-center gap-2">
                      {i.error && <span className="text-[12px] text-red-600">{i.error}</span>}
                      {i.out && (
                        <button type="button" aria-label={`Download ${outName(i)}`} className="text-gray-500 hover:text-ft-ink" onClick={() => saveBytes(i.out!, outName(i))}>
                          <Download className="w-4 h-4" />
                        </button>
                      )}
                      {!running && (
                        <button type="button" aria-label={`Remove ${i.name}`} className="text-gray-400 hover:text-red-600" onClick={() => setItems((x) => x.filter((y) => y !== i))}>
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </span>
                  ),
                },
              ]}
            />
          </Card>
        </>
      )}
      {!items.length && <Empty>Add files to compress them in parallel background workers.</Empty>}
    </Surface>
  );

  return (
    <Shell
      panel={panel}
      canvas={canvas}
      toolbar={
        <>
          {running && (
            <button type="button" className={toolbarSecondary} onClick={() => stopRef.current?.abort()}>
              Stop
            </button>
          )}
          {done.length > 1 && (
            <button type="button" className={toolbarSecondary} onClick={() => saveBytes(zipSync(Object.fromEntries(done.map((i) => [outName(i), i.out!])), { level: 0 }), 'compressed-files.zip', 'application/zip')}>
              <Download className="w-4 h-4" /> All as ZIP
            </button>
          )}
          {items.length > 0 && !running && (
            <button type="button" className={toolbarSecondary} onClick={() => setItems([])}>
              Clear
            </button>
          )}
        </>
      }
      actions={
        <button type="button" className={toolbarPrimary} onClick={run} disabled={running || !items.some((i) => i.state !== 'done')}>
          <Play className="w-4 h-4" /> Compress {items.filter((i) => i.state !== 'done').length || ''}
        </button>
      }
      footer={running ? `Working with ${workers} workers…` : `Each file runs in its own background worker (up to ${workers} at once).`}
    />
  );
};

