'use client';
/* Optimize, Dictionary, Code generator and Saved (presets, history, projects). */
import { useEffect, useMemo, useState } from 'react';
import { Download, Play, Trash2, Upload } from 'lucide-react';
import { PanelSection, toolbarPrimary, toolbarSecondary } from '@/components/tools/Editor';
import { Choice, Note, Toggle, smallButton } from '@/components/tools/PanelControls';
import { CopyAction } from '@/components/tools/TextKit';
import { cn } from '@/lib/utils';
import { ALGORITHMS, algoInfo, type AlgoId } from '@/lib/pack/codecs';
import { MINIFIERS, guessMinifier, type MinifyKind, type MinifyResult, type RedundancyReport } from '@/lib/pack/minify';
import { DICT_ALGOS, dictInfo, splitSamples, type DictAlgo, type DictBenchRow } from '@/lib/pack/dictionary';
import { LANGS, TASKS, snippet, supported, unsupportedReason, type Lang, type Task } from '@/lib/pack/codegen';
import { clearProjects, deleteProject, listProjects, loadProject, saveProject, type PackState } from '@/lib/pack/store';
import { Shell, useStudio } from './shell';
import { defaultAlgoOpts, type AlgoOpts } from './CompressWs';
import { Card, DataTable, Empty, ErrorBox, FileCard, InputArea, InputButtons, Num, Pill, Select, Stat, StopButton, Surface, fmtBytes, fmtMs, keptGet, keptSet, saveBytes, sourceBytes, sourceEmpty, sourceName, sourceText, useJob, useKept } from './kit';

/* ---------------- Optimize ---------------- */

export const OptimizeWs = () => {
  const s = useStudio();
  const text = sourceText(s.src);
  const [kindSel, setKindSel] = useKept<MinifyKind | 'auto'>('op-kind', 'auto');
  const [mangle, setMangle] = useKept('op-mangle', false);
  const [compressJs, setCompressJs] = useKept('op-cjs', false);
  const [keepComments, setKeepComments] = useKept('op-comments', false);
  const [res, setRes] = useState<MinifyResult | null>(null);
  const [red, setRed] = useState<RedundancyReport | null>(null);
  const [effect, setEffect] = useState<{ algo: AlgoId; before: number; after: number }[]>([]);
  const job = useJob();
  const kind = kindSel === 'auto' && text !== null ? guessMinifier(text) : kindSel === 'auto' ? 'whitespace' : kindSel;

  useEffect(() => {
    setRes(null);
    setEffect([]);
    if (!text) return setRed(null);
    let live = true;
    job.run('analyze', [text], { quiet: true }).then((r) => live && r && setRed(r));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  const run = async () => {
    if (text === null) return job.setError('Optimizing needs text input.');
    const r = await job.run('minify', [text, kind, { mangle, compress: compressJs, keepComments }]);
    if (!r) return;
    setRes(r);
    const enc = new TextEncoder();
    const out: { algo: AlgoId; before: number; after: number }[] = [];
    for (const a of ['gzip', 'brotli', 'zstd'] as AlgoId[]) {
      const b = await job.run('compress', [a, enc.encode(text), { level: algoInfo(a).level?.def }]);
      const c = await job.run('compress', [a, enc.encode(r.output), { level: algoInfo(a).level?.def }]);
      if (b && c) out.push({ algo: a, before: b.out.length, after: c.out.length });
    }
    setEffect(out);
  };

  const panel = (
    <>
      <PanelSection title="Minifier">
        <Select id="op-kind" value={kindSel} onChange={setKindSel} options={[{ value: 'auto', label: `Detect (${MINIFIERS.find((m) => m.id === kind)?.name})` }, ...MINIFIERS.map((m) => ({ value: m.id, label: m.name }))]} />
        <p className="text-[12px] text-gray-500">{MINIFIERS.find((m) => m.id === kind)?.note}</p>
        {kind === 'js' && (
          <>
            <Toggle label="Rename local variables" checked={mangle} onChange={setMangle} />
            <Toggle label="Restructure code" checked={compressJs} onChange={setCompressJs} hint="terser's compress pass: constant folding and dead code removal." />
          </>
        )}
        {(kind === 'xml' || kind === 'html') && <Toggle label="Keep comments" checked={keepComments} onChange={setKeepComments} />}
      </PanelSection>
      <PanelSection>
        <Note>Nothing is changed until you press Minify, and your input stays as it is until you choose “Use as input”. Code is parsed, never run.</Note>
      </PanelSection>
    </>
  );

  const canvas = (
    <Surface>
      <Card>
        <InputArea src={s.src} setSrc={s.setSrc} label="Text to optimize" className="h-40" id="op-in" />
      </Card>
      <ErrorBox>{job.error}</ErrorBox>
      {res && (
        <Card title="Minified" action={<span className="flex gap-2"><CopyAction text={res.output} primary={false} /><button type="button" className={smallButton} onClick={() => s.setSrc({ kind: 'text', text: res.output, name: sourceName(s.src) })}>Use as input</button></span>}>
          <div className="mb-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Before" value={fmtBytes(res.before)} />
            <Stat label="After" value={fmtBytes(res.after)} />
            <Stat label="Saved by minifying" value={`${res.saved.toFixed(1)}%`} />
            <Stat label="Time" value={fmtMs(res.ms)} />
          </div>
          {res.notes.map((n) => (
            <Note key={n} tone="warn">
              {n}
            </Note>
          ))}
          <pre className="mt-3 max-h-60 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-ft-mist/60 dark:bg-white/5 p-3 font-mono text-[12.5px]">{res.output.slice(0, 100_000)}</pre>
        </Card>
      )}
      {effect.length > 0 && (
        <Card title="Effect on compressed size">
          <DataTable
            rows={effect}
            rowKey={(e) => e.algo}
            cols={[
              { key: 'a', label: 'Algorithm (default level)', value: (e) => algoInfo(e.algo).name },
              { key: 'b', label: 'Original, compressed', num: true, value: (e) => e.before, render: (e) => fmtBytes(e.before) },
              { key: 'c', label: 'Minified, compressed', num: true, value: (e) => e.after, render: (e) => fmtBytes(e.after) },
              { key: 'd', label: 'Extra saving', num: true, value: (e) => 1 - e.after / e.before, render: (e) => `${((1 - e.after / Math.max(1, e.before)) * 100).toFixed(1)}%` },
            ]}
          />
          <p className="mt-2 text-[12px] text-gray-500">Minifying saves much less after compression than before it, because compressors already shrink whitespace well.</p>
        </Card>
      )}
      {red && (
        <Card title="Redundancy">
          <div className="mb-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Lines" value={red.lines.toLocaleString('en-US')} />
            <Stat label="Distinct lines" value={red.distinctLines.toLocaleString('en-US')} />
            <Stat label="Repeated-line bytes" value={fmtBytes(red.duplicateLineBytes)} />
            <Stat label="Repeated 16-byte windows" value={`${(red.repeatedWindows * 100).toFixed(0)}%`} />
          </div>
          {red.advice.map((a) => (
            <p key={a} className="text-[13.5px] text-gray-600 dark:text-gray-300">
              • {a}
            </p>
          ))}
          <div className="mt-3 grid gap-4 lg:grid-cols-2">
            {red.topLines.length > 0 && (
              <div>
                <p className="mb-1 text-[13px] font-medium">Most repeated lines</p>
                <ul className="space-y-1 text-[12.5px]">
                  {red.topLines.map((l) => (
                    <li key={l.line} className="flex gap-2">
                      <span className="w-10 shrink-0 tabular-nums text-gray-500">{l.count}×</span>
                      <code className="truncate">{l.line || '(empty)'}</code>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {red.topSubstrings.length > 0 && (
              <div>
                <p className="mb-1 text-[13px] font-medium">Frequent fragments</p>
                <ul className="space-y-1 text-[12.5px]">
                  {red.topSubstrings.map((l) => (
                    <li key={l.text} className="flex gap-2">
                      <span className="w-10 shrink-0 tabular-nums text-gray-500">{l.count}×</span>
                      <code className="truncate whitespace-pre">{JSON.stringify(l.text).slice(1, -1)}</code>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </Card>
      )}
      {!text && !sourceEmpty(s.src) && <Empty>This input is binary; optimization works on text.</Empty>}
    </Surface>
  );

  return (
    <Shell
      panel={panel}
      canvas={canvas}
      toolbar={<><InputButtons src={s.src} setSrc={s.setSrc} onNote={s.note} /><StopButton busy={job.busy} onStop={job.stop} /></>}
      actions={
        <>
          {res && (
            <button type="button" className={toolbarSecondary} onClick={() => saveBytes(res.output, sourceName(s.src).replace(/(\.[a-z0-9]+)?$/i, (m) => `.min${m || '.txt'}`), 'text/plain;charset=utf-8')}>
              <Download className="w-4 h-4" /> Download
            </button>
          )}
          <button type="button" className={toolbarPrimary} onClick={run} disabled={job.busy || !text}>
            <Play className="w-4 h-4" /> Minify
          </button>
        </>
      }
      footer="Minifying saves bytes before compression; the saving is shown separately."
    />
  );
};

/* ---------------- Dictionary ---------------- */

export const DictionaryWs = () => {
  const s = useStudio();
  const [split, setSplit] = useKept<'lines' | 'blank-line' | 'json-array' | 'files'>('di-split', 'lines');
  const [files, setFiles] = useState<{ name: string; bytes: Uint8Array }[]>([]);
  const [size, setSize] = useKept('di-size', 16384);
  const [dict, setDict] = useKept<{ name: string; bytes: Uint8Array } | null>('di-dict', null);
  const [algos, setAlgos] = useKept<DictAlgo[]>('di-algos', DICT_ALGOS);
  const [rows, setRows] = useState<DictBenchRow[]>([]);
  const job = useJob();
  const text = sourceText(s.src);

  const { samples, err } = useMemo(() => {
    try {
      if (split === 'files') return { samples: files.map((f) => f.bytes), err: '' };
      return { samples: text ? splitSamples(text, split).slice(0, 100_000) : [], err: '' };
    } catch (e) {
      return { samples: [] as Uint8Array[], err: (e as Error).message };
    }
  }, [text, split, files]);

  const train = async () => {
    const d = await job.run('dictTrain', [samples, size]);
    if (d) {
      setDict({ name: 'trained.dict', bytes: d });
      setRows([]);
    }
  };
  const bench = async () => {
    if (!dict) return;
    const r = await job.run('dictBench', [samples.slice(0, 2000), dict.bytes, algos, {}]);
    if (r) setRows(r);
  };
  const info = dict ? dictInfo(dict.bytes) : null;

  const panel = (
    <>
      <PanelSection title="Samples" hint="Dictionaries help when many small, similar messages are compressed one by one.">
        <Choice
          value={split}
          cols={2}
          onChange={setSplit}
          options={[
            { value: 'lines', label: 'One per line' },
            { value: 'blank-line', label: 'Blank-line separated' },
            { value: 'json-array', label: 'JSON array items' },
            { value: 'files', label: 'Separate files' },
          ]}
        />
        {split === 'files' && (
          <label className={cn(smallButton, 'mt-2 cursor-pointer')}>
            <Upload className="w-4 h-4" /> Add sample files
            <input type="file" multiple className="sr-only" onChange={async (e) => { const fs = Array.from(e.target.files ?? []); e.target.value = ''; const p = await Promise.all(fs.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }))); setFiles((x) => [...x, ...p]); }} />
          </label>
        )}
        <p className="mt-1.5 text-[12.5px] text-gray-500">{samples.length.toLocaleString('en-US')} samples{samples.length ? `, ${fmtBytes(samples.reduce((n, x) => n + x.length, 0))}` : ''}.</p>
      </PanelSection>
      <PanelSection title="Train">
        <Select id="di-size" label="Dictionary size" value={String(size)} onChange={(v) => setSize(Number(v))} options={[1024, 2048, 4096, 8192, 16384, 32768, 65536, 112640].map((n) => ({ value: String(n), label: fmtBytes(n) }))} />
        <button type="button" className={smallButton} onClick={train} disabled={samples.length < 2 || job.busy}>
          Train from samples
        </button>
        <p className="mt-2 text-[12px] text-gray-500">Builds a raw-content dictionary of the fragments shared by most samples. It works with Zstandard and with zlib / raw Deflate preset dictionaries.</p>
      </PanelSection>
      <PanelSection title="Or import">
        <label className={cn(smallButton, 'cursor-pointer')}>
          <Upload className="w-4 h-4" /> Import a dictionary
          <input type="file" className="sr-only" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) { setDict({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }); setRows([]); } }} />
        </label>
        <p className="mt-2 text-[12px] text-gray-500">Dictionaries from <code>zstd --train</code> are used as they are; their ID is shown.</p>
      </PanelSection>
      <PanelSection title="Test with">
        {DICT_ALGOS.map((a) => (
          <label key={a} className="mr-4 inline-flex items-center gap-2 py-1 text-[14px]">
            <input type="checkbox" className="h-4 w-4 accent-[#7c3aed]" checked={algos.includes(a)} onChange={(e) => setAlgos(e.target.checked ? [...algos, a] : algos.filter((x) => x !== a))} />
            {algoInfo(a).name}
          </label>
        ))}
      </PanelSection>
    </>
  );

  const canvas = (
    <Surface>
      {split !== 'files' ? (
        <Card>
          <InputArea src={s.src} setSrc={s.setSrc} label="Samples" className="h-40" id="di-in" placeholder="Paste many small messages, one per line (or a JSON array), or pick the log sample." />
        </Card>
      ) : (
        <Card title={`${files.length} sample files`}>{files.length ? <p className="text-[13px] text-gray-500">{files.slice(0, 20).map((f) => f.name).join(', ')}{files.length > 20 ? '…' : ''}</p> : <Empty>Add sample files in the panel.</Empty>}</Card>
      )}
      <ErrorBox>{err || job.error}</ErrorBox>
      {dict && info && (
        <Card
          title="Dictionary"
          action={
            <span className="flex flex-wrap gap-2">
              <button type="button" className={smallButton} onClick={() => saveBytes(dict.bytes, dict.name.endsWith('.dict') ? dict.name : `${dict.name}.dict`)}>
                <Download className="w-4 h-4" /> Export
              </button>
              <button
                type="button"
                className={smallButton}
                onClick={() => {
                  const o = keptGet<AlgoOpts>('pk-opts') ?? defaultAlgoOpts();
                  keptSet('pk-opts', { ...o, algo: o.algo === 'zstd' || o.algo === 'zlib' || o.algo === 'deflate' ? o.algo : 'zstd', dict });
                  s.go('compress');
                }}
              >
                Use in Compress
              </button>
            </span>
          }
        >
          <FileCard name={dict.name} size={info.size} detail={info.kind === 'zstd' ? 'Zstandard dictionary format' : 'raw content'} />
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Stat label="Zstandard dictionary ID" value={info.zstdId || 'none (raw content)'} />
            <Stat label="zlib dictionary ID (Adler-32)" value={info.zlibId} />
            <Stat label="Size" value={fmtBytes(info.size)} />
          </div>
          <Note tone="warn">Whoever unpacks the data needs exactly this dictionary. A raw-content Zstandard dictionary has no ID, so a wrong one cannot be detected: keep it versioned with your data.</Note>
        </Card>
      )}
      {rows.length > 0 && (
        <Card title="With and without the dictionary">
          <DataTable
            rows={rows}
            rowKey={(r) => r.algo}
            cols={[
              { key: 'a', label: 'Algorithm', value: (r) => `${algoInfo(r.algo).name} ${r.level}` },
              { key: 'n', label: 'Samples', num: true, value: (r) => r.samples },
              { key: 'o', label: 'Original', num: true, value: (r) => r.original, render: (r) => fmtBytes(r.original) },
              { key: 'w', label: 'Without', num: true, value: (r) => r.without, render: (r) => (r.error ? '—' : fmtBytes(r.without)) },
              { key: 'd', label: 'With', num: true, value: (r) => r.with, render: (r) => (r.error ? '—' : fmtBytes(r.with)) },
              { key: 'i', label: 'Improvement', num: true, value: (r) => r.improvement, render: (r) => (r.error ? <span className="text-red-600">{r.error}</span> : <span className={r.improvement > 0 ? 'text-ft-purple font-semibold' : ''}>{r.improvement.toFixed(1)}%</span>) },
              { key: 't', label: 'Time with / without', num: true, value: (r) => r.msWith, render: (r) => `${fmtMs(r.msWith)} / ${fmtMs(r.msWithout)}` },
              { key: 'r', label: 'Round trip', value: (r) => (r.roundTrip ? 1 : 0), render: (r) => (r.roundTrip ? <Pill tone="green">exact</Pill> : <Pill tone="red">mismatch</Pill>) },
            ]}
          />
          <p className="mt-2 text-[12px] text-gray-500">Each sample is compressed on its own, as small API messages are. Test with samples that were not used for training to avoid an optimistic result.</p>
        </Card>
      )}
      {!dict && <Empty>Train a dictionary from your samples, or import one.</Empty>}
    </Surface>
  );

  return (
    <Shell
      panel={panel}
      canvas={canvas}
      toolbar={<><InputButtons src={s.src} setSrc={s.setSrc} onNote={s.note} /><StopButton busy={job.busy} onStop={job.stop} /></>}
      actions={
        <button type="button" className={toolbarPrimary} onClick={bench} disabled={!dict || samples.length < 1 || job.busy || !algos.length}>
          <Play className="w-4 h-4" /> Test dictionary
        </button>
      }
      footer="Dictionaries are trained and tested on your device."
    />
  );
};

/* ---------------- Code ---------------- */

export const CodeWs = () => {
  const s = useStudio();
  const [lang, setLang] = useKept<Lang>('cg-lang', 'node');
  const [task, setTask] = useKept<Task>('cg-task', 'compress');
  const [algo, setAlgo] = useKept<AlgoId>('cg-algo', (keptGet<AlgoOpts>('pk-opts')?.algo as AlgoId) ?? 'gzip');
  const [level, setLevel] = useKept('cg-level', 6);
  const info = algoInfo(algo);
  const lv = info.level ? Math.min(Math.max(level, info.level.min), info.level.max) : undefined;
  const sn = snippet(lang, task, algo, lv);
  const ext = LANGS.find((l) => l.id === lang)!.ext;

  const panel = (
    <>
      <PanelSection title="Language">
        <Select id="cg-lang" value={lang} onChange={setLang} options={LANGS.map((l) => ({ value: l.id, label: l.name }))} />
      </PanelSection>
      <PanelSection title="Task">
        <Select id="cg-task" value={task} onChange={setTask} options={TASKS.map((t) => ({ value: t.id, label: t.name }))} />
      </PanelSection>
      {task !== 'checksum' && (
        <PanelSection title="Algorithm">
          <Select id="cg-algo" value={algo} onChange={setAlgo} options={ALGORITHMS.map((a) => ({ value: a.id, label: `${a.name}${supported(lang, a.id) ? '' : ' (no snippet)'}` }))} />
          {info.level && task !== 'decompress' && task !== 'base64-decompress' && <Num id="cg-level" label="Level" value={lv!} min={info.level.min} max={info.level.max} onChange={setLevel} />}
        </PanelSection>
      )}
    </>
  );

  const canvas = (
    <Surface>
      {sn ? (
        <Card title={`${LANGS.find((l) => l.id === lang)?.name} · ${TASKS.find((t) => t.id === task)?.name}${task !== 'checksum' ? ` · ${info.name}` : ''}`} action={<span className="flex gap-2"><CopyAction text={sn.code} primary={false} /><button type="button" className={smallButton} onClick={() => saveBytes(sn.code, `snippet.${ext}`, 'text/plain;charset=utf-8')}><Download className="w-4 h-4" /> Download</button></span>}>
          {sn.install && (
            <p className="mb-2 text-[13px]">
              <span className="font-medium">Install:</span> <code className="rounded bg-ft-mist px-1.5 py-0.5 dark:bg-white/10">{sn.install}</code>
            </p>
          )}
          <pre className="overflow-auto rounded-lg bg-[#0f0f14] p-4 font-mono text-[12.5px] leading-relaxed text-gray-100">{sn.code}</pre>
          {sn.note && <p className="mt-2 text-[12.5px] text-gray-500">{sn.note}</p>}
        </Card>
      ) : (
        <Card title="No snippet">
          <p className="text-[14px] text-gray-600 dark:text-gray-300">{unsupportedReason(lang, algo)}</p>
        </Card>
      )}
      <Card title={`What ${LANGS.find((l) => l.id === lang)?.name} snippets cover`}>
        <div className="flex flex-wrap gap-2">
          {ALGORITHMS.map((a) => (
            <Pill key={a.id} tone={supported(lang, a.id) ? 'green' : 'gray'}>
              {a.name}
            </Pill>
          ))}
        </div>
        <p className="mt-2 text-[12px] text-gray-500">Snippets produce the same formats as this studio (LZ4 frames, raw Snappy blocks, “LZMA alone”, zlib for HTTP deflate), so data moves between them.</p>
      </Card>
    </Surface>
  );

  return <Shell panel={panel} canvas={canvas} footer={s.src.kind === 'file' ? `Your input: ${sourceName(s.src)}` : 'Snippets are generated locally.'} />;
};

/* ---------------- Saved ---------------- */

export const SavedWs = () => {
  const s = useStudio();
  const [st, setSt] = useState<PackState>(() => s.store.load());
  const [projects, setProjects] = useState<Awaited<ReturnType<typeof listProjects>>>([]);
  const [err, setErr] = useState('');
  const refresh = () => setSt(s.store.load());
  const loadProjects = () => listProjects().then(setProjects, () => setProjects([]));
  useEffect(() => {
    void loadProjects();
  }, []);

  const saveCurrentPreset = () => {
    const o = keptGet<AlgoOpts>('pk-opts') ?? defaultAlgoOpts();
    const n = window.prompt('Name for this preset', `${algoInfo(o.algo).name} ${o.level[o.algo] ?? ''}`.trim());
    if (!n) return;
    s.store.addPreset(n, { algo: o.algo, level: o.level[o.algo] ?? 0, window: o.window, memLevel: o.memLevel, strategy: o.strategy, lzFormat: o.lzFormat, encoding: keptGet<string>('pk-enc') ?? 'base64' });
    refresh();
  };

  const applyPreset = (p: PackState['presets'][number]) => {
    const o = keptGet<AlgoOpts>('pk-opts') ?? defaultAlgoOpts();
    const algo = (ALGORITHMS.find((a) => a.id === p.settings.algo)?.id ?? o.algo) as AlgoId;
    keptSet('pk-opts', { ...o, algo, level: { ...o.level, [algo]: Number(p.settings.level) || o.level[algo] }, window: Number(p.settings.window) || o.window, memLevel: Number(p.settings.memLevel) || o.memLevel, strategy: (p.settings.strategy as AlgoOpts['strategy']) || o.strategy, lzFormat: (p.settings.lzFormat as AlgoOpts['lzFormat']) || o.lzFormat });
    if (typeof p.settings.encoding === 'string') keptSet('pk-enc', p.settings.encoding);
    s.go('compress');
  };

  const saveProjectWithData = async () => {
    if (sourceEmpty(s.src)) return setErr('There is no input to save.');
    if (!window.confirm(`Save “${sourceName(s.src)}” (${fmtBytes(sourceBytes(s.src).length)}) in this browser? The data stays on this device until you delete it.`)) return;
    const n = window.prompt('Project name', sourceName(s.src));
    if (!n) return;
    try {
      await saveProject({ name: n, settings: { workspace: s.ws }, files: [{ name: sourceName(s.src), bytes: sourceBytes(s.src) }] });
      setErr('');
      void loadProjects();
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const panel = (
    <>
      <PanelSection title="Privacy">
        <p className="text-[13px] text-gray-600 dark:text-gray-300">Presets, pipelines and history store settings and sizes only, in this browser. Your data is saved only in projects, and only when you choose “Save input as project”.</p>
        <Toggle label="Keep a history of operations" checked={st.keepHistory} onChange={(v) => setSt(s.store.setKeepHistory(v))} hint="Algorithm, level, sizes and time. Never the data." />
      </PanelSection>
      <PanelSection title="Settings file">
        <div className="flex flex-wrap gap-2">
          <button type="button" className={smallButton} onClick={() => saveBytes(s.store.exportSettings(), 'compression-settings.json', 'application/json')}>
            <Download className="w-4 h-4" /> Export
          </button>
          <label className={cn(smallButton, 'cursor-pointer')}>
            <Upload className="w-4 h-4" /> Import
            <input
              type="file"
              accept=".json,application/json"
              className="sr-only"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                try {
                  const r = s.store.importSettings(await f.text());
                  s.note(`Imported ${r.presets} presets, ${r.pipelines} pipelines, ${r.bench} benchmark settings.`);
                  setErr('');
                  refresh();
                } catch (x) {
                  setErr((x as Error).message);
                }
              }}
            />
          </label>
        </div>
      </PanelSection>
      <PanelSection title="Clear">
        <button
          type="button"
          className={cn(smallButton, 'border-red-200 text-red-700 hover:border-red-600 dark:text-red-300')}
          onClick={async () => {
            if (!window.confirm('Delete all presets, pipelines, benchmark settings, history and saved projects from this browser?')) return;
            setSt(s.store.clearAll());
            await clearProjects().catch(() => undefined);
            void loadProjects();
          }}
        >
          <Trash2 className="w-4 h-4" /> Clear everything
        </button>
      </PanelSection>
    </>
  );

  const list = <T extends { id: string; name: string; created: number }>(title: string, items: T[], kind: 'presets' | 'pipelines' | 'bench', onOpen: ((x: T) => void) | null, detail: (x: T) => string, action?: React.ReactNode) => (
    <Card title={`${title} (${items.length})`} action={action}>
      {!items.length ? (
        <p className="text-[13px] text-gray-500">None yet.</p>
      ) : (
        <ul className="divide-y divide-gray-100 dark:divide-white/5">
          {items.map((x) => (
            <li key={x.id} className="flex items-center gap-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14px] font-medium">{x.name}</p>
                <p className="truncate text-[12px] text-gray-500">{detail(x)}</p>
              </div>
              {onOpen && (
                <button type="button" className="text-[13px] font-medium text-ft-purple" onClick={() => onOpen(x)}>
                  Use
                </button>
              )}
              <button type="button" aria-label={`Delete ${x.name}`} className="text-gray-400 hover:text-red-600" onClick={() => setSt(s.store.remove(kind, x.id))}>
                <Trash2 className="w-4 h-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );

  const canvas = (
    <Surface>
      <ErrorBox>{err}</ErrorBox>
      {list('Presets', st.presets, 'presets', applyPreset, (p) => Object.entries(p.settings).map(([k, v]) => `${k}: ${v}`).join(' · '), <button type="button" className={smallButton} onClick={saveCurrentPreset}>Save current Compress settings</button>)}
      {list('Pipelines', st.pipelines, 'pipelines', (p) => (keptSet('pl-stages', p.stages), s.go('pipeline')), (p) => `${p.stages.length} stages`)}
      {list('Benchmark settings', st.bench, 'bench', null, (b) => `${b.configs.map((c) => `${c.algo}${c.level !== undefined ? ` ${c.level}` : ''}`).join(', ')} · ${b.iterations} runs`)}
      <Card
        title={`Projects with data (${projects.length})`}
        action={
          <button type="button" className={smallButton} onClick={saveProjectWithData}>
            Save input as project
          </button>
        }
      >
        {!projects.length ? (
          <p className="text-[13px] text-gray-500">None. Projects keep a copy of your input in this browser (IndexedDB), only when you save one.</p>
        ) : (
          <ul className="divide-y divide-gray-100 dark:divide-white/5">
            {projects.map((p) => (
              <li key={p.id} className="flex items-center gap-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14px] font-medium">{p.name}</p>
                  <p className="text-[12px] text-gray-500">
                    {new Date(p.created).toLocaleString()} · {fmtBytes((p as { size?: number }).size ?? 0)}
                  </p>
                </div>
                <button
                  type="button"
                  className="text-[13px] font-medium text-ft-purple"
                  onClick={async () => {
                    const full = await loadProject(p.id);
                    const f = full?.files[0];
                    if (f) s.setSrc({ kind: 'file', name: f.name, bytes: f.bytes });
                    const ws = full?.settings.workspace;
                    if (typeof ws === 'string') s.go(ws as never);
                  }}
                >
                  Open
                </button>
                <button type="button" aria-label={`Delete ${p.name}`} className="text-gray-400 hover:text-red-600" onClick={async () => (await deleteProject(p.id), loadProjects())}>
                  <Trash2 className="w-4 h-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title={`History (${st.history.length})`} action={st.history.length ? <button type="button" className={smallButton} onClick={() => setSt(s.store.update((x) => void (x.history = [])))}>Clear history</button> : null}>
        {!st.history.length ? (
          <p className="text-[13px] text-gray-500">{st.keepHistory ? 'Downloads and benchmarks appear here (sizes and settings only).' : 'History is off.'}</p>
        ) : (
          <DataTable
            rows={st.history}
            rowKey={(h) => h.id}
            cols={[
              { key: 'w', label: 'When', value: (h) => h.when, render: (h) => new Date(h.when).toLocaleString() },
              { key: 'o', label: 'Operation', value: (h) => h.op },
              { key: 'd', label: 'Detail', value: (h) => h.detail },
              { key: 'i', label: 'In', num: true, value: (h) => h.inputBytes, render: (h) => fmtBytes(h.inputBytes) },
              { key: 'u', label: 'Out', num: true, value: (h) => h.outputBytes, render: (h) => (h.outputBytes ? fmtBytes(h.outputBytes) : '') },
              { key: 't', label: 'Time', num: true, value: (h) => h.ms, render: (h) => fmtMs(h.ms) },
            ]}
          />
        )}
      </Card>
    </Surface>
  );

  return <Shell panel={panel} canvas={canvas} footer="Stored in this browser only. Nothing is sent anywhere." />;
};
