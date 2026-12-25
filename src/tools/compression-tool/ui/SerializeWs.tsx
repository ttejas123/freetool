'use client';
/* Serialization comparator and pipeline builder. */
import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Download, Play, Plus, Save, Trash2, Upload } from 'lucide-react';
import { PanelSection, toolbarPrimary, toolbarSecondary } from '@/components/tools/Editor';
import { Note, Toggle, smallButton } from '@/components/tools/PanelControls';
import { cn } from '@/lib/utils';
import { ALGORITHMS, algoInfo, compress, type AlgoId } from '@/lib/pack/codecs';
import { ENCODINGS } from '@/lib/pack/encodings';
import { HASHES } from '@/lib/pack/hash';
import { MINIFIERS } from '@/lib/pack/minify';
import { SERIAL_FORMATS, type SerialFormat, type SerialResult } from '@/lib/pack/serialize';
import { PIPELINE_PRESETS, STAGE_OPS, exportPipeline, importPipeline, stageName, type Stage } from '@/lib/pack/pipeline';
import { environment, type PackReport } from '@/lib/pack/report';
import { Shell, useStudio } from './shell';
import { ExportButtons } from './BenchmarkWs';
import { Card, DataTable, Empty, ErrorBox, InputArea, InputButtons, Pill, StopButton, Surface, areaClass, fmtBytes, fmtMs, saveBytes, sourceBytes, sourceEmpty, sourceText, useJob, useKept } from './kit';

const SAMPLE_PROTO = `syntax = "proto3";

message User {
  int64 id = 1;
  string name = 2;
  string email = 3;
  bool active = 4;
  string city = 5;
  double score = 6;
  repeated string tags = 7;
  string createdAt = 8;
}

message Page {
  int32 page = 1;
  int32 total = 2;
  repeated User users = 3;
}`;

const SAMPLE_AVRO = JSON.stringify(
  {
    type: 'record',
    name: 'Page',
    fields: [
      { name: 'page', type: 'int' },
      { name: 'total', type: 'int' },
      {
        name: 'users',
        type: {
          type: 'array',
          items: {
            type: 'record',
            name: 'User',
            fields: [
              { name: 'id', type: 'long' },
              { name: 'name', type: 'string' },
              { name: 'email', type: 'string' },
              { name: 'active', type: 'boolean' },
              { name: 'city', type: 'string' },
              { name: 'score', type: 'double' },
              { name: 'tags', type: { type: 'array', items: 'string' } },
              { name: 'createdAt', type: 'string' },
            ],
          },
        },
      },
    ],
  },
  null,
  2,
);

type Combo = { format: SerialFormat; algo: AlgoId; bytes: number };

export const SerializeWs = () => {
  const s = useStudio();
  const [formats, setFormats] = useKept<SerialFormat[]>('se-formats', ['json', 'json-min', 'msgpack', 'cbor', 'bson', 'arrow']);
  const [proto, setProto] = useKept('se-proto', '');
  const [protoType, setProtoType] = useKept('se-ptype', '');
  const [avro, setAvro] = useKept('se-avro', '');
  const [combine, setCombine] = useKept<AlgoId[]>('se-combine', ['gzip', 'brotli', 'zstd']);
  const [res, setRes] = useKept<{ results: SerialResult[]; inputNotes: string[] } | null>('se-res', null);
  const [combos, setCombos] = useKept<Combo[]>('se-combos', []);
  const job = useJob();
  const text = sourceText(s.src);

  const run = async () => {
    if (text === null) return job.setError('The serialization comparison needs JSON text.');
    const want = formats.filter((f) => (f !== 'protobuf' || proto.trim()) && (f !== 'avro' || avro.trim()));
    const r = await job.run('serialize', [text, { formats: want, protoSchema: proto, protoType, avroSchema: avro, iterations: 5, keepOutput: true }]);
    if (!r) return;
    setRes(r);
    const cs: Combo[] = [];
    for (const x of r.results) {
      if (!x.output) continue;
      for (const a of combine) cs.push({ format: x.format, algo: a, bytes: (await compress(a, x.output, { level: algoInfo(a).level?.def })).length });
    }
    setCombos(cs);
  };

  const name = (f: SerialFormat) => SERIAL_FORMATS.find((x) => x.id === f)!.name;
  const base = res?.results.find((r) => r.format === 'json')?.bytes ?? 0;

  const report = (): PackReport => ({
    title: 'Serialization comparison',
    kind: 'Serialization comparison',
    when: new Date().toISOString(),
    settings: [['Input', `${fmtBytes(text?.length ?? 0)} of JSON`], ['Timed runs', '5 per format (median shown)'], ...environment()],
    tables: [
      { title: 'Formats', head: ['Format', 'Bytes', 'vs JSON %', 'Serialize median ms', 'Deserialize median ms', 'Exact round trip', 'Differences', 'Notes', 'Error'], rows: (res?.results ?? []).map((r) => [name(r.format), r.bytes, base ? +((r.bytes / base) * 100).toFixed(1) : '', +r.serialize.median.toFixed(3), +r.deserialize.median.toFixed(3), r.error ? '' : r.exact ? 'yes' : 'no', r.differences.map((d) => `${d.path}: ${d.kind}`).join('; '), r.notes.join('; '), r.error ?? '']) },
      { title: 'Format + compression', head: ['Format', 'Algorithm', 'Bytes'], rows: combos.map((c) => [name(c.format), algoInfo(c.algo).name, c.bytes]) },
    ],
    notes: res?.inputNotes ?? [],
  });

  const panel = (
    <>
      <PanelSection title="Formats">
        {SERIAL_FORMATS.map((f) => (
          <label key={f.id} className="flex items-start gap-2 py-1.5">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#7c3aed]" checked={formats.includes(f.id)} onChange={(e) => setFormats(e.target.checked ? [...formats, f.id] : formats.filter((x) => x !== f.id))} />
            <span>
              <span className="block text-[14px] font-medium text-ft-ink dark:text-white">{f.name}</span>
              <span className="block text-[12px] text-gray-500">{f.note}</span>
            </span>
          </label>
        ))}
      </PanelSection>
      {formats.includes('protobuf') && (
        <PanelSection title="Protobuf schema">
          <textarea aria-label=".proto schema" value={proto} onChange={(e) => setProto(e.target.value)} rows={8} className={areaClass} placeholder={'syntax = "proto3";\nmessage Item { … }'} />
          <input aria-label="Message name" value={protoType} onChange={(e) => setProtoType(e.target.value)} placeholder="Message name (blank: the last one)" className="mt-2 w-full h-9 rounded-lg border-[1.5px] border-gray-200 dark:border-white/15 bg-white dark:bg-white/5 px-3 text-sm" />
          <button type="button" className={cn(smallButton, 'mt-2')} onClick={() => (setProto(SAMPLE_PROTO), setProtoType('Page'))}>
            Schema for the JSON sample
          </button>
        </PanelSection>
      )}
      {formats.includes('avro') && (
        <PanelSection title="Avro schema">
          <textarea aria-label="Avro schema" value={avro} onChange={(e) => setAvro(e.target.value)} rows={8} className={areaClass} placeholder='{"type":"record","name":"Item","fields":[…]}' />
          <button type="button" className={cn(smallButton, 'mt-2')} onClick={() => setAvro(SAMPLE_AVRO)}>
            Schema for the JSON sample
          </button>
        </PanelSection>
      )}
      <PanelSection title="Then compress with">
        <div className="grid grid-cols-2 gap-x-3">
          {ALGORITHMS.filter((a) => a.kind !== 'string').map((a) => (
            <label key={a.id} className="flex items-center gap-2 py-1 text-[14px]">
              <input type="checkbox" className="h-4 w-4 accent-[#7c3aed]" checked={combine.includes(a.id)} onChange={(e) => setCombine(e.target.checked ? [...combine, a.id] : combine.filter((x) => x !== a.id))} />
              {a.name}
            </label>
          ))}
        </div>
      </PanelSection>
      <PanelSection>
        <Note>Values are never changed silently: every difference a format introduces (dropped fields, nulls, rounded numbers, wrapped lists) is listed by path.</Note>
      </PanelSection>
    </>
  );

  const comboBest = combos.length ? Math.min(...combos.map((c) => c.bytes)) : 0;
  const canvas = (
    <Surface>
      <Card>
        <InputArea src={s.src} setSrc={s.setSrc} label="JSON data" className="h-40" id="se-in" placeholder='Paste JSON, e.g. [{"id":1,"name":"Ada"}], or pick the JSON sample.' />
      </Card>
      <ErrorBox>{job.error}</ErrorBox>
      {res?.inputNotes.length ? <Note tone="warn">{res.inputNotes.join(' · ')}</Note> : null}
      {!res ? (
        <Empty>Paste JSON and press Compare.</Empty>
      ) : (
        <>
          <Card title="Formats" action={<ExportButtons make={report} base="serialization-comparison" />}>
            <DataTable
              rows={res.results}
              rowKey={(r) => r.format}
              initialSort="bytes"
              cols={[
                { key: 'f', label: 'Format', value: (r) => name(r.format), render: (r) => <span className="font-medium">{name(r.format)}</span> },
                { key: 'bytes', label: 'Size', num: true, value: (r) => (r.error ? Infinity : r.bytes), render: (r) => (r.error ? '—' : fmtBytes(r.bytes)) },
                { key: 'pct', label: 'vs JSON', num: true, value: (r) => r.bytes / Math.max(1, base), render: (r) => (r.error || !base ? '—' : `${((r.bytes / base) * 100).toFixed(0)}%`) },
                { key: 'st', label: 'Serialize', num: true, value: (r) => r.serialize.median, render: (r) => (r.error ? '—' : fmtMs(r.serialize.median)) },
                { key: 'dt', label: 'Deserialize', num: true, value: (r) => r.deserialize.median, render: (r) => (r.error ? '—' : fmtMs(r.deserialize.median)) },
                {
                  key: 'rt',
                  label: 'Round trip',
                  value: (r) => (r.error ? 0 : r.exact ? 2 : 1),
                  render: (r) =>
                    r.error ? (
                      <span className="text-[12.5px] text-red-600">{r.error}</span>
                    ) : r.exact ? (
                      <Pill tone="green">exact</Pill>
                    ) : (
                      <details>
                        <summary className="cursor-pointer">
                          <Pill tone="amber">{r.differences.length} differences</Pill>
                        </summary>
                        <ul className="mt-1 max-h-40 overflow-auto text-[12px] text-gray-600 dark:text-gray-300">
                          {r.differences.slice(0, 50).map((d, i) => (
                            <li key={i}>
                              <code>{d.path}</code> {d.kind}
                              {d.from ? `: ${d.from}` : ''}
                              {d.to ? ` → ${d.to}` : ''}
                            </li>
                          ))}
                        </ul>
                      </details>
                    ),
                },
                { key: 'n', label: 'Notes', value: (r) => r.notes.length, render: (r) => (r.notes.length ? <span className="text-[12px] text-gray-500">{r.notes.slice(0, 3).join(' · ')}{r.notes.length > 3 ? ` (+${r.notes.length - 3})` : ''}</span> : '') },
                { key: 'dl', label: '', value: () => 0, render: (r) => (r.output ? <button type="button" aria-label={`Download ${name(r.format)}`} className="text-gray-500 hover:text-ft-ink" onClick={() => saveBytes(r.output!, `data.${r.format === 'json' || r.format === 'json-min' ? 'json' : r.format === 'msgpack' ? 'msgpack' : r.format === 'protobuf' ? 'pb' : r.format === 'arrow' ? 'arrows' : r.format}`)}><Download className="w-4 h-4" /></button> : null) },
              ]}
            />
          </Card>
          {combos.length > 0 && (
            <Card title="Format + compression">
              <DataTable
                rows={combos}
                rowKey={(c) => `${c.format}-${c.algo}`}
                initialSort="b"
                highlight={(c) => c.bytes === comboBest}
                cols={[
                  { key: 'c', label: 'Combination', value: (c) => `${name(c.format)} + ${algoInfo(c.algo).name}` },
                  { key: 'b', label: 'Size', num: true, value: (c) => c.bytes, render: (c) => fmtBytes(c.bytes) },
                  { key: 'p', label: 'vs plain JSON', num: true, value: (c) => c.bytes / Math.max(1, base), render: (c) => (base ? `${((c.bytes / base) * 100).toFixed(1)}%` : '—') },
                ]}
              />
              <p className="mt-2 text-[12px] text-gray-500">Each format compressed at the algorithm&apos;s default level. Binary formats often shrink less than JSON under compression, because JSON&apos;s repeated keys compress so well.</p>
            </Card>
          )}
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
        <button type="button" className={toolbarPrimary} onClick={run} disabled={job.busy || sourceEmpty(s.src)}>
          <Play className="w-4 h-4" /> Compare
        </button>
      }
      footer="Large integers stay exact; every change a format makes is listed."
    />
  );
};

/* ---------------- Pipeline ---------------- */

type RunResult = NonNullable<Awaited<ReturnType<typeof import('@/lib/pack/ops').OPS.pipeline>>>;

const defaultStage = (op: Stage['op']): Stage => {
  switch (op) {
    case 'minify':
      return { op, kind: 'json' };
    case 'normalize':
      return { op };
    case 'serialize':
    case 'deserialize':
      return { op, format: 'msgpack' };
    case 'compress':
      return { op, algo: 'gzip', level: 6 };
    case 'decompress':
      return { op, algo: 'gzip' };
    case 'encode':
    case 'decode':
      return { op, encoding: 'base64' };
    case 'checksum':
      return { op, hash: 'sha256' };
  }
};

const StageEditor = ({ st, onChange }: { st: Stage; onChange: (s: Stage) => void }) => {
  const sel = 'h-8 rounded-lg border border-gray-200 dark:border-white/15 bg-white dark:bg-white/5 px-2 text-[13px]';
  switch (st.op) {
    case 'minify':
      return (
        <select aria-label="Minifier" className={sel} value={st.kind} onChange={(e) => onChange({ ...st, kind: e.target.value as typeof st.kind })}>
          {MINIFIERS.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      );
    case 'serialize':
    case 'deserialize':
      return (
        <select aria-label="Format" className={sel} value={st.format} onChange={(e) => onChange({ ...st, format: e.target.value as 'msgpack' | 'cbor' })}>
          <option value="msgpack">MessagePack</option>
          <option value="cbor">CBOR</option>
        </select>
      );
    case 'compress':
    case 'decompress': {
      const info = algoInfo(st.algo);
      return (
        <span className="flex gap-2">
          <select aria-label="Algorithm" className={sel} value={st.algo} onChange={(e) => onChange(st.op === 'compress' ? { op: 'compress', algo: e.target.value as AlgoId, level: algoInfo(e.target.value as AlgoId).level?.def } : { op: 'decompress', algo: e.target.value as AlgoId })}>
            {ALGORITHMS.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          {st.op === 'compress' && info.level && (
            <select aria-label="Level" className={sel} value={st.level ?? info.level.def} onChange={(e) => onChange({ ...st, level: Number(e.target.value) })}>
              {Array.from({ length: info.level.max - info.level.min + 1 }, (_, i) => info.level!.min + i).map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          )}
        </span>
      );
    }
    case 'encode':
    case 'decode':
      return (
        <select aria-label="Encoding" className={sel} value={st.encoding} onChange={(e) => onChange({ ...st, encoding: e.target.value as typeof st.encoding })}>
          {ENCODINGS.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      );
    case 'checksum':
      return (
        <select aria-label="Checksum" className={sel} value={st.hash} onChange={(e) => onChange({ ...st, hash: e.target.value as typeof st.hash })}>
          {HASHES.map((h) => (
            <option key={h.id} value={h.id}>
              {h.name}
            </option>
          ))}
        </select>
      );
    default:
      return null;
  }
};

export const PipelineWs = () => {
  const s = useStudio();
  const [stages, setStages] = useKept<Stage[]>('pl-stages', PIPELINE_PRESETS[0].stages);
  const [verify, setVerify] = useKept('pl-verify', true);
  const [ran, setRan] = useState<{ r: RunResult; stages: Stage[]; src: unknown } | null>(null);
  const [addOp, setAddOp] = useState<Stage['op']>('compress');
  const [importErr, setImportErr] = useState('');
  const job = useJob();
  // a result is shown only for the stages and input it was made from
  const res = ran && ran.stages === stages && ran.src === s.src ? ran.r : null;

  const run = async () => {
    const r = await job.run('pipeline', [stages, sourceBytes(s.src), verify]);
    if (r) setRan({ r, stages, src: s.src });
  };
  const move = (i: number, d: number) => setStages((x) => {
    const n = [...x];
    const [it] = n.splice(i, 1);
    n.splice(i + d, 0, it);
    return n;
  });
  const out = res?.run.output;
  const outText = useMemo(() => {
    if (!out || !res?.run.steps.at(-1)?.text) return null;
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(out);
    } catch {
      return null;
    }
  }, [out, res]);

  const panel = (
    <>
      <PanelSection title="Presets">
        <div className="space-y-1.5">
          {PIPELINE_PRESETS.map((p) => (
            <button key={p.name} type="button" className="block w-full rounded-lg px-3 py-2 text-left text-[13.5px] hover:bg-ft-mist dark:hover:bg-white/5" onClick={() => setStages(p.stages)}>
              {p.name}
            </button>
          ))}
          {s.store.load().pipelines.map((p) => (
            <button key={p.id} type="button" className="block w-full rounded-lg px-3 py-2 text-left text-[13.5px] hover:bg-ft-mist dark:hover:bg-white/5" onClick={() => setStages(p.stages)}>
              {p.name} <span className="text-gray-400">(saved)</span>
            </button>
          ))}
        </div>
      </PanelSection>
      <PanelSection title="Add a stage">
        <select aria-label="Stage type" value={addOp} onChange={(e) => setAddOp(e.target.value as Stage['op'])} className="w-full h-10 rounded-lg border-[1.5px] border-gray-200 dark:border-white/15 bg-white dark:bg-white/5 px-3 text-sm">
          {STAGE_OPS.map((o) => (
            <option key={o.op} value={o.op}>
              {o.name}
            </option>
          ))}
        </select>
        <p className="mt-1.5 text-[12px] text-gray-500">{STAGE_OPS.find((o) => o.op === addOp)?.note}</p>
        <button type="button" className={cn(smallButton, 'mt-2')} onClick={() => setStages((x) => [...x, defaultStage(addOp)].slice(0, 50))}>
          <Plus className="w-4 h-4" /> Add
        </button>
      </PanelSection>
      <PanelSection title="Check">
        <Toggle label="Verify by running it backwards" checked={verify} onChange={setVerify} hint="Reverses every reversible stage and compares the bytes. One-way stages (minify, normalize) are checked against their output." />
      </PanelSection>
      <PanelSection title="Pipeline file">
        <div className="flex flex-wrap gap-2">
          <button type="button" className={smallButton} onClick={() => saveBytes(exportPipeline(stages), 'pipeline.json', 'application/json')}>
            <Download className="w-4 h-4" /> Export
          </button>
          <button
            type="button"
            className={smallButton}
            onClick={() => {
              const i = document.createElement('input');
              i.type = 'file';
              i.accept = '.json,application/json';
              i.onchange = async () => {
                const f = i.files?.[0];
                if (!f) return;
                try {
                  setStages(importPipeline(await f.text()).stages);
                  setImportErr('');
                } catch (e) {
                  setImportErr((e as Error).message);
                }
              };
              i.click();
            }}
          >
            <Upload className="w-4 h-4" /> Import
          </button>
          <button
            type="button"
            className={smallButton}
            onClick={() => {
              const n = window.prompt('Name for this pipeline', stages.map(stageName).join(' → ').slice(0, 80));
              if (n) {
                s.store.addPipeline(n, stages);
                s.note('Pipeline saved (in Saved).');
              }
            }}
          >
            <Save className="w-4 h-4" /> Save
          </button>
        </div>
        {importErr && <p className="mt-2 text-[12.5px] text-red-600">{importErr}</p>}
        <p className="mt-2 text-[12px] text-gray-500">Pipeline files hold the stages only, never your data.</p>
      </PanelSection>
    </>
  );

  const steps = res?.run.steps ?? [];
  const canvas = (
    <Surface>
      <Card>
        <InputArea src={s.src} setSrc={s.setSrc} label="Pipeline input" className="h-32" id="pl-in" />
      </Card>
      <Card title="Stages">
        {!stages.length ? (
          <Empty>Add a stage from the panel.</Empty>
        ) : (
          <ol className="space-y-2">
            <li className="flex items-center justify-between rounded-xl bg-ft-mist/60 dark:bg-white/[0.04] px-3 py-2 text-[13px]">
              <span className="font-medium">Input</span>
              <span className="tabular-nums text-gray-500">{fmtBytes(sourceBytes(s.src).length)}</span>
            </li>
            {stages.map((st, i) => {
              const r = steps[i];
              const prev = i === 0 ? (res?.run.input ?? 0) : (steps[i - 1]?.size ?? 0);
              return (
                <li key={i} className={cn('rounded-xl border px-3 py-2', r?.error ? 'border-red-300 dark:border-red-500/40' : 'border-gray-200 dark:border-white/10')}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="w-6 text-[12px] text-gray-400 tabular-nums">{i + 1}</span>
                    <span className="text-[14px] font-medium">{STAGE_OPS.find((o) => o.op === st.op)?.name}</span>
                    <StageEditor st={st} onChange={(n) => setStages((x) => x.map((y, j) => (j === i ? n : y)))} />
                    <span className="ml-auto flex items-center gap-1">
                      {r && !r.error && (
                        <span className="mr-2 text-[12.5px] tabular-nums text-gray-500">
                          {fmtBytes(r.size)} {prev ? <span className={r.size <= prev ? 'text-ft-purple' : 'text-amber-600'}>({r.size <= prev ? '−' : '+'}{Math.abs((1 - r.size / prev) * 100).toFixed(1)}%)</span> : null} · {fmtMs(r.ms)}
                        </span>
                      )}
                      <button type="button" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)} className="rounded p-1 text-gray-500 hover:bg-ft-mist disabled:opacity-30 dark:hover:bg-white/10">
                        <ArrowUp className="w-4 h-4" />
                      </button>
                      <button type="button" aria-label="Move down" disabled={i === stages.length - 1} onClick={() => move(i, 1)} className="rounded p-1 text-gray-500 hover:bg-ft-mist disabled:opacity-30 dark:hover:bg-white/10">
                        <ArrowDown className="w-4 h-4" />
                      </button>
                      <button type="button" aria-label="Remove stage" onClick={() => setStages((x) => x.filter((_, j) => j !== i))} className="rounded p-1 text-gray-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </span>
                  </div>
                  {r?.digest && <p className="mt-1 break-all font-mono text-[11.5px] text-gray-500">{r.digest}</p>}
                  {r?.error && <p className="mt-1 text-[12.5px] text-red-600">{r.error}</p>}
                </li>
              );
            })}
          </ol>
        )}
      </Card>
      <ErrorBox>{job.error}</ErrorBox>
      {res && (
        <Card title="Output" action={res.check ? res.check.ok ? <Pill tone="green">reverses exactly</Pill> : <Pill tone="red">does not reverse</Pill> : null}>
          <p className="text-[13px] text-gray-500">
            {fmtBytes(res.run.input)} → {fmtBytes(res.run.output.length)} in {fmtMs(res.run.totalMs)}
            {res.check?.oneWay.length ? ` · checked against the output of ${res.check.oneWay.join(', ')} (one-way)` : ''}
          </p>
          {res.check && !res.check.ok && res.check.failedAt !== undefined && <p className="mt-1 text-[13px] text-red-600">Reverse stage {res.check.failedAt + 1}: {res.check.steps[res.check.failedAt]?.error}</p>}
          {outText !== null ? <pre className="mt-3 max-h-60 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-ft-mist/60 dark:bg-white/5 p-3 font-mono text-[12.5px]">{outText.slice(0, 100_000)}</pre> : null}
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
          <InputButtons src={s.src} setSrc={s.setSrc} onNote={s.note} />
          {out && (
            <button type="button" className={toolbarSecondary} onClick={() => saveBytes(out, outText !== null ? 'pipeline-output.txt' : 'pipeline-output.bin')}>
              <Download className="w-4 h-4" />
              <span className="hidden sm:inline">Download output</span>
            </button>
          )}
          <StopButton busy={job.busy} onStop={job.stop} />
        </>
      }
      actions={
        <button type="button" className={toolbarPrimary} onClick={run} disabled={job.busy || sourceEmpty(s.src) || !stages.length}>
          <Play className="w-4 h-4" /> Run
        </button>
      }
      footer={res ? `${stages.length} stages · ${fmtMs(res.run.totalMs)}` : 'Each stage shows its size and time.'}
    />
  );
};

