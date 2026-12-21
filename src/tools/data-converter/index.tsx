'use client';

/*
 * Data converter in the Canva-style editor:
 *   panels Convert / Columns / Clean up / Details on the left,
 *   a page with your data on top and the converted result (table or text) below,
 *   Paste / Upload / Clear and the output format in the top bar, Download and Copy on the right.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, Columns3, FileSpreadsheet, Sparkles, X, ArrowRightLeft } from 'lucide-react';
import { SEOHelmet } from '../../components/SEOHelmet';
import { Editor, PanelSection } from '@/components/tools/Editor';
import { Choice } from '@/components/tools/PanelControls';
import { SelectField, Switch, fieldClass } from '@/components/tools/Studio';
import {
  ChoiceTile,
  CopyAction,
  DownloadAction,
  Page,
  PageSection,
  PageTextarea,
  StatTile,
  TextInputButtons,
  ToggleRow,
  pageAction,
  usePageAspect,
} from '@/components/tools/TextKit';
import { useFilePaste } from '@/hooks/useFilePaste';
import { useToolStore } from '../../store/toolStore';
import { cn } from '@/lib/utils';
import {
  IN_LABEL,
  OUTPUTS,
  SAMPLE,
  columnType,
  formatBytes,
  formatFromName,
  outInfo,
  parseBinary,
  parseText,
  sniffText,
  toBlob,
  toText,
  transform,
  type Clean,
  type ColType,
  type ColumnSetting,
  type InFormat,
  type OutFormat,
  type OutOptions,
  type Parsed,
} from './utils';

type Loaded = { name: string; size: number; buf: ArrayBuffer; format: 'excel' | 'parquet' };

const PREVIEW_ROWS = 200;
const PREVIEW_CHARS = 120_000;

const TYPE_LABEL: Record<ColType, string> = { number: '123', boolean: 'yes/no', date: 'date', text: 'text', empty: 'empty' };

const cell = (v: unknown) => (v === null || v === undefined ? '' : v instanceof Date ? v.toISOString().replace('T00:00:00.000Z', '') : typeof v === 'object' ? JSON.stringify(v) : String(v));

const Table = ({ rows, columns, total }: { rows: Record<string, unknown>[]; columns: string[]; total: number }) => (
  <div className="flex-1 min-h-0 overflow-auto -mx-1">
    <table className="min-w-full border-separate border-spacing-0 text-[13px]">
      <thead>
        <tr>
          <th className="sticky top-0 z-10 bg-ft-mist dark:bg-[#1b1b1b] px-2 py-1.5 text-right font-normal text-gray-400 tabular-nums">#</th>
          {columns.map((c) => (
            <th key={c} className="sticky top-0 z-10 bg-ft-mist dark:bg-[#1b1b1b] px-3 py-1.5 text-left font-semibold text-ft-ink dark:text-white whitespace-nowrap">
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} className="hover:bg-white/70 dark:hover:bg-white/5">
            <td className="border-t border-gray-200/70 dark:border-white/5 px-2 py-1.5 text-right text-gray-400 tabular-nums">{i + 1}</td>
            {columns.map((c) => (
              <td key={c} className="border-t border-gray-200/70 dark:border-white/5 px-3 py-1.5 max-w-[280px] truncate text-gray-700 dark:text-gray-200" title={cell(r[c])}>
                {cell(r[c])}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
    {total > rows.length && <p className="px-2 py-3 text-sm text-gray-500">Showing the first {rows.length.toLocaleString()} of {total.toLocaleString()} rows. The download has all of them.</p>}
  </div>
);

export default function DataConverter() {
  const setOutputGlobal = useToolStore((s) => s.setOutput);
  const [text, setText] = useState('');
  const [file, setFile] = useState<Loaded | null>(null);
  const [inFormat, setInFormat] = useState<'auto' | InFormat>('auto');
  const [header, setHeader] = useState(true);
  const [sheet, setSheet] = useState<string | undefined>();
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [cols, setCols] = useState<ColumnSetting[]>([]);
  const [clean, setClean] = useState<Clean>({ trim: true, dropEmpty: true, dedupe: false, types: true });
  const [out, setOut] = useState<OutFormat>('json');
  const [o, setO] = useState<OutOptions>({ delimiter: ',', header: true, indent: 2, nest: false, table: 'data', excelSheet: 'Data' });
  const [view, setView] = useState<'table' | 'text'>('text');
  const [note, setNote] = useState('');
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const aspect = usePageAspect(1.3, 0.55);
  const info = outInfo(out);
  const setOpt = (p: Partial<OutOptions>) => setO((x) => ({ ...x, ...p }));

  /** Keeps column choices for columns that still exist; new columns are kept. */
  const accept = (p: Parsed) => {
    setParsed(p);
    setError('');
    setCols((prev) => {
      const same = prev.length === p.columns.length && prev.every((c) => p.columns.includes(c.name));
      return same ? prev : p.columns.map((name) => ({ name, label: name, keep: true }));
    });
  };

  // parse pasted text (debounced)
  useEffect(() => {
    if (file) return;
    const t = window.setTimeout(() => {
      if (!text.trim()) {
        setParsed(null);
        setError('');
        setCols([]);
        return;
      }
      try {
        const f = inFormat === 'auto' || inFormat === 'excel' || inFormat === 'parquet' ? sniffText(text) : inFormat;
        accept(parseText(text, f, { header }));
      } catch (e) {
        setParsed(null);
        setError((e as Error).message);
      }
    }, text.length > 200_000 ? 400 : 150);
    return () => window.clearTimeout(t);
  }, [text, inFormat, header, file]);

  // parse a binary file (Excel / Parquet)
  useEffect(() => {
    if (!file) return;
    let live = true;
    const t = window.setTimeout(() => {
      setBusy(true);
      parseBinary(file.buf, file.format, sheet)
        .then((p) => live && accept(p))
        .catch((e) => live && (setParsed(null), setError(`Couldn’t read this ${IN_LABEL[file.format]} file: ${(e as Error).message}`)))
        .finally(() => live && setBusy(false));
    }, 0);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [file, sheet]);

  useEffect(() => {
    if (!note) return;
    const t = window.setTimeout(() => setNote(''), 2600);
    return () => window.clearTimeout(t);
  }, [note]);

  const openFile = async (f: File) => {
    const fmt = formatFromName(f.name);
    if (fmt === 'excel' || fmt === 'parquet') {
      setText('');
      setSheet(undefined);
      setFile({ name: f.name, size: f.size, buf: await f.arrayBuffer(), format: fmt });
      if (out === fmt) setOut(fmt === 'excel' ? 'csv' : 'csv');
      return;
    }
    setFile(null);
    if (fmt) setInFormat(fmt);
    else setInFormat('auto');
    setText(await f.text());
  };

  useFilePaste((files) => {
    if (files[0]) openFile(files[0]);
  });

  const setInput = (v: string) => {
    setFile(null);
    setText(v);
    if (!v) setInFormat('auto');
  };

  const result = useMemo(() => (parsed ? transform(parsed.rows, cols.length ? cols : parsed.columns.map((n) => ({ name: n, label: n, keep: true })), clean) : null), [parsed, cols, clean]);

  const outText = useMemo(() => {
    if (!result || info.binary) return '';
    try {
      return toText(result.rows, result.columns, out, o);
    } catch (e) {
      return `Couldn’t make ${info.label}: ${(e as Error).message}`;
    }
  }, [result, out, o, info]);

  const types = useMemo(() => {
    const m: Record<string, ColType> = {};
    if (parsed) for (const c of parsed.columns.slice(0, 200)) m[c] = columnType(parsed.rows, c);
    return m;
  }, [parsed]);

  const emptyCells = useMemo(() => (result ? result.rows.reduce((n, r) => n + result.columns.filter((c) => r[c] === '' || r[c] === null || r[c] === undefined).length, 0) : 0), [result]);

  const download = async () => {
    if (!result) return;
    try {
      const blob = await toBlob(result.rows, result.columns, out, o);
      const base = (file?.name ?? 'data').replace(/\.[^.]+$/, '');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${base}.${info.ext}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      if (outText) setOutputGlobal(outText);
      setNote(`Saved ${a.download} · ${formatBytes(blob.size)}`);
    } catch (e) {
      setNote((e as Error).message);
    }
  };

  const detected = parsed ? IN_LABEL[parsed.format] : null;
  const showTable = view === 'table' || !!info.binary;
  const rowsN = result?.rows.length ?? 0;
  const colsN = result?.columns.length ?? 0;

  /* ---------- panels ---------- */

  const convertPanel = (
    <>
      <PanelSection title="Turn it into">
        <div className="grid grid-cols-2 gap-2">
          {OUTPUTS.map((f) => (
            <ChoiceTile key={f.id} selected={out === f.id} onClick={() => setOut(f.id)} title={f.label} hint={f.hint} />
          ))}
        </div>
      </PanelSection>
      {(out === 'csv' || out === 'tsv') && (
        <PanelSection title="Options">
          {out === 'csv' && (
            <Choice
              label="Separator"
              value={o.delimiter}
              onChange={(v) => setOpt({ delimiter: v })}
              options={[
                { value: ',', label: 'Comma' },
                { value: ';', label: 'Semicolon' },
                { value: '|', label: 'Pipe' },
              ]}
            />
          )}
          <ToggleRow title="Header row" hint="Column names on the first line">
            <Switch checked={o.header} onChange={() => setOpt({ header: !o.header })} label="Header row" />
          </ToggleRow>
        </PanelSection>
      )}
      {(out === 'json' || out === 'jsonl' || out === 'yaml' || out === 'xml') && (
        <PanelSection title="Options">
          {out === 'json' && (
            <Choice
              label="Spacing"
              value={o.indent}
              onChange={(v) => setOpt({ indent: v })}
              options={[
                { value: 2, label: '2 spaces' },
                { value: 4, label: '4 spaces' },
                { value: 0, label: 'One line' },
              ]}
            />
          )}
          <ToggleRow title="Nest dotted names" hint="“address.city” becomes { address: { city } }">
            <Switch checked={o.nest} onChange={() => setOpt({ nest: !o.nest })} label="Nest dotted names" />
          </ToggleRow>
        </PanelSection>
      )}
      {out === 'sql' && (
        <PanelSection title="Table name">
          <input aria-label="Table name" className={fieldClass} value={o.table} onChange={(e) => setOpt({ table: e.target.value })} />
        </PanelSection>
      )}
      {out === 'excel' && (
        <PanelSection title="Sheet name">
          <input aria-label="Sheet name" className={fieldClass} value={o.excelSheet} onChange={(e) => setOpt({ excelSheet: e.target.value })} />
        </PanelSection>
      )}
    </>
  );

  const columnsPanel = !parsed ? (
    <p className="text-sm text-gray-500 dark:text-gray-400">Add data to choose and rename columns.</p>
  ) : (
    <PanelSection
      title={`${cols.filter((c) => c.keep).length} of ${cols.length} kept`}
      hint="Untick to drop a column. Type to rename it."
      action={
        <button type="button" className={pageAction} onClick={() => setCols((c) => c.map((x) => ({ ...x, keep: !c.every((y) => y.keep) })))}>
          {cols.every((c) => c.keep) ? 'None' : 'All'}
        </button>
      }
    >
      <ul className="space-y-1.5">
        {cols.slice(0, 300).map((c, i) => (
          <li key={c.name} className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={c.keep}
              onChange={() => setCols((x) => x.map((y, j) => (j === i ? { ...y, keep: !y.keep } : y)))}
              aria-label={`Keep ${c.name}`}
              className="h-4 w-4 shrink-0 accent-[#5b2be0]"
            />
            <input
              value={c.label}
              onChange={(e) => setCols((x) => x.map((y, j) => (j === i ? { ...y, label: e.target.value } : y)))}
              aria-label={`Name for ${c.name}`}
              className={cn(
                'min-w-0 flex-1 h-9 rounded-lg border border-gray-200 dark:border-white/10 bg-transparent px-2.5 text-sm focus:outline-none focus:border-ft-purple',
                c.keep ? 'text-ft-ink dark:text-white' : 'text-gray-400 line-through',
              )}
            />
            <span className="w-12 shrink-0 text-right text-[11px] text-gray-400">{TYPE_LABEL[types[c.name] ?? 'text']}</span>
          </li>
        ))}
      </ul>
    </PanelSection>
  );

  const cleanPanel = (
    <>
      <PanelSection title="Tidy">
        <ToggleRow title="Trim spaces" hint="Remove spaces at the start and end of cells">
          <Switch checked={clean.trim} onChange={() => setClean({ ...clean, trim: !clean.trim })} label="Trim spaces" />
        </ToggleRow>
        <ToggleRow title="Remove empty rows">
          <Switch checked={clean.dropEmpty} onChange={() => setClean({ ...clean, dropEmpty: !clean.dropEmpty })} label="Remove empty rows" />
        </ToggleRow>
        <ToggleRow title="Remove duplicate rows" hint="Keeps the first copy">
          <Switch checked={clean.dedupe} onChange={() => setClean({ ...clean, dedupe: !clean.dedupe })} label="Remove duplicate rows" />
        </ToggleRow>
        <ToggleRow title="Spot numbers and yes/no" hint="“42” becomes 42 and “true” becomes true in JSON, YAML and SQL">
          <Switch checked={clean.types} onChange={() => setClean({ ...clean, types: !clean.types })} label="Spot numbers and yes/no" />
        </ToggleRow>
      </PanelSection>
      {!file && (
        <PanelSection title="Reading your data">
          <Choice<'auto' | InFormat>
            label="Your data is"
            value={inFormat === 'excel' || inFormat === 'parquet' ? 'auto' : inFormat}
            onChange={setInFormat}
            cols={3}
            options={[
              { value: 'auto', label: 'Detect' },
              { value: 'csv', label: 'CSV' },
              { value: 'tsv', label: 'TSV' },
              { value: 'json', label: 'JSON' },
              { value: 'jsonl', label: 'JSON Lines' },
            ]}
          />
          <ToggleRow title="First row is the header" hint="For CSV and TSV">
            <Switch checked={header} onChange={() => setHeader(!header)} label="First row is the header" />
          </ToggleRow>
        </PanelSection>
      )}
    </>
  );

  const detailsPanel = !result ? (
    <p className="text-sm text-gray-500 dark:text-gray-400">Add data to see the details.</p>
  ) : (
    <>
      <PanelSection>
        <div className="grid grid-cols-2 gap-2">
          <StatTile label="Rows" value={rowsN.toLocaleString()} />
          <StatTile label="Columns" value={colsN} />
          <StatTile label="Empty cells" value={emptyCells.toLocaleString()} />
          <StatTile label="Read as" value={detected} />
          <StatTile label="Input size" value={formatBytes(file?.size ?? new Blob([text]).size)} />
          {!info.binary && <StatTile label={`${info.label} size`} value={formatBytes(new Blob([outText]).size)} />}
        </div>
      </PanelSection>
      {(result.removed.empty > 0 || result.removed.dupes > 0 || (parsed?.warnings.length ?? 0) > 0) && (
        <PanelSection title="Notes">
          <ul className="space-y-1 text-sm text-gray-600 dark:text-gray-300">
            {result.removed.empty > 0 && <li>{result.removed.empty} empty rows removed</li>}
            {result.removed.dupes > 0 && <li>{result.removed.dupes} duplicate rows removed</li>}
            {parsed?.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </PanelSection>
      )}
    </>
  );

  /* ---------- page ---------- */

  const inputSection = file ? (
    <PageSection label="Your file" className="grow-0 basis-auto">
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-gray-200 dark:border-white/10 px-4 py-3">
        <FileSpreadsheet className="w-5 h-5 text-ft-purple shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-medium text-ft-ink dark:text-white">{file.name}</p>
          <p className="text-xs text-gray-500">
            {IN_LABEL[file.format]} · {formatBytes(file.size)}
            {busy ? ' · reading…' : parsed ? ` · ${parsed.rows.length.toLocaleString()} rows` : ''}
          </p>
        </div>
        {parsed?.sheets && parsed.sheets.length > 1 && <SelectField id="dc-sheet" value={parsed.sheet ?? ''} onChange={setSheet} className="w-44" options={parsed.sheets.map((s) => ({ value: s, label: s }))} />}
        <button type="button" onClick={() => setFile(null)} className="rounded-full p-2 text-gray-500 hover:bg-ft-mist hover:text-ft-ink" aria-label="Remove file">
          <X className="w-4 h-4" />
        </button>
      </div>
    </PageSection>
  ) : (
    <PageSection label={detected && text ? `Your data · ${detected}` : 'Your data'} htmlFor="dc-in" className="basis-[38%] grow-0">
      <PageTextarea id="dc-in" ref={inputRef} value={text} onChange={setInput} mono placeholder={'Paste CSV, JSON or a table copied from a spreadsheet.\nOr drop a CSV, Excel or Parquet file here.'} />
    </PageSection>
  );

  const resultLabel = result ? `${info.label} · ${rowsN.toLocaleString()} ${rowsN === 1 ? 'row' : 'rows'} × ${colsN}` : info.label;

  const resultBody = error ? (
    <p className="text-[15px] text-[#be123c] dark:text-ft-pink">{error}</p>
  ) : !result ? (
    <p className="text-[15px] text-gray-300 dark:text-gray-600">Your converted data shows here.</p>
  ) : showTable ? (
    <Table rows={result.rows.slice(0, PREVIEW_ROWS)} columns={result.columns} total={rowsN} />
  ) : (
    <div className="flex-1 min-h-0 overflow-auto whitespace-pre font-mono text-[12.5px] sm:text-[13px] leading-relaxed text-ft-ink dark:text-white select-text">
      {outText.length > PREVIEW_CHARS ? `${outText.slice(0, PREVIEW_CHARS)}\n…` : outText}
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
          result && !info.binary ? (
            <span className="flex items-center gap-3">
              {(['text', 'table'] as const).map((v) => (
                <button key={v} type="button" onClick={() => setView(v)} className={cn(pageAction, view === v && 'text-ft-ink dark:text-white underline underline-offset-4')}>
                  {v === 'text' ? info.label : 'Table'}
                </button>
              ))}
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
        title="Data Converter — CSV, JSON, Excel, Parquet, SQL and more"
        description="Convert data between CSV, JSON, Excel, Parquet, TSV, JSON Lines, Markdown, HTML, SQL, XML and YAML. Pick columns, rename them, remove duplicates. Runs in your browser."
      />
      <Editor
        hints="info"
        tabs={[
          { id: 'convert', label: 'Convert', icon: ArrowRightLeft, content: convertPanel },
          { id: 'columns', label: 'Columns', icon: Columns3, content: columnsPanel },
          { id: 'clean', label: 'Clean up', icon: Sparkles, content: cleanPanel },
          { id: 'details', label: 'Details', icon: BarChart3, content: detailsPanel },
        ]}
        aspect={aspect}
        toolbar={
          <>
            <TextInputButtons
              value={text || (file ? file.name : '')}
              onChange={(v) => (v ? setInput(v) : (setFile(null), setInput('')))}
              sample={SAMPLE}
              accept=".csv,.tsv,.txt,.json,.jsonl,.ndjson,.xlsx,.xls,.xlsm,.ods,.parquet"
              onFile={openFile}
              onNote={setNote}
              focusRef={inputRef}
            />
            <SelectField id="dc-out" value={out} onChange={(v) => setOut(v as OutFormat)} className="w-36 sm:w-40" options={OUTPUTS.map((f) => ({ value: f.id, label: `To ${f.label}` }))} />
          </>
        }
        actions={
          <>
            <DownloadAction onClick={download} disabled={!result || !rowsN} primary={!!info.binary} label={info.binary ? `Download .${info.ext}` : 'Download'} />
            {!info.binary && <CopyAction text={outText} />}
          </>
        }
        canvas={page}
        footer={note || (result ? `${detected} → ${info.label} · ${rowsN.toLocaleString()} rows, ${colsN} columns` : 'Converted on your device. Your files are never uploaded.')}
      />
    </div>
  );
}
