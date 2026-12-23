'use client';

/* The side panels: Files, Read, Columns, Clean, Export and Details. */
import { useState } from 'react';
import { ArrowDown, ArrowUp, ClipboardPaste, FileUp, Link2, Loader2, Trash2, TriangleAlert, X } from 'lucide-react';
import { InfoTip, PanelSection } from '@/components/tools/Editor';
import { Choice, Note, Toggle, smallButton } from '@/components/tools/PanelControls';
import { SelectField, fieldClass } from '@/components/tools/Studio';
import { StatTile } from '@/components/tools/TextKit';
import { cn } from '@/lib/utils';
import { READ_ENCODINGS, WRITE_ENCODINGS, type WriteEncoding } from '@/lib/data/encoding';
import { ACCEPT, READABLE, WRITABLE, formatFromName, formatInfo, type FormatId } from '@/lib/data/formats';
import type { DateStyle, Loss, QuoteMode, ReadOptions, WriteOptions } from '@/lib/data/options';
import type { ColumnChoice, Steps } from '@/lib/data/transform';
import type { Exported } from '../worker/protocol';
import type { Datasets, Ds } from './useDatasets';

export const formatBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB` : `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`);

const inputClass = cn(fieldClass, 'h-10 text-sm px-3');
const label = 'block mb-1.5 text-sm text-gray-600 dark:text-gray-400';

const Field = ({ id, title, hint, children }: { id?: string; title: string; hint?: string; children: React.ReactNode }) => (
  <div className="py-2">
    <label htmlFor={id} className={cn(label, 'flex items-center gap-1')}>
      {title}
      {hint && <InfoTip text={hint} label={`About ${title}`} />}
    </label>
    {children}
  </div>
);

/* ---------------- Files ---------------- */

export const FilesPanel = ({ data, onFiles, onText, onUrl, onSample }: { data: Datasets; onFiles: (f: File[]) => void; onText: (text: string) => void; onUrl: (url: string) => Promise<string | undefined>; onSample: () => void }) => {
  const [paste, setPaste] = useState('');
  const [url, setUrl] = useState('');
  const [urlNote, setUrlNote] = useState<string | undefined>();
  const [fetching, setFetching] = useState(false);
  const [clipNote, setClipNote] = useState<string | undefined>();
  return (
    <>
      <PanelSection>
        <label className="flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-gray-300 dark:border-white/20 px-4 py-6 text-center cursor-pointer hover:border-ft-purple hover:bg-ft-lilac/40 transition-colors">
          <FileUp className="w-6 h-6 text-ft-purple" strokeWidth={1.7} />
          <span className="text-[15px] font-semibold text-ft-ink dark:text-white">Choose files</span>
          <span className="text-[13px] text-gray-500 dark:text-gray-400">or drop them on the table</span>
          <input
            type="file"
            multiple
            accept={ACCEPT}
            className="sr-only"
            onChange={(e) => {
              if (e.target.files?.length) onFiles([...e.target.files]);
              e.target.value = '';
            }}
          />
        </label>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            className={smallButton}
            onClick={async () => {
              try {
                const t = await navigator.clipboard.readText();
                if (t.trim()) {
                  onText(t);
                  setClipNote(undefined);
                } else setClipNote('The clipboard has no text.');
              } catch {
                setClipNote('The browser blocked the clipboard. Paste into the box below instead.');
              }
            }}
          >
            <ClipboardPaste className="w-4 h-4" /> Clipboard
          </button>
          <button type="button" className={smallButton} onClick={onSample}>
            Try a sample
          </button>
        </div>
        {clipNote && <p className="mt-2 text-[13px] text-gray-500">{clipNote}</p>}
      </PanelSection>

      {data.list.length > 0 && (
        <PanelSection title="Open files" action={data.list.length > 1 ? <button type="button" onClick={data.clear} className="text-sm font-medium text-gray-500 hover:text-ft-ink dark:hover:text-white">Close all</button> : undefined}>
          <ul className="space-y-1.5">
            {data.list.map((d) => (
              <li key={d.key}>
                <div className={cn('flex items-center gap-2 rounded-xl border px-3 py-2', data.active?.key === d.key ? 'border-ft-purple bg-ft-lilac/60 dark:bg-ft-purple/15' : 'border-gray-200 dark:border-white/10')}>
                  <button type="button" onClick={() => data.setActive(d.key)} className="min-w-0 flex-1 text-left" aria-current={data.active?.key === d.key}>
                    <span className="block truncate text-sm font-semibold text-ft-ink dark:text-white">{d.name}</span>
                    <span className="block truncate text-[12px] text-gray-500 dark:text-gray-400">
                      {d.status === 'loading' ? 'Reading…' : d.status === 'error' ? 'Could not read' : d.source ? `${formatInfo(d.source.format).name} · ${d.source.rows.toLocaleString()} ${d.source.rows === 1 ? 'row' : 'rows'} · ${formatBytes(d.size)}` : formatBytes(d.size)}
                    </span>
                  </button>
                  {d.status === 'loading' && <Loader2 className="w-4 h-4 animate-spin text-gray-400" aria-label="Reading" />}
                  {d.status === 'error' && <TriangleAlert className="w-4 h-4 text-amber-500" aria-label="Could not read" />}
                  <button type="button" onClick={() => data.remove(d.key)} aria-label={`Close ${d.name}`} className="w-7 h-7 shrink-0 grid place-items-center rounded-full text-gray-400 hover:text-ft-ink hover:bg-white dark:hover:bg-white/10 dark:hover:text-white">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </PanelSection>
      )}

      <PanelSection title="Paste data" hint="CSV, TSV, JSON, JSON Lines, XML or YAML. The format is spotted for you; change it under Read.">
        <textarea value={paste} onChange={(e) => setPaste(e.target.value)} rows={5} spellCheck={false} placeholder={'name,city\nAsha,Pune'} aria-label="Paste data" className={cn(fieldClass, 'h-auto py-2.5 font-mono text-[13px] resize-y')} />
        <button
          type="button"
          disabled={!paste.trim()}
          className={cn(smallButton, 'mt-2 w-full')}
          onClick={() => {
            onText(paste);
            setPaste('');
          }}
        >
          Add pasted data
        </button>
      </PanelSection>

      <PanelSection title="From a link" hint="Downloads the file straight into this tab; nothing goes through our servers. The site must allow it (CORS); many do not, and then you need to download the file first.">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setFetching(true);
            setUrlNote(await onUrl(url.trim()));
            setFetching(false);
          }}
          className="flex gap-2"
        >
          <input type="url" required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…/data.csv" aria-label="File link" className={inputClass} />
          <button type="submit" disabled={fetching || !url.trim()} className={cn(smallButton, 'h-10 shrink-0')} aria-label="Get file">
            {fetching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />}
          </button>
        </form>
        {urlNote && (
          <div className="mt-2">
            <Note tone="warn">{urlNote}</Note>
          </div>
        )}
      </PanelSection>
    </>
  );
};

/* ---------------- Read ---------------- */

const DELIMS = [
  { value: '', label: 'Detect' },
  { value: ',', label: 'Comma' },
  { value: ';', label: 'Semicolon' },
  { value: '\t', label: 'Tab' },
  { value: '|', label: 'Pipe' },
];

/** Protobuf needs its .proto schema: pasted or loaded from a file, then a message type. */
const ProtoSection = ({ o, set }: { o: ReadOptions; set: (p: Partial<ReadOptions>) => void }) => {
  const [schema, setSchema] = useState(o.protoSchema ?? '');
  const [types, setTypes] = useState<string[]>([]);
  const [problem, setProblem] = useState('');
  const apply = async (text: string, type?: string) => {
    setSchema(text);
    try {
      const { protoMessages } = await import('@/lib/data/readers/protobuf');
      const list = await protoMessages(text);
      setTypes(list);
      setProblem(list.length ? '' : 'This schema has no message types.');
      const chosen = type && list.includes(type) ? type : list.includes(o.protoType ?? '') ? o.protoType : list[list.length - 1];
      if (list.length) set({ protoSchema: text, protoType: chosen });
    } catch (e) {
      setTypes([]);
      setProblem(e instanceof Error ? e.message : 'This schema could not be read.');
    }
  };
  return (
    <PanelSection title="Schema" hint="Protobuf files hold no field names. Add the .proto file the data was written with. It stays on this device.">
      <textarea value={schema} onChange={(e) => setSchema(e.target.value)} rows={6} spellCheck={false} aria-label=".proto schema" placeholder={'syntax = "proto3";\nmessage Row { int64 id = 1; string name = 2; }'} className={cn(fieldClass, 'w-full h-auto min-h-[132px] p-3 font-mono text-[12px] leading-5')} />
      <div className="mt-2 grid grid-cols-2 gap-2">
        <label className={cn(smallButton, 'cursor-pointer justify-center')}>
          <FileUp className="w-4 h-4" /> Load .proto
          <input
            type="file"
            accept=".proto,text/plain"
            className="sr-only"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f && f.size < 2_000_000) void apply(await f.text());
              else if (f) setProblem('This schema is too large (2 MB at most).');
            }}
          />
        </label>
        <button type="button" className={cn(smallButton, 'justify-center')} disabled={!schema.trim() || schema === o.protoSchema} onClick={() => void apply(schema)}>
          Use schema
        </button>
      </div>
      {problem && <div className="mt-2"><Note tone="error">{problem}</Note></div>}
      {types.length > 0 && (
        <Field id="dc-proto-type" title="Message">
          <SelectField id="dc-proto-type" value={o.protoType ?? types[types.length - 1]} onChange={(v) => set({ protoType: v })} options={types.map((t) => ({ value: t, label: t }))} />
        </Field>
      )}
      <Choice
        label="Messages in the file"
        value={o.protoFraming ?? 'single'}
        onChange={(v) => set({ protoFraming: v })}
        options={[
          { value: 'single', label: 'One', title: 'One message; its list of messages becomes the rows' },
          { value: 'delimited', label: 'Many', title: 'Many messages, each with its length in front (writeDelimitedTo)' },
        ]}
      />
    </PanelSection>
  );
};

export const ReadPanel = ({ ds, onChange }: { ds: Ds; onChange: (o: ReadOptions) => void }) => {
  const o = ds.options;
  const fmt = o.format ?? ds.source?.format ?? formatFromName(ds.name) ?? undefined;
  const set = (p: Partial<ReadOptions>) => onChange({ ...o, ...p });
  const text = fmt === 'csv' || fmt === 'tsv' || fmt === 'json' || fmt === 'jsonl' || fmt === 'xml' || fmt === 'yaml' || fmt === 'fixed' || fmt === 'toml' || fmt === 'sql' || fmt === 'geojson' || fmt === 'gpx' || fmt === 'kml';
  const table = fmt === 'csv' || fmt === 'tsv';
  const sheet = fmt === 'xlsx' || fmt === 'xls' || fmt === 'xlsb' || fmt === 'ods';
  // tables found in a file: text typed like CSV, with a header row to choose
  const found = fmt === 'fixed' || fmt === 'pdf' || fmt === 'docx';
  const typed = text || sheet || found;
  const pick = ds.source?.sheets && ds.source.sheets.length > 1 ? ds.source.sheets : null;
  const pickTitle = fmt === 'pdf' ? 'Pages' : sheet ? 'Sheet' : 'Table';
  const [widths, setWidths] = useState(o.widths ?? '');
  const tree = fmt === 'json' || fmt === 'xml' || fmt === 'yaml';
  const pq = ds.source?.parquet;
  const [nulls, setNulls] = useState(o.nullTokens.filter(Boolean).join(', '));
  const [path, setPath] = useState(o.recordPath);
  const [rowsFrom, setRowsFrom] = useState(o.rowStart ? String(o.rowStart + 1) : '');
  const [rowsTo, setRowsTo] = useState(o.rowEnd ? String(o.rowEnd) : '');
  return (
    <>
      <PanelSection title="Format" hint="Spotted from the file's contents and name. Choose another if it was read wrongly.">
        <SelectField id="dc-in-format" value={o.format ?? ''} onChange={(v) => set({ format: (v || undefined) as FormatId | undefined })} options={[{ value: '', label: ds.source ? `Detected: ${formatInfo(ds.source.format).name}` : 'Detect' }, ...READABLE.map((f) => ({ value: f.id, label: f.name }))]} />
      </PanelSection>

      {pick && (
        <PanelSection title={pickTitle}>
          <SelectField id="dc-sheet" value={o.sheet ?? pick[0]} onChange={(v) => set({ sheet: v })} options={pick.map((s) => ({ value: s, label: s }))} />
        </PanelSection>
      )}

      {fmt === 'protobuf' && <ProtoSection o={o} set={set} />}

      {(fmt === 'pdf' || fmt === 'docx') && (
        <PanelSection>
          <Note tone="warn">Tables in documents are a best guess from where the text sits. Check them against the original. For scans, use the OCR tool first.</Note>
        </PanelSection>
      )}

      {(table || sheet || found) && (
        <PanelSection title="Layout">
          {fmt === 'fixed' && (
            <Field id="dc-widths" title="Column widths" hint="Characters per column, such as 10, 5, 8. Leave empty to find the columns from the blank space shared by every line.">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  set({ widths: widths.trim() });
                }}
                className="flex gap-2"
              >
                <input id="dc-widths" value={widths} onChange={(e) => setWidths(e.target.value)} placeholder={ds.source?.details.find((d) => d.label === 'Column widths')?.value ?? 'Found for you'} className={inputClass} />
                <button type="submit" className={cn(smallButton, 'h-10 shrink-0')} disabled={widths.trim() === (o.widths ?? '')}>
                  Apply
                </button>
              </form>
            </Field>
          )}
          {table && fmt === 'csv' && <Choice label="Separator" value={o.delimiter} onChange={(v) => set({ delimiter: v })} options={DELIMS} cols={3} />}
          {table && (
            <div className="grid grid-cols-2 gap-3">
              <Field id="dc-quote" title="Quote" hint="The character around cells that contain separators or line breaks.">
                <input id="dc-quote" maxLength={1} value={o.quote} onChange={(e) => e.target.value && set({ quote: e.target.value })} className={inputClass} />
              </Field>
              <Field id="dc-escape" title="Escape" hint={'How a quote is written inside a quoted cell. The usual way is two quotes ("").'}>
                <input id="dc-escape" maxLength={1} value={o.escape} onChange={(e) => e.target.value && set({ escape: e.target.value })} className={inputClass} />
              </Field>
            </div>
          )}
          <Toggle label="First row has names" checked={o.header} onChange={(v) => set({ header: v })} hint="Off: columns are called column 1, column 2 and so on." />
          <Field id="dc-skip" title="Skip rows at the top" hint="For files with a title or notes above the table.">
            <input id="dc-skip" type="number" min={0} max={100000} value={o.skipRows} onChange={(e) => set({ skipRows: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} className={inputClass} />
          </Field>
        </PanelSection>
      )}

      {tree && (
        <PanelSection title="Records" hint="Where the rows are in the file, such as data.items or catalog/book. Left empty, the first list of records is used.">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              set({ recordPath: path.trim() });
            }}
            className="flex gap-2"
          >
            <input value={path} onChange={(e) => setPath(e.target.value)} placeholder="Found for you" aria-label="Records path" className={inputClass} />
            <button type="submit" className={cn(smallButton, 'h-10 shrink-0')} disabled={path.trim() === o.recordPath}>
              Apply
            </button>
          </form>
          {ds.source?.details.find((d) => d.label === 'Records at') && <p className="mt-2 text-[13px] text-gray-500">Now reading: {ds.source.details.find((d) => d.label === 'Records at')!.value || 'the whole file'}</p>}
        </PanelSection>
      )}

      {typed && (
        <PanelSection title="Values">
          <Toggle label="Spot numbers and dates" checked={o.types.on} onChange={(v) => set({ types: { ...o.types, on: v } })} hint="A column becomes numbers, yes/no or dates only when every cell fits. Codes with leading zeros stay text. Off: everything stays text." />
          {table && o.types.on && <Toggle label="Comma for decimals" checked={o.types.decimal === ','} onChange={(v) => set({ types: { ...o.types, decimal: v ? ',' : undefined } })} hint="For files where 1,5 means one and a half." />}
          {table && (
            <Field id="dc-nulls" title="Read as empty" hint="Cell texts that mean 'no value', separated by commas, such as NA, null, -. Blank cells are always empty.">
              <input
                id="dc-nulls"
                value={nulls}
                onChange={(e) => setNulls(e.target.value)}
                onBlur={() => {
                  const list = ['', ...nulls.split(',').map((s) => s.trim()).filter(Boolean)];
                  if (list.join('\u0001') !== o.nullTokens.join('\u0001')) set({ nullTokens: list });
                }}
                placeholder="NA, null"
                className={inputClass}
              />
            </Field>
          )}
        </PanelSection>
      )}

      {text && (
        <PanelSection title="Text encoding" hint="Detect works for nearly every file. Pick one if letters such as é or ü look wrong.">
          <SelectField id="dc-enc" value={o.encoding} onChange={(v) => set({ encoding: v })} options={READ_ENCODINGS.map((e) => ({ value: e.value, label: e.value === 'auto' && ds.source?.encoding ? `Detect (${ds.source.encoding})` : e.label }))} />
        </PanelSection>
      )}

      {fmt === 'parquet' && pq && (
        <PanelSection title="Columns to read" hint="Reading fewer columns of a large file is faster and uses less memory.">
          <div className="max-h-64 overflow-y-auto -mx-1 px-1 space-y-0.5">
            {pq.columns.map((c) => {
              const on = !o.columns.length || o.columns.includes(c.name);
              return (
                <label key={c.name} className="flex items-center gap-2.5 py-1.5 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() => {
                      const all = pq.columns.map((x) => x.name);
                      const cur = o.columns.length ? o.columns : all;
                      const next = on ? cur.filter((n) => n !== c.name) : [...cur, c.name];
                      if (next.length) set({ columns: next.length === all.length ? [] : all.filter((n) => next.includes(n)) });
                    }}
                    className="w-4 h-4 accent-ft-purple"
                  />
                  <span className="min-w-0 flex-1 truncate text-ft-ink dark:text-white">{c.name}</span>
                  <span className="shrink-0 text-[12px] text-gray-500">{c.type}</span>
                </label>
              );
            })}
          </div>
        </PanelSection>
      )}

      {fmt === 'parquet' && pq && (
        <PanelSection title="Rows to read" hint={`The file has ${pq.rows.toLocaleString()} rows in ${pq.rowGroups.length} row groups. Only the groups that hold these rows are read.`}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const from = Math.max(1, Math.floor(Number(rowsFrom) || 1));
              const to = rowsTo ? Math.max(from, Math.floor(Number(rowsTo))) : undefined;
              set({ rowStart: from > 1 ? from - 1 : undefined, rowEnd: to && to < pq.rows ? to : undefined });
            }}
          >
            <div className="grid grid-cols-2 gap-3">
              <Field id="dc-from" title="From row">
                <input id="dc-from" type="number" min={1} max={pq.rows} value={rowsFrom} onChange={(e) => setRowsFrom(e.target.value)} placeholder="1" className={inputClass} />
              </Field>
              <Field id="dc-to" title="To row">
                <input id="dc-to" type="number" min={1} max={pq.rows} value={rowsTo} onChange={(e) => setRowsTo(e.target.value)} placeholder={pq.rows.toLocaleString()} className={inputClass} />
              </Field>
            </div>
            <button type="submit" className={cn(smallButton, 'mt-1 w-full')}>
              Read these rows
            </button>
          </form>
        </PanelSection>
      )}
    </>
  );
};

/* ---------------- Columns ---------------- */

export const ColumnsPanel = ({ ds, onSteps }: { ds: Ds; onSteps: (s: Steps) => void }) => {
  const available = ds.result?.available ?? [];
  const [q, setQ] = useState('');
  // the full list in output order: chosen ones first (in their order), then the rest
  const chosen = ds.steps.columns.filter((c) => available.some((a) => a.name === c.name));
  const list: ColumnChoice[] = [...chosen, ...available.filter((a) => !chosen.some((c) => c.name === a.name)).map((a) => ({ name: a.name, label: a.name, keep: true }))];
  const set = (next: ColumnChoice[]) => onSteps({ ...ds.steps, columns: next });
  const update = (i: number, p: Partial<ColumnChoice>) => set(list.map((c, k) => (k === i ? { ...c, ...p } : c)));
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    const next = list.slice();
    [next[i], next[j]] = [next[j], next[i]];
    set(next);
  };
  const kept = list.filter((c) => c.keep).length;
  const shown = list.map((c, i) => ({ c, i })).filter(({ c }) => !q || c.name.toLowerCase().includes(q.toLowerCase()) || c.label.toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <PanelSection
        title={`${kept} of ${list.length} kept`}
        action={
          <span className="flex gap-3 text-sm font-medium">
            <button type="button" className="text-gray-500 hover:text-ft-ink dark:hover:text-white" onClick={() => set(list.map((c) => ({ ...c, keep: true })))}>
              All
            </button>
            <button type="button" className="text-gray-500 hover:text-ft-ink dark:hover:text-white" onClick={() => set(list.map((c) => ({ ...c, keep: false })))}>
              None
            </button>
            {ds.steps.columns.length > 0 && (
              <button type="button" className="text-gray-500 hover:text-ft-ink dark:hover:text-white" onClick={() => set([])}>
                Reset
              </button>
            )}
          </span>
        }
      >
        {list.length > 10 && <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a column" aria-label="Find a column" className={cn(inputClass, 'mb-3')} />}
        <ul className="space-y-1.5">
          {shown.map(({ c, i }) => {
            const type = available.find((a) => a.name === c.name)?.type;
            return (
              <li key={c.name} className={cn('flex items-center gap-2 rounded-xl border border-gray-200 dark:border-white/10 pl-2.5 pr-1 py-1.5', !c.keep && 'opacity-55')}>
                <input type="checkbox" checked={c.keep} onChange={() => update(i, { keep: !c.keep })} aria-label={`Keep ${c.name}`} className="w-4 h-4 shrink-0 accent-ft-purple" />
                <span className="min-w-0 flex-1">
                  <input
                    defaultValue={c.label}
                    key={`${c.name}:${c.label}`}
                    onBlur={(e) => {
                      const v = e.target.value.trim();
                      if (v && v !== c.label) update(i, { label: v });
                      else e.target.value = c.label;
                    }}
                    onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                    aria-label={`Name for ${c.name}`}
                    className="w-full bg-transparent text-sm font-medium text-ft-ink dark:text-white rounded px-1 -mx-1 focus:outline-none focus:ring-2 focus:ring-ft-purple/30"
                  />
                  <span className="block truncate text-[11px] text-gray-500">{c.label !== c.name ? `${c.name} · ${type}` : type}</span>
                </span>
                <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${c.name} up`} className="w-7 h-7 grid place-items-center rounded-md text-gray-400 hover:text-ft-ink hover:bg-ft-mist disabled:opacity-30 dark:hover:bg-white/10 dark:hover:text-white">
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button type="button" onClick={() => move(i, 1)} disabled={i === list.length - 1} aria-label={`Move ${c.name} down`} className="w-7 h-7 grid place-items-center rounded-md text-gray-400 hover:text-ft-ink hover:bg-ft-mist disabled:opacity-30 dark:hover:bg-white/10 dark:hover:text-white">
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
      </PanelSection>
    </>
  );
};

/* ---------------- Clean ---------------- */

export const CleanPanel = ({ ds, onSteps, onUndoEdits }: { ds: Ds; onSteps: (s: Steps) => void; onUndoEdits: () => void }) => {
  const s = ds.steps;
  const set = (p: Partial<Steps>) => onSteps({ ...s, ...p });
  const nested = ds.source?.columns.some((c) => c.nested && c.word === 'object') ?? false;
  const r = ds.result;
  return (
    <>
      <PanelSection>
        <Toggle label="Trim spaces" checked={s.trim} onChange={(v) => set({ trim: v })} hint="Removes spaces at the start and end of text cells." />
        <Toggle label="Drop empty rows" checked={s.dropEmpty} onChange={(v) => set({ dropEmpty: v })} hint="Rows where every cell is empty." />
        <Toggle label="Drop duplicate rows" checked={s.dedupe} onChange={(v) => set({ dedupe: v })} hint="Keeps the first of rows that are the same in every column. 1.50 and 1.5 count as the same number." />
        <Toggle label="Split objects into columns" checked={s.flatten} onChange={(v) => set({ flatten: v })} why={nested || s.flatten ? undefined : 'there are no objects in this file'} hint="An address object becomes address.city, address.zip and so on. Lists stay as they are." />
      </PanelSection>
      {r && (r.removed.empty > 0 || r.removed.dupes > 0) && (
        <PanelSection>
          <Note>
            {[r.removed.empty && `${r.removed.empty.toLocaleString()} empty ${r.removed.empty === 1 ? 'row' : 'rows'}`, r.removed.dupes && `${r.removed.dupes.toLocaleString()} ${r.removed.dupes === 1 ? 'duplicate' : 'duplicates'}`].filter(Boolean).join(' and ')} removed.
          </Note>
        </PanelSection>
      )}
      <PanelSection title="Your edits" hint="Double-click a cell, or select it and press Enter, to change it. Edits are checked against the column's type.">
        {r?.edits ? (
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm text-gray-600 dark:text-gray-300">
              {r.edits.toLocaleString()} {r.edits === 1 ? 'cell' : 'cells'} changed
            </span>
            <button type="button" onClick={onUndoEdits} className={smallButton}>
              Undo all
            </button>
          </div>
        ) : (
          <p className="text-sm text-gray-500">No cells changed yet.</p>
        )}
        {ds.editsLost && (
          <div className="mt-2">
            <Note tone="warn">Your edits were cleared when the work was stopped.</Note>
          </div>
        )}
      </PanelSection>
    </>
  );
};

/* ---------------- Export ---------------- */

const LOSS_WORD: Record<Loss['kind'], string> = { changed: 'Changed', text: 'Kept as text', dropped: 'Left out' };

export const LossList = ({ losses }: { losses: Loss[] }) => (
  <ul className="space-y-2">
    {losses.map((l, i) => (
      <li key={i} className="rounded-xl bg-amber-50 dark:bg-amber-500/10 px-3 py-2.5 text-[13px] leading-snug text-amber-900 dark:text-amber-100">
        <span className="font-semibold">
          {LOSS_WORD[l.kind]}
          {l.column ? ` · ${l.column}` : ''}
        </span>
        <span className="block mt-0.5">{l.message}</span>
        <span className="block mt-0.5 text-amber-800/80 dark:text-amber-200/70">
          {l.count.toLocaleString()} {l.count === 1 ? 'cell' : 'cells'}
          {l.example ? ` · for example ${l.example}` : ''}
        </span>
      </li>
    ))}
  </ul>
);

/** Tile labels that fit three to a row; the full name shows under the tiles. */
const SHORT: Partial<Record<FormatId, string>> = { jsonl: 'JSONL', xlsx: 'XLSX', xls: 'XLS', xlsb: 'XLSB', ods: 'ODS', arrows: 'Arrow stream', markdown: 'Markdown' };
/** Shown as buttons; the rest are in "More formats". */
const COMMON: FormatId[] = ['csv', 'xlsx', 'json', 'parquet', 'sql', 'tsv', 'jsonl', 'xml', 'yaml'];

export interface ExportState {
  format: FormatId;
  options: WriteOptions;
  onlyShown: boolean;
}

export const ExportPanel = ({ ds, state, onChange, out, working, error }: { ds: Ds | null; state: ExportState; onChange: (s: ExportState) => void; out: Exported | null; working: boolean; error?: string }) => {
  const { format: f, options: o } = state;
  const set = (p: Partial<WriteOptions>) => onChange({ ...state, options: { ...o, ...p } });
  const filtered = !!ds?.result && ds.result.shown !== ds.result.rows;
  const delimited = f === 'csv' || f === 'tsv';
  const textOut = !formatInfo(f).binary;
  return (
    <>
      <PanelSection title="Save as">
        <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Output format">
          {WRITABLE.filter((w) => COMMON.includes(w.id)).map((w) => (
            <button
              key={w.id}
              type="button"
              aria-pressed={f === w.id}
              title={w.hint}
              onClick={() => onChange({ ...state, format: w.id })}
              className={cn(
                'h-10 rounded-lg border px-1 text-[13px] font-medium whitespace-nowrap transition-colors',
                f === w.id ? 'border-ft-purple bg-ft-lilac text-ft-purple dark:bg-ft-purple/20 dark:text-ft-violet dark:border-ft-violet' : 'border-gray-200 text-gray-700 hover:border-gray-900 dark:border-white/15 dark:text-gray-300 dark:hover:border-white',
              )}
            >
              {SHORT[w.id] ?? w.name}
            </button>
          ))}
        </div>
        <div className="mt-2">
          <SelectField
            id="dc-more-formats"
            value={COMMON.includes(f) ? '' : f}
            onChange={(v) => v && onChange({ ...state, format: v as FormatId })}
            options={[{ value: '', label: 'More formats' }, ...WRITABLE.filter((w) => !COMMON.includes(w.id)).map((w) => ({ value: w.id, label: w.name }))]}
          />
        </div>
        <p className="mt-2.5 text-[13px] text-gray-500 dark:text-gray-400">
          {formatInfo(f).name} · {formatInfo(f).hint}
        </p>
      </PanelSection>

      {(working || out || error) && ds && (
        <PanelSection title="Result">
          {error ? (
            <Note tone="error">{error}</Note>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2">
                <StatTile label="Size" value={out && !working ? formatBytes(out.bytes.length) : '…'} />
                <StatTile label="Rows" value={out && !working ? out.rows.toLocaleString() : '…'} />
              </div>
              {out && !working && (out.losses.length ? <div className="mt-3"><LossList losses={out.losses} /></div> : <p className="mt-3 text-[13px] text-gray-500">Every value fits this format as it is.</p>)}
            </>
          )}
        </PanelSection>
      )}

      {filtered && (
        <PanelSection>
          <Toggle label="Only rows shown in the table" checked={state.onlyShown} onChange={(v) => onChange({ ...state, onlyShown: v })} hint={`Your search and filters show ${ds!.result!.shown.toLocaleString()} of ${ds!.result!.rows.toLocaleString()} rows. Sorting is kept too.`} />
        </PanelSection>
      )}

      {delimited && (
        <PanelSection title="Options">
          {f === 'csv' && <Choice label="Separator" value={o.delimiter} onChange={(v) => set({ delimiter: v })} options={DELIMS.slice(1)} cols={4} />}
          <Choice<QuoteMode> label="Quotes" value={o.quoteMode} onChange={(v) => set({ quoteMode: v })} options={[{ value: 'needed', label: 'When needed' }, { value: 'text', label: 'Text cells' }, { value: 'all', label: 'All cells' }]} />
          <Toggle label="Names in the first row" checked={o.header} onChange={(v) => set({ header: v })} />
          <Toggle label="Protect from formulas" checked={o.formulaGuard} onChange={(v) => set({ formulaGuard: v })} hint="Text starting with = + - or @ gets a ' in front, so Excel and Sheets do not run it as a formula. Numbers are never changed." />
          <Choice<DateStyle> label="Dates" value={o.dateStyle} onChange={(v) => set({ dateStyle: v })} options={[{ value: 'iso', label: '2024-03-31' }, { value: 'dmy', label: '31/03/2024' }, { value: 'mdy', label: '03/31/2024' }]} />
          <Choice label="Decimal mark" value={o.decimalSep} onChange={(v) => set({ decimalSep: v as '.' | ',' })} options={[{ value: '.', label: '1.5' }, { value: ',', label: '1,5' }]} />
          <Choice label="Line ends" value={o.lineEnding} onChange={(v) => set({ lineEnding: v as '\n' | '\r\n' })} options={[{ value: '\n', label: 'Mac and Linux' }, { value: '\r\n', label: 'Windows' }]} />
          <Field id="dc-null-out" title="Empty cells as" hint="Leave blank for nothing, or write a word such as NULL or NA.">
            <input id="dc-null-out" value={o.nullText} onChange={(e) => set({ nullText: e.target.value })} className={inputClass} />
          </Field>
        </PanelSection>
      )}

      {textOut && (
        <PanelSection title={delimited ? undefined : 'Options'}>
          {f === 'fixed' && (
            <>
              <Toggle label="Names in the first row" checked={o.header} onChange={(v) => set({ header: v })} />
              <Choice label="Line ends" value={o.lineEnding} onChange={(v) => set({ lineEnding: v as '\n' | '\r\n' })} options={[{ value: '\n', label: 'Mac and Linux' }, { value: '\r\n', label: 'Windows' }]} />
            </>
          )}
          {f === 'toml' && (
            <Field id="dc-toml-table" title="Table name" hint="Rows are written as [[name]] tables.">
              <input id="dc-toml-table" value={o.table} onChange={(e) => set({ table: e.target.value })} className={inputClass} />
            </Field>
          )}
          {(f === 'json' || f === 'xml' || f === 'geojson') && <Choice label="Indent" value={o.indent} onChange={(v) => set({ indent: v })} options={[{ value: 0, label: 'None' }, { value: 2, label: '2 spaces' }, { value: 4, label: '4 spaces' }]} />}
          {(f === 'json' || f === 'jsonl') && <Toggle label="Big numbers as text" checked={o.bigAsText} onChange={(v) => set({ bigAsText: v })} hint="JavaScript rounds integers above 9,007,199,254,740,991 and decimals with many digits. As text they stay exact in any app." />}
          {(f === 'json' || f === 'jsonl' || f === 'yaml' || f === 'xml') && <Toggle label="Nest dotted columns" checked={o.nest} onChange={(v) => set({ nest: v })} hint="Columns like address.city become an address object." />}
          {f === 'xml' && (
            <div className="grid grid-cols-2 gap-3">
              <Field id="dc-xml-root" title="Root element">
                <input id="dc-xml-root" value={o.xmlRoot} onChange={(e) => set({ xmlRoot: e.target.value })} className={inputClass} />
              </Field>
              <Field id="dc-xml-row" title="Row element">
                <input id="dc-xml-row" value={o.xmlRow} onChange={(e) => set({ xmlRow: e.target.value })} className={inputClass} />
              </Field>
            </div>
          )}
          {f === 'sql' && (
            <>
              <Choice
                label="Database"
                value={o.dialect}
                onChange={(v) => set({ dialect: v, sqlStatements: v === 'postgres' ? o.sqlStatements : 'insert' })}
                options={[
                  { value: 'postgres', label: 'PostgreSQL' },
                  { value: 'mysql', label: 'MySQL' },
                  { value: 'sqlite', label: 'SQLite' },
                ]}
              />
              <Field id="dc-table" title="Table name">
                <input id="dc-table" value={o.table} onChange={(e) => set({ table: e.target.value })} className={inputClass} />
              </Field>
              <Field id="dc-pk" title="Primary key" hint="Left out, with a note, if the column has empty or repeated values.">
                <SelectField id="dc-pk" value={o.primaryKey} onChange={(v) => set({ primaryKey: v })} options={[{ value: '', label: 'None' }, ...(ds?.result?.columns ?? []).map((c) => ({ value: c.name, label: c.name }))]} />
              </Field>
              <Toggle label="NOT NULL where nothing is empty" checked={o.notNull} onChange={(v) => set({ notNull: v })} hint="Adds NOT NULL to columns that have no empty cells in this data." />
              <Toggle label="CREATE TABLE" checked={o.createTable} onChange={(v) => set({ createTable: v })} hint="Turn off to add rows to a table that already exists." />
              {o.dialect === 'postgres' && (
                <Choice
                  label="Rows as"
                  value={o.sqlStatements}
                  onChange={(v) => set({ sqlStatements: v })}
                  options={[
                    { value: 'insert', label: 'INSERT', title: 'Works in any client' },
                    { value: 'copy', label: 'COPY', title: 'Much faster for big tables; run it with psql' },
                  ]}
                />
              )}
              {o.sqlStatements === 'insert' || o.dialect !== 'postgres' ? (
                <Field id="dc-batch" title="Rows per INSERT" hint="Several rows per statement load faster. Some databases limit the statement size.">
                  <input id="dc-batch" type="number" min={1} max={10000} value={o.batch} onChange={(e) => set({ batch: Math.max(1, Math.min(10000, Math.floor(Number(e.target.value) || 1))) })} className={inputClass} />
                </Field>
              ) : null}
              <p className="py-2 text-[13px] text-gray-500">Nothing is run for you. Read the script before you run it on a database.</p>
            </>
          )}
          {delimited ? (
            <Field id="dc-enc-out" title="Text encoding" hint="UTF-8 holds every language. UTF-8 with BOM helps older Excel open accents correctly. Windows-1252 and Latin-1 only hold Western European letters; others become ? and are listed above.">
              <SelectField id="dc-enc-out" value={o.encoding} onChange={(v) => set({ encoding: v as WriteEncoding })} options={WRITE_ENCODINGS} />
            </Field>
          ) : null}
        </PanelSection>
      )}

      {(f === 'xlsx' || f === 'xls' || f === 'xlsb' || f === 'ods') && (
        <PanelSection title="Options">
          <Field id="dc-sheet-out" title="Sheet name" hint="Up to 31 characters, without : \ / ? * [ ]">
            <input id="dc-sheet-out" maxLength={31} value={o.sheetName} onChange={(e) => set({ sheetName: e.target.value.replace(/[:\\/?*[\]]/g, '') })} className={inputClass} />
          </Field>
          {f === 'xls' && <p className="py-2 text-[13px] text-gray-500">Excel 97–2003 holds at most 65,536 rows and 256 columns.</p>}
        </PanelSection>
      )}

      {f === 'sqlite' && (
        <PanelSection title="Options">
          <Field id="dc-sqlite-table" title="Table name">
            <input id="dc-sqlite-table" value={o.table} onChange={(e) => set({ table: e.target.value })} className={inputClass} />
          </Field>
          <Field id="dc-sqlite-pk" title="Primary key" hint="Left out, with a note, if the column has empty or repeated values.">
            <SelectField id="dc-sqlite-pk" value={o.primaryKey} onChange={(v) => set({ primaryKey: v })} options={[{ value: '', label: 'None' }, ...(ds?.result?.columns ?? []).map((c) => ({ value: c.name, label: c.name }))]} />
          </Field>
          <Toggle label="NOT NULL where nothing is empty" checked={o.notNull} onChange={(v) => set({ notNull: v })} />
        </PanelSection>
      )}

      {(f === 'msgpack' || f === 'cbor' || f === 'bson') && (
        <PanelSection title="Options">
          <Toggle label="Nest dotted columns" checked={o.nest} onChange={(v) => set({ nest: v })} hint="Columns like address.city become an address object." />
        </PanelSection>
      )}

      {f === 'avro' && (
        <PanelSection title="Options">
          <Choice label="Compression" value={o.compression} onChange={(v) => set({ compression: v })} options={[{ value: 'snappy', label: 'Deflate' }, { value: 'uncompressed', label: 'None' }]} />
          <Field id="dc-avro-name" title="Record name" hint="The name of the record in the schema. Letters, digits and _ only.">
            <input id="dc-avro-name" value={o.table} onChange={(e) => set({ table: e.target.value })} className={inputClass} />
          </Field>
        </PanelSection>
      )}

      {f === 'parquet' && (
        <PanelSection title="Options">
          <Choice label="Compression" value={o.compression} onChange={(v) => set({ compression: v })} options={[{ value: 'snappy', label: 'Snappy' }, { value: 'uncompressed', label: 'None' }]} />
          <Field id="dc-rg" title="Rows per group" hint="Readers can skip whole groups. 100,000 suits most files.">
            <input id="dc-rg" type="number" min={1000} max={10000000} step={1000} value={o.rowGroupSize} onChange={(e) => set({ rowGroupSize: Math.max(1000, Math.floor(Number(e.target.value) || 100000)) })} className={inputClass} />
          </Field>
        </PanelSection>
      )}
    </>
  );
};

/* ---------------- Details ---------------- */

export const DetailsPanel = ({ ds }: { ds: Ds }) => {
  const s = ds.source;
  if (!s) return <p className="text-sm text-gray-500">{ds.status === 'loading' ? 'Reading…' : 'No details.'}</p>;
  const pq = s.parquet;
  return (
    <>
      <PanelSection>
        <div className="grid grid-cols-2 gap-2">
          <StatTile label="Rows" value={s.rows.toLocaleString()} />
          <StatTile label="Columns" value={s.columns.length.toLocaleString()} />
          <StatTile label="Format" value={formatInfo(s.format).name} />
          <StatTile label="File size" value={formatBytes(ds.size)} />
        </div>
      </PanelSection>

      {ds.from && (
        <PanelSection title="From an archive">
          <p className="text-sm text-gray-600 dark:text-gray-300">Unpacked from {ds.from.archive}.</p>
          {ds.from.skipped.length > 0 && (
            <ul className="mt-2 space-y-1 text-[13px] text-gray-500">
              {ds.from.skipped.slice(0, 20).map((x) => (
                <li key={x}>Left out: {x}</li>
              ))}
              {ds.from.skipped.length > 20 && <li>and {ds.from.skipped.length - 20} more</li>}
            </ul>
          )}
        </PanelSection>
      )}

      {s.warnings.length > 0 && (
        <PanelSection title="While reading">
          <ul className="space-y-2">
            {s.warnings.map((w, i) => (
              <li key={i}>
                <Note tone="warn">{w}</Note>
              </li>
            ))}
          </ul>
        </PanelSection>
      )}

      <PanelSection title="Columns" hint="The type of each column as read, and how many cells are empty.">
        <ul className="divide-y divide-gray-100 dark:divide-white/10">
          {s.columns.map((c) => (
            <li key={c.name} className="flex items-baseline gap-3 py-2 text-sm">
              <span className="min-w-0 flex-1 truncate font-medium text-ft-ink dark:text-white" title={c.name}>
                {c.name}
              </span>
              <span className="shrink-0 text-[12px] text-gray-500" title={c.type}>
                {c.type}
              </span>
              {c.empty > 0 && <span className="shrink-0 text-[12px] tabular-nums text-gray-400">{c.empty.toLocaleString()} empty</span>}
            </li>
          ))}
        </ul>
      </PanelSection>

      {s.details.length > 0 && (
        <PanelSection title="File">
          <dl className="space-y-1.5 text-sm">
            {s.details.map((d) => (
              <div key={d.label} className="flex gap-3">
                <dt className="w-32 shrink-0 text-gray-500">{d.label}</dt>
                <dd className="min-w-0 break-words text-ft-ink dark:text-white">{d.value || '—'}</dd>
              </div>
            ))}
          </dl>
        </PanelSection>
      )}

      {pq && pq.rowGroups.length > 0 && (
        <PanelSection title="Row groups" hint="Parquet stores rows in groups, each compressed on its own.">
          <div className="overflow-x-auto">
            <table className="w-full text-[13px] tabular-nums">
              <thead>
                <tr className="text-left text-gray-500">
                  <th className="py-1 pr-2 font-medium">Group</th>
                  <th className="py-1 pr-2 font-medium text-right">Rows</th>
                  <th className="py-1 pr-2 font-medium text-right">Size</th>
                  <th className="py-1 font-medium">Codec</th>
                </tr>
              </thead>
              <tbody>
                {pq.rowGroups.slice(0, 200).map((g, i) => (
                  <tr key={i} className="border-t border-gray-100 dark:border-white/10 text-ft-ink dark:text-gray-200">
                    <td className="py-1 pr-2">{i + 1}</td>
                    <td className="py-1 pr-2 text-right">{g.rows.toLocaleString()}</td>
                    <td className="py-1 pr-2 text-right">{formatBytes(g.compressed)}</td>
                    <td className="py-1 truncate">{g.codecs.join(', ').toLowerCase()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {pq.rowGroups.length > 200 && <p className="mt-1 text-[12px] text-gray-400">and {pq.rowGroups.length - 200} more</p>}
          </div>
        </PanelSection>
      )}

      {s.schema && Object.keys(s.schema).length > 0 && (
        <PanelSection title="Stored notes" hint="Key and value pairs saved inside the file by the program that wrote it.">
          <dl className="space-y-2 text-[13px]">
            {Object.entries(s.schema)
              .slice(0, 30)
              .map(([k, v]) => (
                <div key={k}>
                  <dt className="font-medium text-ft-ink dark:text-white break-all">{k}</dt>
                  <dd className="text-gray-500 break-all line-clamp-3">{v.length > 400 ? `${v.slice(0, 400)}…` : v}</dd>
                </div>
              ))}
          </dl>
        </PanelSection>
      )}
    </>
  );
};

export const ErrorBox = ({ ds, onRemove }: { ds: Ds; onRemove: () => void }) => (
  <div className="absolute inset-0 grid place-items-center p-6">
    <div className="max-w-md text-center">
      <span className="mx-auto mb-4 w-12 h-12 rounded-2xl bg-ft-yellow grid place-items-center">
        <TriangleAlert className="w-6 h-6 text-ft-ink" strokeWidth={1.7} />
      </span>
      <h3 className="text-lg font-semibold tracking-[-0.02em] text-ft-ink dark:text-white">{ds.name} could not be read</h3>
      <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">{ds.error}</p>
      <p className="mt-2 text-[13px] text-gray-500">{ds.limit ? 'This limit protects your browser from running out of memory.' : 'Open Read to choose another format, separator or encoding.'}</p>
      <button type="button" onClick={onRemove} className={cn(smallButton, 'mt-4 inline-flex')}>
        <Trash2 className="w-4 h-4" /> Close this file
      </button>
    </div>
  </div>
);
