'use client';

/*
 * Diff Checker: a comparison studio that runs in the browser.
 *   Left panels: what to compare (mode), options and ignore rules, summary, export, history.
 *   Canvas: the inputs (text boxes or file slots, collapsible) above the result for the mode.
 *   Bottom bar: Swap, Sample, Clear, Inputs, Full screen; Report and Copy on the right.
 * Every comparison runs in a worker on this device; nothing is uploaded.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, BarChart3, Download, FileUp, History, LayoutGrid, MessageSquareText, Maximize2, Minimize2, PanelTopClose, PanelTopOpen, SlidersHorizontal, X } from 'lucide-react';
import { SEOHelmet } from '../../components/SEOHelmet';
import { Editor, toolbarSecondary } from '@/components/tools/Editor';
import { CopyAction, saveText } from '@/components/tools/TextKit';
import { cn } from '@/lib/utils';
import { detectFile, detectText, modeInfo, type Mode } from '@/lib/compare/detect';
import { sniffStructured, type StructFormat } from '@/lib/compare/structure';
import { detectLang, langFromName } from '@/lib/compare/code';
import { defaultRules, type Rules } from '@/lib/compare/rules';
import { reportHtml, safeName } from '@/lib/compare/report';
import { saveHistory, type HistoryEntry } from '@/lib/compare/history';
import { newId, notesTable, type DiffNote, type NoteAnchor, type Project, type ProjectInput } from '@/lib/compare/projects';
import { takeHandoff, sendHandoff } from '@/lib/handoff/client';
import { SAMPLES } from './samples';
import { FileSlot, emptyInput, readInput, textInput, type Input } from './ui/kit';
import type { Outcome } from './ui/useJob';
import { TextView, defaultTextSettings, type TextSettings } from './ui/TextView';
import { StructView, defaultStructSettings, type StructSettings } from './ui/StructView';
import { TableView, defaultTableSettings, type TableSettings } from './ui/TableView';
import { LogView, defaultLogSettings, type LogSettings } from './ui/LogView';
import { HtmlView, defaultHtmlSettings, type HtmlSettings } from './ui/HtmlView';
import { BinaryView } from './ui/BinaryView';
import { MergeView } from './ui/MergeView';
import { DocView, defaultDocSettings, type DocSettings } from './ui/DocView';
import { PdfView, defaultPdfSettings, type PdfSettings } from './ui/PdfView';
import { ImageView, defaultImageSettings, type ImageSettings } from './ui/ImageView';
import { FolderView, defaultFolderSettings, type FolderSettings } from './ui/FolderView';
import { BatchView } from './ui/BatchView';
import { NotesPanel } from './ui/NotesPanel';
import { ProjectsPanel } from './ui/ProjectsPanel';
import { ExportPanel, FolderOptionsPanel, HistoryPanel, ImageOptionsPanel, LogOptionsPanel, ModePanel, PdfOptionsPanel, RulesPanel, StructOptions, SummaryPanel, TableOptionsPanel, TextOptions } from './ui/panels';

/** Modes whose inputs are typed or pasted text. */
const TEXT_MODES: Mode[] = ['text', 'code', 'json', 'xml', 'yaml', 'html', 'log', 'merge', 'table', 'docx'];
/** Modes that use only files. */
const FILE_MODES: Mode[] = ['pdf', 'image', 'folder', 'binary', 'batch'];

const ACCEPT: Partial<Record<Mode, string>> = {
  json: '.json,.jsonc,.json5,.geojson,.har,application/json',
  xml: '.xml,.xsd,.xsl,.svg,.plist,.csproj,.config,text/xml',
  yaml: '.yaml,.yml,.toml,.env,.properties,.ini',
  table: '.csv,.tsv,.tab,.txt,.xlsx,.xlsm,.xls,.xlsb,.ods',
  pdf: '.pdf,application/pdf',
  docx: '.docx,.docm,.dotx,.odt,.rtf,.md,.markdown,.html,.htm,.txt,.pdf',
  image: 'image/*,.avif,.bmp',
  html: '.html,.htm,.xhtml',
  log: '.log,.txt,.out,.jsonl,.ndjson',
  folder: '.zip',
  batch: '.zip',
};

/** Files that stay as bytes (not shown in a text box) in text modes. */
const binaryDoc = (name: string, bytes: Uint8Array | null) => !!bytes && /\.(?:xlsx|xlsm|xls|xlsb|ods|docx|docm|dotx|odt|pdf)$/i.test(name);

const SideBox = ({ id, label, input, mode, onText, onFile, onClear }: { id: string; label: string; input: Input; mode: Mode; onText: (t: string) => void; onFile: (f: File) => void; onClear: () => void }) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const asFile = binaryDoc(input.name, input.bytes);
  return (
    <div
      className={cn('flex min-h-0 min-w-0 flex-1 flex-col', over && 'bg-ft-lilac/50 dark:bg-ft-purple/10')}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const f = e.dataTransfer.files[0];
        if (f) onFile(f);
      }}
    >
      <div className="flex shrink-0 items-center gap-2 px-3 pt-2">
        <label htmlFor={id} className="text-xs font-medium uppercase tracking-[0.14em] text-gray-400">
          {label}
        </label>
        {input.name && <span className="min-w-0 truncate text-xs text-gray-500" title={input.name}>{input.name}</span>}
        {input.encoding && input.encoding !== 'utf-8' && <span className="text-[11px] text-gray-400">{input.encoding}</span>}
        {input.eol && input.eol !== 'LF' && <span className="text-[11px] text-gray-400">{input.eol}</span>}
        <span className="flex-1" />
        <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-gray-500 hover:bg-ft-mist hover:text-ft-ink dark:hover:bg-white/10" aria-label={`${label}: open a file`}>
          <FileUp className="h-3.5 w-3.5" /> Open
        </button>
        {(input.text || input.bytes) && (
          <button type="button" onClick={onClear} className="rounded-md p-0.5 text-gray-400 hover:text-ft-ink" aria-label={`Clear ${label}`}>
            <X className="h-3.5 w-3.5" />
          </button>
        )}
        <input
          ref={fileRef}
          type="file"
          accept={ACCEPT[mode]}
          className="sr-only"
          tabIndex={-1}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onFile(f);
            e.target.value = '';
          }}
        />
      </div>
      {asFile ? (
        <div className="m-3 flex flex-1 items-center justify-center rounded-xl border border-dashed border-gray-200 text-center text-sm text-gray-500 dark:border-white/15">
          <span>
            <span className="block font-semibold text-ft-ink dark:text-white">{input.name}</span>
            {(input.size / 1024).toFixed(1)} KB · compared as a file
          </span>
        </div>
      ) : (
        <textarea
          id={id}
          value={input.text}
          onChange={(e) => onText(e.target.value)}
          spellCheck={false}
          placeholder={`Paste here, drop a file, or press Open`}
          className="min-h-0 w-full flex-1 resize-none bg-transparent px-3 py-2 font-mono text-[13px] leading-relaxed text-ft-ink placeholder:text-gray-300 focus:outline-none dark:text-white dark:placeholder:text-gray-600"
        />
      )}
    </div>
  );
};

export default function DiffChecker() {
  const [mode, setModeRaw] = useState<Mode>('text');
  const [a, setA] = useState<Input>(emptyInput(''));
  const [b, setB] = useState<Input>(emptyInput(''));
  const [base, setBase] = useState<Input>(emptyInput(''));
  const [rules, setRules] = useState<Rules>(defaultRules());
  const [textS, setTextS] = useState<TextSettings>(defaultTextSettings());
  const [structS, setStructS] = useState<StructSettings>(defaultStructSettings());
  const [tableS, setTableS] = useState<TableSettings>(defaultTableSettings());
  const [logS, setLogS] = useState<LogSettings>(defaultLogSettings());
  const [htmlS, setHtmlS] = useState<HtmlSettings>(defaultHtmlSettings());
  const [docS, setDocS] = useState<DocSettings>(defaultDocSettings());
  const [pdfS, setPdfS] = useState<PdfSettings>(defaultPdfSettings());
  const [imageS, setImageS] = useState<ImageSettings>(defaultImageSettings());
  const [folderS, setFolderS] = useState<FolderSettings>(defaultFolderSettings());
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [inputsOpen, setInputsOpen] = useState(true);
  const [note, setNote] = useState('');
  const [recommended, setRecommended] = useState<Mode | null>(null);
  const [full, setFull] = useState(false);
  const [historyTick, setHistoryTick] = useState(0);
  const [tab, setTab] = useState<string | null>('mode');
  const [notes, setNotes] = useState<DiffNote[]>([]);
  const [notePick, setNotePick] = useState('');
  const [project, setProject] = useState<{ id: string; name: string; created: string } | null>(null);
  const root = useRef<HTMLDivElement>(null);

  const setMode = useCallback((m: Mode) => {
    setModeRaw(m);
    setOutcome(null);
    setRecommended(null);
  }, []);
  const onOutcome = useCallback((o: Outcome | null) => setOutcome(o), []);

  // a hand-off from another tool lands on the second side
  useEffect(() => {
    takeHandoff('diff-checker')
      .then((h) => {
        if (!h?.text) return;
        const d = detectText(h.text, h.textName ?? '');
        setB(textInput(h.textName ?? `from ${h.from}`, h.text));
        setMode(d.mode);
        setNote(`Opened from ${h.from}. Add the other version on the left.`);
      })
      .catch(() => undefined);
  }, [setMode]);

  /* ---------- inputs ---------- */

  const load = useCallback(
    async (f: File, side: 'a' | 'b' | 'base') => {
      try {
        const head = new Uint8Array(await f.slice(0, 64 * 1024).arrayBuffer());
        const d = detectFile(f.name, head);
        const keepBytes = !d.text || FILE_MODES.includes(mode);
        const inp = await readInput(f, d.text);
        if (!keepBytes && !binaryDoc(f.name, inp.bytes)) inp.bytes = mode === 'binary' ? inp.bytes : null;
        (side === 'a' ? setA : side === 'b' ? setB : setBase)(inp);
        const empty = side === 'a' ? !b.text && !b.bytes : !a.text && !a.bytes;
        // pick the mode for the file when the other side is empty, otherwise suggest it
        if (d.mode !== mode && mode !== 'merge' && mode !== 'batch') {
          if (empty) setMode(d.mode);
          else setRecommended(d.mode);
        }
        setNote('');
      } catch (e) {
        setNote((e as Error).message);
      }
    },
    [mode, a, b, setMode],
  );

  const loadFolder = (files: File[], side: 'a' | 'b') => {
    const first = files[0]?.webkitRelativePath?.split('/')[0] || `${files.length} files`;
    (side === 'a' ? setA : setB)({ name: first, text: '', bytes: null, size: files.reduce((n, f) => n + f.size, 0), files });
  };

  const swap = () => {
    setA(b);
    setB(a);
  };
  const clear = () => {
    setA(emptyInput(''));
    setB(emptyInput(''));
    setBase(emptyInput(''));
    setOutcome(null);
    setNote('');
    setNotes([]);
    setProject(null);
  };
  const sample = SAMPLES[mode];
  const useSample = () => {
    if (!sample) return;
    setA(textInput(sample.nameA, sample.a));
    setB(textInput(sample.nameB, sample.b));
    if (sample.base) setBase(textInput('base.conf', sample.base));
    if (mode === 'table') setTableS((x) => ({ ...x, keysText: 'id' }));
  };

  // the whole page accepts two dropped files at once
  const onDropBoth = (e: React.DragEvent) => {
    const files = [...e.dataTransfer.files];
    if (files.length === 2 && !FILE_MODES.includes(mode)) {
      e.preventDefault();
      e.stopPropagation();
      void load(files[0], 'a').then(() => load(files[1], 'b'));
    }
  };

  /* ---------- derived ---------- */

  const structFormat: StructFormat = useMemo(() => {
    if (structS.format !== 'auto') return structS.format;
    const byName = (n: string) => (/\.toml$/i.test(n) ? 'toml' : /(?:^|\.)env(?:\.|$)/i.test(n) ? 'env' : /\.ya?ml$/i.test(n) ? 'yaml' : /\.json5?c?$/i.test(n) ? 'json' : /\.(?:xml|svg|xsd|plist)$/i.test(n) ? 'xml' : null);
    const guess = byName(a.name) ?? byName(b.name) ?? sniffStructured(a.text) ?? sniffStructured(b.text);
    if (mode === 'xml') return 'xml';
    if (mode === 'json') return guess === 'json' || !guess ? 'json' : guess;
    return guess && guess !== 'json' && guess !== 'xml' ? guess : 'yaml';
  }, [structS.format, a.name, b.name, a.text, b.text, mode]);

  const lang = useMemo(() => (textS.lang !== 'auto' ? textS.lang : (langFromName(a.name) ?? langFromName(b.name) ?? detectLang(b.text || a.text)).id), [textS.lang, a.name, b.name, a.text, b.text]);

  /* ---------- history ---------- */

  useEffect(() => {
    if (!outcome?.history) return;
    const t = setTimeout(() => {
      saveHistory({ mode, nameA: a.name || 'First', nameB: b.name || 'Second', headline: outcome.summary.headline, settings: { mode, rules, ...((outcome.history?.settings as object) ?? {}) }, textA: outcome.history?.textA, textB: outcome.history?.textB })
        .then((saved) => saved && setHistoryTick((x) => x + 1))
        .catch(() => undefined);
    }, 2500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [outcome]);

  const openHistory = (e: HistoryEntry) => {
    const st = (e.settings ?? {}) as { rules?: Rules };
    setMode(e.mode as Mode);
    if (st.rules) setRules({ ...defaultRules(), ...st.rules });
    if (e.textA !== undefined) setA(textInput(e.nameA, e.textA));
    if (e.textB !== undefined) setB(textInput(e.nameB, e.textB));
    setNote(e.textA === undefined ? 'Settings restored. Contents were not kept; add the files again.' : '');
  };

  /* ---------- notes and projects ---------- */

  const noted = useMemo(() => new Set(notes.map((n) => n.anchor).filter(Boolean)), [notes]);
  const noteOn = useCallback((anchor: NoteAnchor) => {
    setNotePick(anchor.key);
    setTab('notes');
  }, []);
  // reports carry the notes as their last section
  const reported = useMemo<Outcome | null>(() => {
    if (!outcome || !notes.length) return outcome;
    return {
      ...outcome,
      report: () => {
        const r = outcome.report();
        return { ...r, sections: [...r.sections, { kind: 'table', title: 'Notes', ...notesTable(notes, outcome.anchors) }] };
      },
    };
  }, [outcome, notes]);

  const snapshot = (id: string | null, name: string): Project => {
    const keep = (i: Input): ProjectInput => ({ name: i.name, text: i.text, bytes: i.bytes, size: i.size, encoding: i.encoding, eol: i.eol });
    const now = new Date().toISOString();
    return {
      id: id ?? newId(),
      name,
      created: id && project?.id === id ? project.created : now,
      updated: now,
      mode,
      settings: { rules, textS, structS, tableS, logS, htmlS, docS, pdfS, imageS, folderS },
      inputs: { a: keep(a), b: keep(b), ...(mode === 'merge' ? { base: keep(base) } : {}) },
      notes,
    };
  };
  const openProject = (p: Project) => {
    const st = p.settings as Partial<{ rules: Rules; textS: TextSettings; structS: StructSettings; tableS: TableSettings; logS: LogSettings; htmlS: HtmlSettings; docS: DocSettings; pdfS: PdfSettings; imageS: ImageSettings; folderS: FolderSettings }>;
    setMode(p.mode as Mode);
    setRules({ ...defaultRules(), ...st.rules });
    setTextS({ ...defaultTextSettings(), ...st.textS });
    setStructS({ ...defaultStructSettings(), ...st.structS });
    setTableS({ ...defaultTableSettings(), ...st.tableS });
    setLogS({ ...defaultLogSettings(), ...st.logS });
    setHtmlS({ ...defaultHtmlSettings(), ...st.htmlS });
    setDocS({ ...defaultDocSettings(), ...st.docS });
    setPdfS({ ...defaultPdfSettings(), ...st.pdfS });
    setImageS({ ...defaultImageSettings(), ...st.imageS });
    setFolderS({ ...defaultFolderSettings(), ...st.folderS });
    setA({ ...p.inputs.a });
    setB({ ...p.inputs.b });
    setBase(p.inputs.base ? { ...p.inputs.base } : emptyInput(''));
    setNotes(p.notes);
    setNotePick('');
    setProject({ id: p.id, name: p.name, created: p.created });
    setNote('');
  };
  const projectWarning =
    mode === 'batch'
      ? 'Batch file pairs are not kept in a project; only the settings are.'
      : a.files?.length || b.files?.length
        ? 'Folders picked from disk are not kept in a project. Open them as ZIP files to keep them.'
        : undefined;

  /* ---------- full screen ---------- */

  useEffect(() => {
    const on = () => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  const toggleFull = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void root.current?.requestFullscreen?.().catch(() => undefined);
  };

  /* ---------- hand-offs out ---------- */

  const sends = useMemo(() => {
    const out: { label: string; run: () => Promise<string> }[] = [];
    if (mode === 'json' && b.text) out.push({ label: 'Second file in JSON Studio', run: () => sendHandoff({ from: 'diff-checker', to: 'json-formatter', colors: [], text: b.text, textName: b.name || 'document.json' }) });
    if (mode === 'table' && b.text && !b.bytes) out.push({ label: 'Second table in Data Converter', run: () => sendHandoff({ from: 'diff-checker', to: 'data-converter', colors: [], text: b.text, textName: b.name || 'data.csv' }) });
    if (mode === 'table' && outcome) out.push({ label: 'Changes in Data Converter', run: async () => sendHandoff({ from: 'diff-checker', to: 'data-converter', colors: [], text: String(await outcome.extras[0].make()), textName: 'table-changes.csv' }) });
    if (mode === 'pdf' && b.bytes) out.push({ label: 'Both PDFs in Merge PDF', run: () => sendHandoff({ from: 'diff-checker', to: 'merge-pdf', colors: [], files: [new Blob([a.bytes as BlobPart]), new Blob([b.bytes as BlobPart])], fileNames: [a.name, b.name] }) });
    return out;
  }, [mode, a, b, outcome]);

  /* ---------- view ---------- */

  const view = (() => {
    switch (mode) {
      case 'text':
      case 'code':
        return <TextView a={a} b={b} rules={rules} code={mode === 'code'} s={textS} set={(p) => setTextS((x) => ({ ...x, ...p }))} lang={lang} onOutcome={onOutcome} noted={noted} onNote={noteOn} />;
      case 'json':
      case 'xml':
      case 'yaml':
        return <StructView a={a} b={b} s={structS} set={(p) => setStructS((x) => ({ ...x, ...p }))} format={structFormat} onOutcome={onOutcome} />;
      case 'table':
        return <TableView a={a} b={b} s={tableS} set={(p) => setTableS((x) => ({ ...x, ...p }))} onOutcome={onOutcome} />;
      case 'log':
        return <LogView a={a} b={b} s={logS} set={(p) => setLogS((x) => ({ ...x, ...p }))} rules={rules} onOutcome={onOutcome} />;
      case 'html':
        return <HtmlView a={a} b={b} s={htmlS} set={(p) => setHtmlS((x) => ({ ...x, ...p }))} onOutcome={onOutcome} />;
      case 'binary':
        return <BinaryView a={a} b={b} onOutcome={onOutcome} />;
      case 'merge':
        return <MergeView base={base} a={a} b={b} onOutcome={onOutcome} />;
      case 'docx':
        return <DocView a={a} b={b} s={docS} set={(p) => setDocS((x) => ({ ...x, ...p }))} onOutcome={onOutcome} />;
      case 'pdf':
        return <PdfView a={a} b={b} s={pdfS} set={(p) => setPdfS((x) => ({ ...x, ...p }))} onOutcome={onOutcome} />;
      case 'image':
        return <ImageView a={a} b={b} s={imageS} set={(p) => setImageS((x) => ({ ...x, ...p }))} onOutcome={onOutcome} />;
      case 'folder':
        return <FolderView a={a} b={b} s={folderS} set={(p) => setFolderS((x) => ({ ...x, ...p }))} onOutcome={onOutcome} />;
      case 'batch':
        return (
          <BatchView
            a={a}
            b={b}
            onOutcome={onOutcome}
            onOpen={(m, x, y) => {
              const asInput = (v: { name: string; bytes: Uint8Array }): Input => {
                const d = detectFile(v.name, v.bytes);
                return d.text && !binaryDoc(v.name, v.bytes) ? { ...textInput(v.name, new TextDecoder().decode(v.bytes)), bytes: m === 'binary' ? v.bytes : null } : { name: v.name, text: '', bytes: v.bytes, size: v.bytes.length };
              };
              setA(asInput(x));
              setB(asInput(y));
              setMode(m);
            }}
          />
        );
    }
  })();

  const textMode = TEXT_MODES.includes(mode);
  const slotHint: Partial<Record<Mode, string>> = { pdf: 'Drop a PDF', image: 'Drop an image', folder: 'Drop a ZIP or choose a folder', batch: 'Choose a folder or drop a ZIP', binary: 'Drop any file' };
  const inputs = textMode ? (
    <div className={cn('flex shrink-0 flex-col border-b border-gray-100 dark:border-white/10 md:flex-row', mode === 'merge' ? 'h-[40%]' : 'h-[34%]')}>
      <SideBox id="diff-a" label={mode === 'merge' ? 'Mine' : 'First'} input={a} mode={mode} onText={(t) => setA((x) => ({ ...x, text: t, bytes: binaryDoc(x.name, x.bytes) ? null : x.bytes, size: t.length }))} onFile={(f) => load(f, 'a')} onClear={() => setA(emptyInput(''))} />
      {mode === 'merge' && (
        <div className="flex min-h-0 min-w-0 flex-1 border-t border-dashed border-gray-200 dark:border-white/10 md:border-l md:border-t-0">
          <SideBox id="diff-base" label="Base (common ancestor)" input={base} mode={mode} onText={(t) => setBase((x) => ({ ...x, text: t, size: t.length }))} onFile={(f) => load(f, 'base')} onClear={() => setBase(emptyInput(''))} />
        </div>
      )}
      <div className="flex min-h-0 min-w-0 flex-1 border-t border-dashed border-gray-200 dark:border-white/10 md:border-l md:border-t-0">
        <SideBox id="diff-b" label={mode === 'merge' ? 'Theirs' : 'Second'} input={b} mode={mode} onText={(t) => setB((x) => ({ ...x, text: t, bytes: binaryDoc(x.name, x.bytes) ? null : x.bytes, size: t.length }))} onFile={(f) => load(f, 'b')} onClear={() => setB(emptyInput(''))} />
      </div>
    </div>
  ) : (
    <div className="grid shrink-0 grid-cols-1 gap-2 border-b border-gray-100 p-3 dark:border-white/10 sm:grid-cols-2">
      {(['a', 'b'] as const).map((side) => (
        <FileSlot
          key={side}
          label={side === 'a' ? 'First' : 'Second'}
          input={side === 'a' ? a : b}
          accept={ACCEPT[mode]}
          hint={slotHint[mode]}
          folder={mode === 'folder' || mode === 'batch'}
          onFolder={(files) => loadFolder(files, side)}
          onFile={(f) => load(f, side)}
          onClear={() => (side === 'a' ? setA : setB)(emptyInput(''))}
          className="min-h-[104px]"
        />
      ))}
    </div>
  );

  const optionsPanel = (() => {
    const rulesPanel = <RulesPanel rules={rules} set={setRules} code={mode === 'code'} />;
    switch (mode) {
      case 'text':
      case 'code':
        return (
          <>
            <TextOptions s={textS} set={(p) => setTextS((x) => ({ ...x, ...p }))} code={mode === 'code'} detected={lang} />
            {rulesPanel}
          </>
        );
      case 'log':
        return (
          <>
            <LogOptionsPanel s={logS} set={(p) => setLogS((x) => ({ ...x, ...p }))} />
            {rulesPanel}
          </>
        );
      case 'json':
      case 'xml':
      case 'yaml':
        return <StructOptions s={structS} set={(p) => setStructS((x) => ({ ...x, ...p }))} detected={structFormat} />;
      case 'table':
        return <TableOptionsPanel s={tableS} set={(p) => setTableS((x) => ({ ...x, ...p }))} />;
      case 'image':
        return <ImageOptionsPanel s={imageS} set={(p) => setImageS((x) => ({ ...x, ...p }))} />;
      case 'pdf':
        return <PdfOptionsPanel s={pdfS} set={(p) => setPdfS((x) => ({ ...x, ...p }))} />;
      case 'folder':
        return <FolderOptionsPanel s={folderS} set={(p) => setFolderS((x) => ({ ...x, ...p }))} />;
      default:
        return <p className="text-sm text-gray-500 dark:text-gray-400">This mode has no extra options.</p>;
    }
  })();

  const has = !!(a.text || a.bytes || a.files || b.text || b.bytes || b.files || base.text);
  const quickReport = () => {
    if (!reported) return;
    const r = reported.report();
    saveText(reportHtml(r), `${safeName(r.title)}.html`, 'text/html;charset=utf-8');
  };

  return (
    <div
      className={full ? 'h-screen w-full overflow-auto bg-white p-2 dark:bg-[#0b0b0b] [&_[data-editor]]:lg:h-[calc(100vh-16px)]' : 'w-full'}
      ref={root}
      onDrop={onDropBoth} onDragOver={(e) => e.preventDefault()}>
      <SEOHelmet
        title="Diff Checker — Compare Text, Code, JSON, Excel, PDF, Word, Images and Folders"
        description="Compare two versions of text, code, JSON, XML, YAML, CSV or Excel, PDF, Word, images, HTML, logs, folders, ZIP or binary files. Three-way merge, batch compare, reports. Runs in your browser; nothing is uploaded."
      />
      <Editor
        rail="top"
        hints="info"
        fill
        aspect={1.4}
        tab={tab}
        onTab={setTab}
        tabs={[
          { id: 'mode', label: 'Mode', icon: LayoutGrid, content: <ModePanel mode={mode} setMode={setMode} recommended={recommended} /> },
          { id: 'options', label: 'Options', icon: SlidersHorizontal, content: optionsPanel },
          { id: 'summary', label: 'Summary', icon: BarChart3, content: <SummaryPanel summary={outcome?.summary ?? null} /> },
          { id: 'notes', label: notes.length ? `Notes (${notes.length})` : 'Notes', icon: MessageSquareText, content: <NotesPanel anchors={outcome?.anchors} notes={notes} setNotes={setNotes} pick={notePick} setPick={setNotePick} hasResult={!!outcome} /> },
          { id: 'export', label: 'Export', icon: Download, content: <ExportPanel outcome={reported} sends={sends} /> },
          {
            id: 'history',
            label: 'Saved',
            icon: History,
            content: (
              <>
                <ProjectsPanel snapshot={snapshot} current={project} defaultName={`${a.name || 'First'} vs ${b.name || 'Second'}`} onOpen={openProject} onSaved={(p) => setProject({ id: p.id, name: p.name, created: p.created })} warning={projectWarning} />
                <HistoryPanel onOpen={openHistory} refresh={historyTick} />
              </>
            ),
          },
        ]}
        canvas={
          <div className="absolute inset-0 flex flex-col bg-white dark:bg-[#141414]">
            {(note || recommended) && (
              <div className="flex shrink-0 items-center gap-2 border-b border-gray-100 bg-ft-mist/70 px-3 py-1.5 text-[13px] text-gray-700 dark:border-white/10 dark:bg-white/5 dark:text-gray-200" role="status">
                <span className="min-w-0 flex-1">{note || `These look like ${modeInfo(recommended!).name} files.`}</span>
                {recommended && (
                  <button type="button" className="font-semibold text-ft-purple hover:underline" onClick={() => setMode(recommended)}>
                    Compare as {modeInfo(recommended).name}
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Dismiss"
                  className="text-gray-400 hover:text-ft-ink"
                  onClick={() => {
                    setNote('');
                    setRecommended(null);
                  }}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}
            {inputsOpen && inputs}
            <div className="min-h-0 flex-1">{view}</div>
          </div>
        }
        toolbar={
          <>
            <span className="hidden text-xs font-medium text-gray-500 md:inline">{modeInfo(mode).name}</span>
            <button type="button" className={toolbarSecondary} onClick={() => setInputsOpen((x) => !x)} aria-label={inputsOpen ? 'Hide the inputs' : 'Show the inputs'} aria-pressed={!inputsOpen}>
              {inputsOpen ? <PanelTopClose className="h-4 w-4" /> : <PanelTopOpen className="h-4 w-4" />}
              <span className="hidden sm:inline">{inputsOpen ? 'Hide inputs' : 'Inputs'}</span>
            </button>
            <button type="button" className={toolbarSecondary} onClick={swap} disabled={!has || mode === 'merge'} aria-label="Swap the two sides">
              <ArrowLeftRight className="h-4 w-4" />
              <span className="hidden sm:inline">Swap</span>
            </button>
            {has ? (
              <button type="button" className={toolbarSecondary} onClick={clear} aria-label="Clear both sides">
                <X className="h-4 w-4" />
                <span className="hidden sm:inline">Clear</span>
              </button>
            ) : sample ? (
              <button type="button" className={toolbarSecondary} onClick={useSample}>
                Sample
              </button>
            ) : null}
            <button type="button" className={toolbarSecondary} onClick={toggleFull} aria-label={full ? 'Leave full screen' : 'Full screen'}>
              {full ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
          </>
        }
        actions={
          <>
            <button type="button" className={toolbarSecondary} onClick={quickReport} disabled={!outcome} aria-label="Download an HTML report">
              <Download className="h-4 w-4" />
              <span className="hidden sm:inline">Report</span>
            </button>
            {outcome?.copy !== undefined && <CopyAction text={outcome.copy} label="Copy" />}
          </>
        }
        footer={outcome?.footer ?? 'Compared on your device. Nothing is uploaded.'}
      />
    </div>
  );
}
