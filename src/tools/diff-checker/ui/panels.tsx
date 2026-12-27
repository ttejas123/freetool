'use client';

/* The Diff Checker's side panels: mode, ignore rules and options per mode, summary, export, history. */
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Download, Pin, PinOff, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { MODES, type Mode } from '@/lib/compare/detect';
import { PRESETS, activeRuleNames, defaultRules, patternProblemOf, withPreset, type Rules } from '@/lib/compare/rules';
import { STRUCT_PRESETS, type StructFormat } from '@/lib/compare/structure';
import { LANGS } from '@/lib/compare/code';
import { LEVELS } from '@/lib/compare/logs';
import { reportCsv, reportHtml, reportJson, reportMarkdown, reportPdf, reportText, reportZip, safeName } from '@/lib/compare/report';
import { summaryText, type Summary } from '@/lib/compare/summary';
import { clearHistory, deleteHistory, listHistory, pinHistory, readPrefs, writePrefs, type HistoryEntry, type HistoryPrefs } from '@/lib/compare/history';
import { sendHandoff } from '@/lib/handoff/client';
import { PanelSection } from '@/components/tools/Editor';
import { Choice, Note, ResetButton, Toggle, smallButton } from '@/components/tools/PanelControls';
import { fieldClass } from '@/components/tools/Studio';
import { saveText } from '@/components/tools/TextKit';
import { saveBytes } from './kit';
import type { Outcome } from './useJob';
import type { TextSettings } from './TextView';
import type { StructSettings } from './StructView';
import type { TableSettings } from './TableView';
import type { LogSettings } from './LogView';
import type { ImageSettings } from './ImageView';
import type { FolderSettings } from './FolderView';
import type { PdfSettings } from './PdfView';

const area = cn(fieldClass, 'h-24 py-2 font-mono text-[13px] leading-snug');
const field = cn(fieldClass, 'h-10');

/* ---------------- mode ---------------- */

export const ModePanel = ({ mode, setMode, recommended }: { mode: Mode; setMode: (m: Mode) => void; recommended: Mode | null }) => (
  <PanelSection title="What are you comparing?">
    <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Comparison mode">
      {MODES.map((m) => (
        <button
          key={m.id}
          type="button"
          role="radio"
          aria-checked={mode === m.id}
          onClick={() => setMode(m.id)}
          className={cn(
            'rounded-xl border px-2.5 py-2 text-left transition-colors',
            mode === m.id ? 'border-ft-purple bg-ft-lilac dark:border-ft-violet dark:bg-ft-purple/20' : 'border-gray-200 hover:border-gray-900 dark:border-white/15 dark:hover:border-white',
          )}
        >
          <span className={cn('block text-sm font-semibold', mode === m.id ? 'text-ft-purple dark:text-ft-violet' : 'text-ft-ink dark:text-white')}>
            {m.name}
            {recommended === m.id && mode !== m.id && <span className="ml-1 text-[10px] font-medium text-ft-purple">suggested</span>}
          </span>
          <span className="block truncate text-[11px] text-gray-500 dark:text-gray-400">{m.hint}</span>
        </button>
      ))}
    </div>
  </PanelSection>
);

/* ---------------- rules ---------------- */

const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);

export const RulesPanel = ({ rules, set, code }: { rules: Rules; set: (r: Rules) => void; code?: boolean }) => {
  // a draft is kept only while a typed pattern cannot be used yet
  const [draft, setDraft] = useState<string | null>(null);
  const regexText = draft ?? rules.regex.join('\n');
  const problems = lines(regexText).map(patternProblemOf).filter(Boolean);
  const patch = (p: Partial<Rules>) => set({ ...rules, ...p });
  const on = activeRuleNames(rules);
  return (
    <>
      <PanelSection title="Presets" action={<ResetButton onClick={() => set(defaultRules())} disabled={!on.length} />}>
        <div className="grid grid-cols-2 gap-1.5">
          {PRESETS.map((p) => (
            <button key={p.id} type="button" className={cn(smallButton, 'h-auto flex-col items-start py-2 text-left')} onClick={() => set(withPreset(p))} title={p.hint}>
              <span>{p.name}</span>
              <span className="text-[11px] font-normal text-gray-500">{p.hint}</span>
            </button>
          ))}
        </div>
      </PanelSection>
      <PanelSection title="Ignore" hint="The original text is never changed; these only decide what counts as a difference.">
        <Toggle label="Spacing" checked={rules.whitespace} onChange={(v) => patch({ whitespace: v })} hint="Runs of spaces and tabs count as one" />
        <Toggle label="Indentation" checked={rules.indentation} onChange={(v) => patch({ indentation: v })} />
        <Toggle label="Trailing spaces" checked={rules.trailing} onChange={(v) => patch({ trailing: v })} />
        <Toggle label="Blank lines" checked={rules.blankLines} onChange={(v) => patch({ blankLines: v })} />
        <Toggle label="Capital letters" checked={rules.case} onChange={(v) => patch({ case: v })} />
        <Toggle label="Line endings (CRLF / LF)" checked={rules.lineEndings} onChange={(v) => patch({ lineEndings: v })} />
        <Toggle label="Punctuation" checked={rules.punctuation} onChange={(v) => patch({ punctuation: v })} />
        <Toggle label="Comments" checked={rules.comments} onChange={(v) => patch({ comments: v })} hint={code ? 'Uses the language’s comment style' : 'Lines starting with #, //, -- and block comments'} />
        <Toggle label="Line order" checked={rules.lineOrder} onChange={(v) => patch({ lineOrder: v })} hint="Compare sorted lines, for lists where order doesn’t matter" />
        <Toggle label="Timestamps" checked={rules.timestamps} onChange={(v) => patch({ timestamps: v })} hint="2024-03-10T12:34:56Z, 12:34:56, Unix times…" />
        <Toggle label="UUIDs" checked={rules.uuids} onChange={(v) => patch({ uuids: v })} />
        <Toggle label="Request and session IDs" checked={rules.ids} onChange={(v) => patch({ ids: v })} hint="request_id=…, long hex tokens" />
      </PanelSection>
      <PanelSection title="Numbers">
        <label className="block text-sm text-gray-600 dark:text-gray-300">
          Equal when closer than
          <input
            type="number"
            min={0}
            step="any"
            value={rules.tolerance ?? ''}
            placeholder="exact"
            onChange={(e) => patch({ tolerance: e.target.value === '' ? null : Math.max(0, +e.target.value) })}
            className={cn(field, 'mt-1')}
            aria-label="Number tolerance"
          />
        </label>
      </PanelSection>
      <PanelSection title="Your own rules" hint="One per line.">
        <label className="block text-sm text-gray-600 dark:text-gray-300">
          Words to ignore
          <textarea className={cn(area, 'mt-1')} value={rules.words.join('\n')} onChange={(e) => patch({ words: lines(e.target.value) })} placeholder={'DRAFT\nConfidential'} />
        </label>
        <label className="mt-3 block text-sm text-gray-600 dark:text-gray-300">
          Skip lines containing
          <textarea className={cn(area, 'mt-1')} value={rules.lines.join('\n')} onChange={(e) => patch({ lines: lines(e.target.value) })} placeholder={'Generated on\nLast modified'} />
        </label>
        <label className="mt-3 block text-sm text-gray-600 dark:text-gray-300">
          Patterns to ignore (regular expressions)
          <textarea
            className={cn(area, 'mt-1')}
            value={regexText}
            onChange={(e) => {
              const ok = lines(e.target.value).every((x) => !patternProblemOf(x));
              setDraft(ok && lines(e.target.value).join('\n') === e.target.value.trim() ? null : e.target.value);
              if (ok) patch({ regex: lines(e.target.value) });
            }}
            placeholder={'build #\\d+\nv\\d+\\.\\d+\\.\\d+'}
          />
        </label>
        {problems.length > 0 && <Note tone="warn">{problems[0]}</Note>}
        <p className="mt-2 text-xs text-gray-500">Patterns are checked for slow constructs before use.</p>
      </PanelSection>
      <PanelSection title="Replace before comparing" hint="E.g. map an old domain to a new one.">
        {rules.replacements.map((r, i) => (
          <div key={i} className="mb-2 grid grid-cols-[1fr_1fr_auto] gap-1.5">
            <input aria-label="Find" className={field} value={r.find} onChange={(e) => patch({ replacements: rules.replacements.map((x, k) => (k === i ? { ...x, find: e.target.value } : x)) })} placeholder="Find" />
            <input aria-label="Replace with" className={field} value={r.replace} onChange={(e) => patch({ replacements: rules.replacements.map((x, k) => (k === i ? { ...x, replace: e.target.value } : x)) })} placeholder="Replace with" />
            <button type="button" className={smallButton} aria-label="Remove replacement" onClick={() => patch({ replacements: rules.replacements.filter((_, k) => k !== i) })}>
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))}
        <button type="button" className={smallButton} onClick={() => patch({ replacements: [...rules.replacements, { find: '', replace: '', regex: false }] })}>
          Add a replacement
        </button>
      </PanelSection>
    </>
  );
};

/* ---------------- options per mode ---------------- */

export const TextOptions = ({ s, set, code, detected }: { s: TextSettings; set: (p: Partial<TextSettings>) => void; code: boolean; detected: string }) => (
  <PanelSection title="View">
    <Choice
      label="Unchanged lines around changes"
      value={s.context}
      onChange={(v) => set({ context: v })}
      options={[
        { value: 1, label: '1' },
        { value: 3, label: '3' },
        { value: 10, label: '10' },
        { value: -1, label: 'All' },
      ]}
    />
    <Toggle label="Wrap long lines" checked={s.wrap} onChange={(v) => set({ wrap: v })} />
    <Choice
      label="Text size"
      value={s.fontSize}
      onChange={(v) => set({ fontSize: v })}
      options={[
        { value: 11, label: 'Small' },
        { value: 12.5, label: 'Medium' },
        { value: 15, label: 'Large' },
      ]}
    />
    <Choice
      label="Tab width"
      value={s.tabSize}
      onChange={(v) => set({ tabSize: v })}
      options={[
        { value: 2, label: '2' },
        { value: 4, label: '4' },
        { value: 8, label: '8' },
      ]}
    />
    {code && (
      <label className="mt-2 block text-sm text-gray-600 dark:text-gray-300">
        Language
        <select className={cn(field, 'mt-1')} value={s.lang} onChange={(e) => set({ lang: e.target.value })}>
          <option value="auto">Detect ({LANGS.find((l) => l.id === detected)?.name ?? 'Plain text'})</option>
          {LANGS.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </label>
    )}
  </PanelSection>
);

export const StructOptions = ({ s, set, detected }: { s: StructSettings; set: (p: Partial<StructSettings>) => void; detected: StructFormat }) => (
  <>
    <PanelSection title="Format">
      <select className={field} aria-label="Format" value={s.format} onChange={(e) => set({ format: e.target.value as StructSettings['format'] })}>
        <option value="auto">Detect ({detected.toUpperCase()})</option>
        <option value="json">JSON (comments and trailing commas allowed)</option>
        <option value="yaml">YAML (several documents allowed)</option>
        <option value="toml">TOML</option>
        <option value="env">.env</option>
        <option value="xml">XML</option>
      </select>
    </PanelSection>
    <PanelSection title="Presets">
      <div className="grid gap-1.5">
        {STRUCT_PRESETS.map((p) => (
          <button key={p.id} type="button" className={cn(smallButton, 'h-auto flex-col items-start py-2 text-left')} onClick={() => set({ ignoreText: p.ignore.join('\n'), arrays: p.arrays ?? s.arrays, arrayKey: p.arrayKey ?? s.arrayKey, keyDocs: p.id === 'k8s' ? true : s.keyDocs })}>
            <span>{p.name}</span>
            <span className="text-[11px] font-normal text-gray-500">{p.hint}</span>
          </button>
        ))}
      </div>
    </PanelSection>
    <PanelSection title="Lists">
      <Choice
        value={s.arrays ?? 'index'}
        onChange={(v) => set({ arrays: v })}
        options={[
          { value: 'index', label: 'By position' },
          { value: 'key', label: 'By key' },
          { value: 'unordered', label: 'Any order' },
        ]}
      />
      {s.arrays === 'key' && <input className={field} aria-label="Key field" value={s.arrayKey ?? ''} onChange={(e) => set({ arrayKey: e.target.value })} placeholder="Key field (default: id, _id, key, name)" />}
    </PanelSection>
    <PanelSection title="Ignore paths" hint="One per line: user.updatedAt, /items/*/id, **.timestamp">
      <textarea className={area} aria-label="Paths to ignore" value={s.ignoreText} onChange={(e) => set({ ignoreText: e.target.value })} placeholder={'**.updatedAt\nmeta.requestId'} />
    </PanelSection>
    <PanelSection title="Values">
      <Toggle label="Ignore capitals in text" checked={!!s.ignoreCase} onChange={(v) => set({ ignoreCase: v })} />
      <Toggle label={'"1" equals 1, "true" equals true'} checked={!!s.looseTypes} onChange={(v) => set({ looseTypes: v })} />
      <Toggle label="Count key order as a change" checked={!!s.keyOrder} onChange={(v) => set({ keyOrder: v })} />
      <Toggle label="Match YAML documents by kind and name" checked={!!s.keyDocs} onChange={(v) => set({ keyDocs: v })} hint="For Kubernetes and Compose files" />
      <Toggle label="XML namespaces by URI" checked={s.xml?.namespaces !== false} onChange={(v) => set({ xml: { ...s.xml, namespaces: v } })} hint="ns1:item and ns2:item are equal when both prefixes mean the same URI" />
      <label className="mt-2 block text-sm text-gray-600 dark:text-gray-300">
        Numbers equal when closer than
        <input type="number" min={0} step="any" className={cn(field, 'mt-1')} value={s.tolerance ?? ''} placeholder="exact" onChange={(e) => set({ tolerance: e.target.value === '' ? undefined : Math.max(0, +e.target.value) })} />
      </label>
    </PanelSection>
  </>
);

export const TableOptionsPanel = ({ s, set }: { s: TableSettings; set: (p: Partial<TableSettings>) => void }) => (
  <>
    <PanelSection title="Match rows" hint="Key columns identify a row, so moved rows are not changes.">
      <input className={field} aria-label="Key columns" value={s.keysText} onChange={(e) => set({ keysText: e.target.value })} placeholder="Key columns, e.g. id or region, sku" />
      <Toggle label="First row is the header" checked={s.header} onChange={(v) => set({ header: v })} />
      <Choice
        label="Match columns"
        value={s.columns}
        onChange={(v) => set({ columns: v })}
        options={[
          { value: 'name', label: 'By name' },
          { value: 'position', label: 'By position' },
        ]}
      />
    </PanelSection>
    <PanelSection title="Compare">
      <Choice
        value={s.compare}
        onChange={(v) => set({ compare: v })}
        options={[
          { value: 'values', label: 'Values' },
          { value: 'formulas', label: 'Formulas' },
          { value: 'both', label: 'Both' },
        ]}
      />
      <p className="text-xs text-gray-500">Values are the results saved in the file. Formulas are compared as text and never run or recalculated.</p>
      <Toggle label="Number formats" checked={s.formats} onChange={(v) => set({ formats: v })} />
      <Toggle label="Trim spaces" checked={s.trim} onChange={(v) => set({ trim: v })} />
      <Toggle label="Ignore capitals" checked={s.ignoreCase} onChange={(v) => set({ ignoreCase: v })} />
      <Toggle label="Numbers as numbers" checked={s.numbers} onChange={(v) => set({ numbers: v })} hint="1,234.50 equals 1234.5; 00123 stays text" />
      <Choice
        label="Dates"
        value={s.dates || 'off'}
        onChange={(v) => set({ dates: v === 'off' ? false : (v as 'dmy' | 'mdy') })}
        options={[
          { value: 'off', label: 'As text' },
          { value: 'dmy', label: 'Day first' },
          { value: 'mdy', label: 'Month first' },
        ]}
      />
      <label className="mt-2 block text-sm text-gray-600 dark:text-gray-300">
        Numbers equal when closer than
        <input type="number" min={0} step="any" className={cn(field, 'mt-1')} value={s.tolerance ?? ''} placeholder="exact" onChange={(e) => set({ tolerance: e.target.value === '' ? null : Math.max(0, +e.target.value) })} />
      </label>
      <input className={cn(field, 'mt-2')} aria-label="Columns to ignore" value={s.ignoreColumnsText} onChange={(e) => set({ ignoreColumnsText: e.target.value })} placeholder="Columns to ignore, e.g. updated" />
    </PanelSection>
    <PanelSection title="CSV">
      <select className={field} aria-label="Delimiter" value={s.delimiter} onChange={(e) => set({ delimiter: e.target.value })}>
        <option value="">Detect delimiter</option>
        <option value=",">Comma</option>
        <option value={'\t'}>Tab</option>
        <option value=";">Semicolon</option>
        <option value="|">Pipe</option>
      </select>
    </PanelSection>
  </>
);

export const LogOptionsPanel = ({ s, set }: { s: LogSettings; set: (p: Partial<LogSettings>) => void }) => (
  <PanelSection title="Logs">
    <p className="mb-2 text-sm text-gray-600 dark:text-gray-300">Levels to include</p>
    <div className="flex flex-wrap gap-1.5">
      {LEVELS.map((l) => (
        <button key={l} type="button" aria-pressed={s.levels.includes(l)} onClick={() => set({ levels: s.levels.includes(l) ? s.levels.filter((x) => x !== l) : [...s.levels, l] })} className={cn(smallButton, 'h-8 capitalize', s.levels.includes(l) && 'border-ft-purple bg-ft-lilac text-ft-purple')}>
          {l}
        </button>
      ))}
    </div>
    <p className="mt-1 text-xs text-gray-500">None chosen: all levels.</p>
    <Toggle label="Keep numbers in messages" checked={s.keepNumbers} onChange={(v) => set({ keepNumbers: v })} hint="Off: “User 17” and “User 42” count as the same message" />
    <input className={cn(field, 'mt-2')} aria-label="JSON message fields" value={s.keysText} onChange={(e) => set({ keysText: e.target.value })} placeholder="JSON message fields (default: msg, message, event)" />
  </PanelSection>
);

export const ImageOptionsPanel = ({ s, set }: { s: ImageSettings; set: (p: Partial<ImageSettings>) => void }) => (
  <PanelSection title="Pixels">
    <label className="block text-sm text-gray-600 dark:text-gray-300">
      Sensitivity: {s.threshold.toFixed(2)} (lower finds smaller changes)
      <input type="range" min={0} max={0.5} step={0.01} value={s.threshold} onChange={(e) => set({ threshold: +e.target.value })} className="mt-1 w-full" />
    </label>
    <Toggle label="Ignore anti-aliasing" checked={s.ignoreAA} onChange={(v) => set({ ignoreAA: v })} hint="Smoothed edges of text and shapes" />
    <Toggle label="Compare transparency" checked={s.alpha} onChange={(v) => set({ alpha: v })} />
    <Toggle label="Line up shifted images" checked={s.align} onChange={(v) => set({ align: v })} hint="Finds a move of up to 64 pixels" />
    <Choice
      label="Different sizes"
      value={s.size}
      onChange={(v) => set({ size: v })}
      options={[
        { value: 'pad', label: 'Keep sizes' },
        { value: 'fit', label: 'Scale to fit' },
      ]}
    />
    {s.ignore.length > 0 && (
      <button type="button" className={smallButton} onClick={() => set({ ignore: [] })}>
        Clear {s.ignore.length} ignored areas
      </button>
    )}
  </PanelSection>
);

export const PdfOptionsPanel = ({ s, set }: { s: PdfSettings; set: (p: Partial<PdfSettings>) => void }) => (
  <PanelSection title="Visual comparison">
    <label className="block text-sm text-gray-600 dark:text-gray-300">
      Sensitivity: {s.threshold.toFixed(2)}
      <input type="range" min={0} max={0.5} step={0.01} value={s.threshold} onChange={(e) => set({ threshold: +e.target.value })} className="mt-1 w-full" />
    </label>
  </PanelSection>
);

export const FolderOptionsPanel = ({ s, set }: { s: FolderSettings; set: (p: Partial<FolderSettings>) => void }) => (
  <PanelSection title="Filters" hint="One pattern per line: *.log, build/**, src/*.ts">
    <label className="block text-sm text-gray-600 dark:text-gray-300">
      Leave out
      <textarea className={cn(area, 'mt-1 h-32')} value={s.ignoreText} onChange={(e) => set({ ignoreText: e.target.value })} />
    </label>
    <label className="mt-2 block text-sm text-gray-600 dark:text-gray-300">
      Only these (empty: all)
      <textarea className={cn(area, 'mt-1')} value={s.includeText} onChange={(e) => set({ includeText: e.target.value })} placeholder={'*.ts\n*.json'} />
    </label>
  </PanelSection>
);

/* ---------------- summary ---------------- */

export const SummaryPanel = ({ summary }: { summary: Summary | null }) => {
  if (!summary) return <p className="text-sm text-gray-500 dark:text-gray-400">Compare two things to see a summary.</p>;
  return (
    <PanelSection hint="Written by fixed rules from the counted changes. Nothing is sent anywhere and no AI is used.">
      <p className="text-[15px] font-semibold text-ft-ink dark:text-white">{summary.headline}</p>
      {summary.points.length > 0 && (
        <ul className="mt-3 space-y-2">
          {summary.points.map((p, i) => (
            <li key={i} className={cn('rounded-lg px-3 py-2 text-sm', p.importance === 'high' ? 'bg-red-50 text-red-800 dark:bg-red-500/10 dark:text-red-200' : p.importance === 'medium' ? 'bg-amber-50 text-amber-900 dark:bg-amber-500/10 dark:text-amber-100' : 'bg-ft-mist text-gray-700 dark:bg-white/5 dark:text-gray-300')}>
              {p.text}
              {p.heuristic && <span className="ml-1 text-[11px] opacity-70">(pattern check)</span>}
            </li>
          ))}
        </ul>
      )}
      <button type="button" className={cn(smallButton, 'mt-3')} onClick={() => navigator.clipboard?.writeText(summaryText(summary)).catch(() => undefined)}>
        Copy summary
      </button>
    </PanelSection>
  );
};

/* ---------------- export ---------------- */

const loadFont = (file: string) => fetch(`/fonts/doc/${file}`).then(async (r) => new Uint8Array(await r.arrayBuffer()));

export const ExportPanel = ({ outcome, sends }: { outcome: Outcome | null; sends: { label: string; run: () => Promise<string> }[] }) => {
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const router = useRouter();
  if (!outcome) return <p className="text-sm text-gray-500 dark:text-gray-400">Compare two things to download a report.</p>;
  const base = () => safeName(outcome.report().title);
  const go = async (label: string, f: () => Promise<void> | void) => {
    setBusy(label);
    setErr('');
    try {
      await f();
    } catch (e) {
      setErr((e as Error).message || 'Could not make the file');
    } finally {
      setBusy('');
    }
  };
  const extrasFiles = async () => Object.fromEntries(await Promise.all(outcome.extras.map(async (x) => [x.name, await x.make()] as const)));
  const reports: [string, () => Promise<void> | void][] = [
    ['HTML report', () => saveText(reportHtml(outcome.report()), `${base()}.html`, 'text/html;charset=utf-8')],
    ['PDF report', async () => saveBytes(await reportPdf(outcome.report(), loadFont), `${base()}.pdf`, 'application/pdf')],
    ['Markdown', () => saveText(reportMarkdown(outcome.report()), `${base()}.md`, 'text/markdown;charset=utf-8')],
    ['Plain text', () => saveText(reportText(outcome.report()), `${base()}.txt`)],
    ['JSON', () => saveText(reportJson(outcome.report()), `${base()}.json`, 'application/json')],
    ['CSV', () => saveText(reportCsv(outcome.report()), `${base()}.csv`, 'text/csv;charset=utf-8')],
    ['Everything (ZIP)', async () => saveBytes(reportZip(outcome.report(), await extrasFiles(), await reportPdf(outcome.report(), loadFont).catch(() => undefined)), `${base()}.zip`, 'application/zip')],
  ];
  return (
    <>
      <PanelSection title="Report" hint="Made on this device. HTML reports contain no scripts; CSV cells are guarded against spreadsheet formulas.">
        <div className="grid grid-cols-2 gap-1.5">
          {reports.map(([label, f]) => (
            <button key={label} type="button" className={smallButton} disabled={!!busy} onClick={() => go(label, f)}>
              <Download className="h-4 w-4" /> {busy === label ? 'Making…' : label}
            </button>
          ))}
        </div>
      </PanelSection>
      {outcome.extras.length > 0 && (
        <PanelSection title="Other files">
          <div className="grid gap-1.5">
            {outcome.extras.map((x) => (
              <button
                key={x.label}
                type="button"
                className={cn(smallButton, 'justify-start')}
                disabled={!!busy}
                onClick={() =>
                  go(x.label, async () => {
                    const data = await x.make();
                    if (typeof data === 'string') saveText(data, x.name, `${x.type};charset=utf-8`);
                    else saveBytes(data, x.name, x.type);
                  })
                }
              >
                <Download className="h-4 w-4" /> {busy === x.label ? 'Making…' : x.label}
              </button>
            ))}
          </div>
        </PanelSection>
      )}
      {sends.length > 0 && (
        <PanelSection title="Open in another tool" hint="Handed over inside this browser; nothing is uploaded.">
          <div className="grid gap-1.5">
            {sends.map((x) => (
              <button key={x.label} type="button" className={cn(smallButton, 'justify-start')} onClick={() => go(x.label, async () => router.push(await x.run()))}>
                {x.label}
              </button>
            ))}
          </div>
        </PanelSection>
      )}
      {err && <Note tone="error">{err}</Note>}
    </>
  );
};

export { sendHandoff };

/* ---------------- history ---------------- */

export const HistoryPanel = ({ onOpen, refresh }: { onOpen: (e: HistoryEntry) => void; refresh: number }) => {
  const [prefs, setPrefs] = useState<HistoryPrefs>(() => (typeof window === 'undefined' ? { on: false, keepContents: false } : readPrefs()));
  const [list, setList] = useState<HistoryEntry[]>([]);
  const [err, setErr] = useState('');
  const load = () =>
    listHistory()
      .then(setList)
      .catch((e: Error) => setErr(e.message));
  useEffect(() => {
    if (prefs.on) void load();
  }, [prefs.on, refresh]);
  const update = (p: HistoryPrefs) => {
    setPrefs(p);
    writePrefs(p);
  };
  return (
    <>
      <PanelSection title="Recent comparisons" hint="Off by default. Kept only in this browser and never uploaded.">
        <Toggle label="Remember my comparisons" checked={prefs.on} onChange={(v) => update({ ...prefs, on: v })} />
        <Toggle label="Also keep file contents" checked={prefs.keepContents} onChange={(v) => update({ ...prefs, keepContents: v })} why={prefs.on ? undefined : 'history is off'} hint="Text up to 2 MB per side, so you can reopen it. Leave off for sensitive files." />
        {prefs.on && list.length > 0 && (
          <button
            type="button"
            className={cn(smallButton, 'mt-2')}
            onClick={async () => {
              await clearHistory();
              setList([]);
            }}
          >
            <Trash2 className="h-4 w-4" /> Clear all
          </button>
        )}
      </PanelSection>
      {err && <Note tone="error">{err}</Note>}
      {prefs.on && (
        <PanelSection>
          {list.length ? (
            <ul className="space-y-1.5">
              {list.map((e) => (
                <li key={e.id} className="rounded-lg border border-gray-100 p-2 text-[13px] dark:border-white/10">
                  <button type="button" className="block w-full text-left" onClick={() => onOpen(e)} title={e.textA !== undefined ? 'Open with contents' : 'Restore settings'}>
                    <span className="block truncate font-medium text-ft-ink dark:text-white">
                      {e.nameA} ↔ {e.nameB}
                    </span>
                    <span className="block truncate text-xs text-gray-500">
                      {e.mode} · {new Date(e.when).toLocaleString()} {e.textA !== undefined ? '· contents kept' : ''}
                    </span>
                    <span className="block truncate text-xs text-gray-500">{e.headline}</span>
                  </button>
                  <span className="mt-1 flex gap-1">
                    <button type="button" className="rounded p-1 text-gray-400 hover:text-ft-ink" aria-label={e.pinned ? 'Unpin' : 'Pin'} onClick={async () => (await pinHistory(e.id, !e.pinned), load())}>
                      {e.pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
                    </button>
                    <button type="button" className="rounded p-1 text-gray-400 hover:text-red-600" aria-label="Delete" onClick={async () => (await deleteHistory(e.id), load())}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-gray-500">Nothing yet.</p>
          )}
        </PanelSection>
      )}
    </>
  );
};
