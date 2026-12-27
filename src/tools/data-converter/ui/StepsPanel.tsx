'use client';

/*
 * Steps: a list of changes run in order on the cleaned table (filter, formulas, joins, group,
 * pivot, schema mapping…). Each step can be switched off, moved, copied, removed, or used as the
 * point to look at the data. Formulas use our own small language (lib/data/expr), never eval.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, Copy, Download, Eye, Plus, Trash2, Upload, X } from 'lucide-react';
import { InfoTip } from '@/components/tools/Editor';
import { Note, smallButton } from '@/components/tools/PanelControls';
import { Switch, fieldClass } from '@/components/tools/Studio';
import { cn } from '@/lib/utils';
import { AGG_WORD, type Agg, type Op, type OpBody, type OpReport } from '@/lib/data/ops';
import { FUNCTIONS } from '@/lib/data/expr';
import type { CastTo, DateOrder } from '@/lib/data/cast';
import { fromJsonSchema, toJsonSchema, type MapField, type MapSpec } from '@/lib/data/mapping';
import { columnCheck, makeRecipe, parseRecipe, recipeCode, recipeText, resolveFiles, RECIPE_MAX_BYTES, type CodeLang } from '@/lib/data/recipe';
import { tableName } from '@/lib/data/sql';
import type { Steps } from '@/lib/data/transform';
import { CopyAction } from '@/components/tools/TextKit';
import type { Ds } from './useDatasets';

const inputClass = cn(fieldClass, 'h-10 w-full text-sm px-3');
const labelClass = 'block mb-1.5 text-sm text-gray-600 dark:text-gray-400';

let counter = 0;
export const newId = () => `s${Date.now().toString(36)}${(counter++).toString(36)}`;

/* ---------------- what can be added ---------------- */

type Kind = OpBody['op'];
const KINDS: { group: string; items: { op: Kind; label: string }[] }[] = [
  {
    group: 'Clean',
    items: [
      { op: 'fill', label: 'Fill empty cells' },
      { op: 'replace', label: 'Find and replace' },
      { op: 'text', label: 'Tidy text' },
      { op: 'dates', label: 'Read text as dates' },
      { op: 'cast', label: 'Change a column type' },
      { op: 'split', label: 'Split a column' },
      { op: 'merge', label: 'Join columns into one' },
      { op: 'rename', label: 'Rename a column' },
      { op: 'dedupe', label: 'Remove duplicate rows' },
    ],
  },
  {
    group: 'Rows and columns',
    items: [
      { op: 'filter', label: 'Keep rows that match' },
      { op: 'calc', label: 'New column from a formula' },
      { op: 'sort', label: 'Sort' },
      { op: 'select', label: 'Choose and order columns' },
      { op: 'distinct', label: 'Unique values' },
      { op: 'sample', label: 'Sample rows' },
    ],
  },
  {
    group: 'Combine and reshape',
    items: [
      { op: 'join', label: 'Join with another file' },
      { op: 'union', label: 'Append other files' },
      { op: 'group', label: 'Group and summarise' },
      { op: 'pivot', label: 'Pivot (rows to columns)' },
      { op: 'unpivot', label: 'Unpivot (columns to rows)' },
      { op: 'transpose', label: 'Swap rows and columns' },
      { op: 'explode', label: 'One row per list item' },
      { op: 'map', label: 'Map to a schema' },
    ],
  },
];
const LABEL = Object.fromEntries(KINDS.flatMap((g) => g.items.map((i) => [i.op, i.label]))) as Record<Kind, string>;

const make = (kind: Kind, cols: string[], others: { key: string }[]): OpBody => {
  const c = cols[0] ?? '';
  switch (kind) {
    case 'fill':
      return { op: 'fill', column: c, with: 'value', value: '' };
    case 'replace':
      return { op: 'replace', columns: [], find: '', with: '' };
    case 'text':
      return { op: 'text', columns: [], how: 'trim' };
    case 'dates':
      return { op: 'dates', columns: [], order: 'dmy' };
    case 'cast':
      return { op: 'cast', column: c, to: 'number' };
    case 'split':
      return { op: 'split', column: c, by: ',', parts: 2, keep: false };
    case 'merge':
      return { op: 'merge', columns: cols.slice(0, 2), sep: ' ', name: 'joined', keep: true };
    case 'rename':
      return { op: 'rename', from: c, to: '' };
    case 'dedupe':
      return { op: 'dedupe', columns: [], ignoreCase: false, keep: 'first' };
    case 'filter':
      return { op: 'filter', expr: '' };
    case 'calc':
      return { op: 'calc', name: 'new column', expr: '' };
    case 'sort':
      return { op: 'sort', keys: [{ column: c, desc: false }] };
    case 'select':
      return { op: 'select', columns: [...cols] };
    case 'distinct':
      return { op: 'distinct', columns: c ? [c] : [] };
    case 'sample':
      return { op: 'sample', how: 'first', n: 100, seed: 1 };
    case 'join':
      return { op: 'join', with: others[0]?.key ?? '', how: 'left', on: [{ left: c, right: c }] };
    case 'union':
      return { op: 'union', with: others.map((o) => o.key), match: 'name' };
    case 'group':
      return { op: 'group', by: c ? [c] : [], aggs: [{ column: c, fn: 'count' }] };
    case 'pivot':
      return { op: 'pivot', index: c ? [c] : [], column: cols[1] ?? c, value: cols[2] ?? c, fn: 'sum' };
    case 'unpivot':
      return { op: 'unpivot', keep: c ? [c] : [], name: 'name', value: 'value' };
    case 'transpose':
      return { op: 'transpose', header: true };
    case 'explode':
      return { op: 'explode', column: c };
    case 'map':
      return { op: 'map', spec: { fields: cols.map((n) => ({ name: n, from: n, type: 'auto' as CastTo })) } };
  }
};

const list = (a: string[], max = 2) => (a.length <= max ? a.join(', ') : `${a.slice(0, max).join(', ')} +${a.length - max}`);

/** One line saying what a step does. */
const summary = (o: OpBody, fileName: (key: string) => string): string => {
  switch (o.op) {
    case 'fill':
      return `${o.column || '…'}: ${o.with === 'value' ? `“${o.value ?? ''}”` : o.with === 'previous' ? 'value above' : o.with === 'next' ? 'value below' : o.with === 'most' ? 'most common' : o.with}`;
    case 'replace':
      return o.find ? `“${o.find}” → “${o.with}”` : 'Nothing to find yet';
    case 'text':
      return `${TEXT_HOW.find((t) => t.value === o.how)?.label} · ${o.columns.length ? list(o.columns) : 'all text'}`;
    case 'dates':
      return `${o.order.toUpperCase()} · ${o.columns.length ? list(o.columns) : 'all text'}`;
    case 'cast':
      return `${o.column} → ${CAST.find((c) => c.value === o.to)?.label}`;
    case 'split':
      return `${o.column} by “${o.by}”`;
    case 'merge':
      return `${list(o.columns)} → ${o.name}`;
    case 'rename':
      return `${o.from} → ${o.to || '…'}`;
    case 'dedupe':
      return o.columns.length ? `by ${list(o.columns)}` : 'whole rows';
    case 'filter':
      return o.expr || 'No rule yet';
    case 'calc':
      return `${o.name} = ${o.expr || '…'}`;
    case 'sort':
      return o.keys.map((k) => `${k.column} ${k.desc ? '↓' : '↑'}`).join(', ');
    case 'select':
      return `${o.columns.length} columns`;
    case 'distinct':
      return o.columns.length ? list(o.columns) : 'all columns';
    case 'sample':
      return o.how === 'random' || o.how === 'stratified' ? `${o.percent ? `${o.percent}%` : `${o.n ?? 0} rows`} at random${o.how === 'stratified' && o.by ? ` per ${o.by}` : ''}` : `${o.how} ${o.n ?? 0}`;
    case 'join':
      return `${o.how} with ${fileName(o.with)}`;
    case 'union':
      return o.with.length ? o.with.map(fileName).join(', ') : 'No files chosen';
    case 'group':
      return o.by.length ? `by ${list(o.by)}` : 'whole table';
    case 'pivot':
      return `${o.column} → columns`;
    case 'unpivot':
      return `keep ${list(o.keep)}`;
    case 'transpose':
      return o.header ? 'first column as headers' : 'numbered headers';
    case 'explode':
      return o.column;
    case 'map':
      return `${o.spec.fields.length} fields`;
  }
};

/* ---------------- small inputs ---------------- */

const Field = ({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) => (
  <div className="py-1.5">
    <span className={cn(labelClass, 'flex items-center gap-1')}>
      {title}
      {hint && <InfoTip text={hint} label={`About ${title}`} />}
    </span>
    {children}
  </div>
);

const Select = <T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) => (
  <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)} className={cn(inputClass, 'cursor-pointer')}>
    {options.map((o) => (
      <option key={o.value} value={o.value}>
        {o.label}
      </option>
    ))}
  </select>
);

const ColumnSelect = ({ value, columns, onChange, label }: { value: string; columns: string[]; onChange: (v: string) => void; label: string }) => (
  <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={cn(inputClass, 'cursor-pointer')}>
    {!columns.includes(value) && <option value={value}>{value ? `${value} (gone)` : 'Choose a column'}</option>}
    {columns.map((c) => (
      <option key={c} value={c}>
        {c}
      </option>
    ))}
  </select>
);

const ColumnsPick = ({ value, columns, onChange, label }: { value: string[]; columns: string[]; onChange: (v: string[]) => void; label: string }) => {
  const set = new Set(value);
  const all = [...columns, ...value.filter((v) => !columns.includes(v))];
  return (
    <div role="group" aria-label={label} className="max-h-40 overflow-auto rounded-xl border border-gray-200 dark:border-white/15 py-1">
      {all.map((c) => (
        <label key={c} className="flex items-center gap-2 px-3 py-1 text-sm text-ft-ink dark:text-gray-200 cursor-pointer hover:bg-ft-mist dark:hover:bg-white/5">
          <input type="checkbox" checked={set.has(c)} onChange={() => onChange(set.has(c) ? value.filter((x) => x !== c) : [...value, c])} className="accent-ft-purple" />
          <span className={cn('truncate', !columns.includes(c) && 'line-through text-gray-400')}>{c}</span>
        </label>
      ))}
      {!all.length && <p className="px-3 py-1 text-sm text-gray-500">No columns</p>}
    </div>
  );
};

const Check = ({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) => (
  <label className="flex items-center gap-2 py-1.5 text-sm text-ft-ink dark:text-gray-200 cursor-pointer">
    <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="accent-ft-purple" />
    {label}
  </label>
);

const EXPR_HELP =
  'Use column names as they are, or in [square brackets] if they have spaces. Text goes in "quotes". Join text with &. Compare with = <> < > <= >=, combine with and, or, not. Example: [unit price] * qty > 100 and city = "Pune"';

/** Formula box with column and function pickers. */
const ExprInput = ({ value, onChange, columns, label, rows = 2 }: { value: string; onChange: (v: string) => void; columns: string[]; label: string; rows?: number }) => {
  const ref = useRef<HTMLTextAreaElement>(null);
  const insert = (text: string) => {
    const el = ref.current;
    const at = el ? el.selectionStart : value.length;
    const end = el ? el.selectionEnd : value.length;
    const next = value.slice(0, at) + text + value.slice(end);
    onChange(next);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + text.length, at + text.length);
    });
  };
  return (
    <Field title={label} hint={EXPR_HELP}>
      <textarea ref={ref} value={value} onChange={(e) => onChange(e.target.value)} rows={rows} spellCheck={false} className={cn(fieldClass, 'w-full px-3 py-2 font-mono text-[13px] leading-relaxed resize-y')} />
      <div className="mt-1.5 grid grid-cols-2 gap-1.5">
        <select
          aria-label="Add a column"
          value=""
          onChange={(e) => e.target.value && insert(/^[A-Za-z_][A-Za-z0-9_]*$/.test(e.target.value) ? e.target.value : `[${e.target.value.replace(/]/g, ']]')}]`)}
          className={cn(fieldClass, 'h-9 px-2 text-[13px] cursor-pointer')}
        >
          <option value="">+ Column</option>
          {columns.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select aria-label="Add a function" value="" onChange={(e) => e.target.value && insert(`${e.target.value}(`)} className={cn(fieldClass, 'h-9 px-2 text-[13px] cursor-pointer')}>
          <option value="">+ Function</option>
          {FUNCTIONS.map((f) => (
            <option key={f.name} value={f.name} title={f.hint}>
              {f.name} — {f.hint}
            </option>
          ))}
        </select>
      </div>
    </Field>
  );
};

const TEXT_HOW = [
  { value: 'trim', label: 'Trim spaces' },
  { value: 'squish', label: 'Trim and single spaces' },
  { value: 'upper', label: 'UPPER CASE' },
  { value: 'lower', label: 'lower case' },
  { value: 'title', label: 'Title Case' },
  { value: 'plain', label: 'Remove accents' },
  { value: 'nfc', label: 'Unicode NFC' },
] as const;

const CAST: { value: CastTo; label: string }[] = [
  { value: 'auto', label: 'Detect' },
  { value: 'text', label: 'Text' },
  { value: 'int', label: 'Whole number' },
  { value: 'number', label: 'Number' },
  { value: 'decimal', label: 'Exact decimal' },
  { value: 'bool', label: 'True / false' },
  { value: 'date', label: 'Date' },
  { value: 'timestamp', label: 'Date and time' },
];

const ORDERS: { value: DateOrder; label: string }[] = [
  { value: 'dmy', label: 'Day first (31/12/2024)' },
  { value: 'mdy', label: 'Month first (12/31/2024)' },
  { value: 'ymd', label: 'Year first (2024/12/31)' },
  { value: 'iso', label: 'ISO only (2024-12-31)' },
];

const AGGS = (Object.keys(AGG_WORD) as Agg[]).map((a) => ({ value: a, label: AGG_WORD[a] }));

/* ---------------- schema mapping ---------------- */

const TEMPLATES = 'ft-data-map-templates';
const readTemplates = (): Record<string, MapSpec> => {
  try {
    const raw = JSON.parse(localStorage.getItem(TEMPLATES) || '{}');
    const out: Record<string, MapSpec> = Object.create(null);
    if (raw && typeof raw === 'object')
      for (const [k, v] of Object.entries(raw))
        if (typeof v === 'string') {
          try {
            out[k] = fromJsonSchema(v);
          } catch {
            /* skip a broken template */
          }
        }
    return out;
  } catch {
    return Object.create(null);
  }
};

const download = (text: string, name: string, type = 'application/schema+json') => {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
};

const MapForm = ({ spec, columns, onChange }: { spec: MapSpec; columns: string[]; onChange: (s: MapSpec) => void }) => {
  const [templates, setTemplates] = useState<Record<string, MapSpec>>({});
  const [name, setName] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setTemplates(readTemplates()));
    return () => clearTimeout(t);
  }, []);
  const setField = (i: number, f: Partial<MapField>) => onChange({ ...spec, fields: spec.fields.map((x, k) => (k === i ? { ...x, ...f } : x)) });
  const listId = `dc-map-${useId().replace(/:/g, "")}`;
  return (
    <div>
      <datalist id={listId}>
        {columns.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
      <ul className="space-y-2">
        {spec.fields.map((f, i) => (
          <li key={i} className="rounded-xl border border-gray-200 dark:border-white/10 p-2.5">
            <div className="flex items-center gap-1.5">
              <input aria-label="Field name" value={f.name} onChange={(e) => setField(i, { name: e.target.value })} placeholder="Field name" className={cn(fieldClass, 'h-9 min-w-0 flex-1 px-2.5 text-sm font-medium')} />
              <button type="button" aria-label={`Remove ${f.name}`} onClick={() => onChange({ ...spec, fields: spec.fields.filter((_, k) => k !== i) })} className="w-8 h-8 shrink-0 grid place-items-center rounded-full text-gray-400 hover:text-ft-ink hover:bg-ft-mist dark:hover:bg-white/10">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="mt-1.5 grid grid-cols-2 gap-1.5">
              <input aria-label="From column or path" list={listId} value={f.from} onChange={(e) => setField(i, { from: e.target.value })} placeholder="From (address.city)" className={cn(fieldClass, 'h-9 min-w-0 px-2.5 text-[13px]')} />
              <select aria-label="Type" value={f.type} onChange={(e) => setField(i, { type: e.target.value as CastTo })} className={cn(fieldClass, 'h-9 min-w-0 px-2 text-[13px] cursor-pointer')}>
                {CAST.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
              <input aria-label="Default" value={f.default ?? ''} onChange={(e) => setField(i, { default: e.target.value || undefined })} placeholder="Default" className={cn(fieldClass, 'h-9 min-w-0 px-2.5 text-[13px]')} />
              <label className="flex items-center gap-2 px-1 text-[13px] text-ft-ink dark:text-gray-200 cursor-pointer">
                <input type="checkbox" checked={!!f.required} onChange={(e) => setField(i, { required: e.target.checked || undefined })} className="accent-ft-purple" />
                Required
              </label>
            </div>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex flex-wrap gap-1.5">
        <button type="button" className={smallButton} onClick={() => onChange({ ...spec, fields: [...spec.fields, { name: `field ${spec.fields.length + 1}`, from: '', type: 'auto' }] })}>
          <Plus className="w-4 h-4" /> Field
        </button>
        <button type="button" className={smallButton} onClick={() => onChange({ ...spec, fields: columns.map((n) => ({ name: n, from: n, type: 'auto' })) })}>
          From columns
        </button>
      </div>
      <Field title="Text dates" hint="How dates written as text are read when a field's type is a date.">
        <Select label="Text dates" value={spec.order ?? 'iso'} options={ORDERS} onChange={(v) => onChange({ ...spec, order: v })} />
      </Field>
      <Field title="JSON Schema" hint="Load fields from a JSON Schema file, or save these fields as one. Only names, types, required and defaults are used.">
        <div className="grid grid-cols-2 gap-1.5">
          <label className={cn(smallButton, 'cursor-pointer')}>
            Load
            <input
              type="file"
              accept=".json,application/json,application/schema+json"
              className="sr-only"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                if (file.size > 2_000_000) return setErr('This schema file is too big.');
                try {
                  onChange(fromJsonSchema(await file.text()));
                  setErr('');
                } catch (x) {
                  setErr(x instanceof Error ? x.message : 'Not a JSON Schema.');
                }
              }}
            />
          </label>
          <button type="button" className={smallButton} onClick={() => download(toJsonSchema(spec), 'schema.json')}>
            Save
          </button>
        </div>
      </Field>
      <Field title="Templates" hint="Kept in this browser only.">
        {Object.keys(templates).length > 0 && (
          <select
            aria-label="Use a template"
            value=""
            onChange={(e) => {
              const t = templates[e.target.value];
              if (t) onChange(t);
            }}
            className={cn(inputClass, 'mb-1.5 cursor-pointer')}
          >
            <option value="">Use a template…</option>
            {Object.keys(templates).map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        )}
        <div className="flex gap-1.5">
          <input aria-label="Template name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Template name" className={cn(fieldClass, 'h-9 min-w-0 flex-1 px-2.5 text-sm')} />
          <button
            type="button"
            className={smallButton}
            disabled={!name.trim()}
            onClick={() => {
              try {
                const raw = JSON.parse(localStorage.getItem(TEMPLATES) || '{}');
                const store = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
                store[name.trim().slice(0, 80)] = toJsonSchema(spec, name.trim());
                localStorage.setItem(TEMPLATES, JSON.stringify(store));
                setTemplates(readTemplates());
                setName('');
              } catch {
                setErr('This browser did not let us save the template.');
              }
            }}
          >
            Save
          </button>
        </div>
      </Field>
      {err && <Note tone="error">{err}</Note>}
    </div>
  );
};

/* ---------------- one step's settings ---------------- */

const StepForm = ({ op, columns, files, onChange }: { op: OpBody; columns: string[]; files: { key: string; name: string; columns: string[] }[]; onChange: (o: OpBody) => void }) => {
  const set = <T extends OpBody>(p: Partial<T>) => onChange({ ...(op as T), ...p });
  switch (op.op) {
    case 'fill':
      return (
        <>
          <Field title="Column">
            <ColumnSelect label="Column" value={op.column} columns={columns} onChange={(column) => set({ column })} />
          </Field>
          <Field title="Fill with">
            <Select
              label="Fill with"
              value={op.with}
              onChange={(w) => set({ with: w })}
              options={[
                { value: 'value', label: 'A value' },
                { value: 'previous', label: 'The value above' },
                { value: 'next', label: 'The value below' },
                { value: 'mean', label: 'Average' },
                { value: 'median', label: 'Median' },
                { value: 'most', label: 'Most common value' },
              ]}
            />
          </Field>
          {op.with === 'value' && (
            <Field title="Value">
              <input value={op.value ?? ''} onChange={(e) => set({ value: e.target.value })} className={inputClass} />
            </Field>
          )}
        </>
      );
    case 'replace':
      return (
        <>
          <Field title="Find">
            <input value={op.find} onChange={(e) => set({ find: e.target.value })} className={cn(inputClass, op.regex && 'font-mono')} />
          </Field>
          <Field title="Replace with" hint="Used as it is. $1 and similar are not expanded.">
            <input value={op.with} onChange={(e) => set({ with: e.target.value })} className={inputClass} />
          </Field>
          <div className="grid grid-cols-2">
            <Check label="Match case" checked={!!op.matchCase} onChange={(matchCase) => set({ matchCase })} />
            <Check label="Whole cell" checked={!!op.whole} onChange={(whole) => set({ whole })} />
            <Check label="Pattern (regex)" checked={!!op.regex} onChange={(regex) => set({ regex })} />
          </div>
          <Field title="Columns" hint="None chosen means every text column.">
            <ColumnsPick label="Columns" value={op.columns} columns={columns} onChange={(c) => set({ columns: c })} />
          </Field>
        </>
      );
    case 'text':
      return (
        <>
          <Field title="Change">
            <Select label="Change" value={op.how} options={[...TEXT_HOW]} onChange={(how) => set({ how })} />
          </Field>
          <Field title="Columns" hint="None chosen means every text column.">
            <ColumnsPick label="Columns" value={op.columns} columns={columns} onChange={(c) => set({ columns: c })} />
          </Field>
        </>
      );
    case 'dates':
      return (
        <>
          <Field title="Dates are written">
            <Select label="Dates are written" value={op.order} options={ORDERS} onChange={(order) => set({ order })} />
          </Field>
          <Field title="Columns" hint="None chosen means every text column. Cells that are not dates stay as they are.">
            <ColumnsPick label="Columns" value={op.columns} columns={columns} onChange={(c) => set({ columns: c })} />
          </Field>
        </>
      );
    case 'cast':
      return (
        <>
          <Field title="Column">
            <ColumnSelect label="Column" value={op.column} columns={columns} onChange={(column) => set({ column })} />
          </Field>
          <Field title="New type" hint="Cells that cannot be converted become empty and are counted below.">
            <Select label="New type" value={op.to} options={CAST} onChange={(to) => set({ to })} />
          </Field>
          {(op.to === 'date' || op.to === 'timestamp' || op.to === 'auto') && (
            <Field title="Text dates">
              <Select label="Text dates" value={op.order ?? 'iso'} options={ORDERS} onChange={(order) => set({ order })} />
            </Field>
          )}
        </>
      );
    case 'split':
      return (
        <>
          <Field title="Column">
            <ColumnSelect label="Column" value={op.column} columns={columns} onChange={(column) => set({ column })} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field title="Split at">
              <input value={op.by} onChange={(e) => set({ by: e.target.value })} className={inputClass} />
            </Field>
            <Field title="Parts">
              <input type="number" min={2} max={50} value={op.parts} onChange={(e) => set({ parts: Math.max(2, Math.min(50, Math.floor(Number(e.target.value)) || 2)) })} className={inputClass} />
            </Field>
          </div>
          <Check label="Keep the original column" checked={op.keep} onChange={(keep) => set({ keep })} />
        </>
      );
    case 'merge':
      return (
        <>
          <Field title="Columns, in order">
            <ColumnsPick label="Columns" value={op.columns} columns={columns} onChange={(c) => set({ columns: c })} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field title="Between">
              <input value={op.sep} onChange={(e) => set({ sep: e.target.value })} className={inputClass} />
            </Field>
            <Field title="New name">
              <input value={op.name} onChange={(e) => set({ name: e.target.value })} className={inputClass} />
            </Field>
          </div>
          <Check label="Keep the original columns" checked={op.keep} onChange={(keep) => set({ keep })} />
        </>
      );
    case 'rename':
      return (
        <>
          <Field title="Column">
            <ColumnSelect label="Column" value={op.from} columns={columns} onChange={(from) => set({ from })} />
          </Field>
          <Field title="New name">
            <input value={op.to} onChange={(e) => set({ to: e.target.value })} className={inputClass} />
          </Field>
        </>
      );
    case 'dedupe':
      return (
        <>
          <Field title="Same when these match" hint="None chosen means the whole row.">
            <ColumnsPick label="Key columns" value={op.columns} columns={columns} onChange={(c) => set({ columns: c })} />
          </Field>
          <Check label="Ignore case and outer spaces" checked={op.ignoreCase} onChange={(ignoreCase) => set({ ignoreCase })} />
          <Field title="Keep">
            <Select
              label="Keep"
              value={op.keep}
              onChange={(keep) => set({ keep })}
              options={[
                { value: 'first', label: 'The first row' },
                { value: 'last', label: 'The last row' },
              ]}
            />
          </Field>
        </>
      );
    case 'filter':
      return <ExprInput label="Keep rows where" value={op.expr} columns={columns} onChange={(expr) => set({ expr })} />;
    case 'calc':
      return (
        <>
          <Field title="Column name" hint="Use an existing name to replace that column.">
            <input value={op.name} onChange={(e) => set({ name: e.target.value })} className={inputClass} />
          </Field>
          <ExprInput label="Formula" value={op.expr} columns={columns} onChange={(expr) => set({ expr })} rows={3} />
        </>
      );
    case 'sort':
      return (
        <div className="space-y-1.5 pt-1.5">
          {op.keys.map((k, i) => (
            <div key={i} className="flex items-center gap-1.5">
              <div className="min-w-0 flex-1">
                <ColumnSelect label={`Sort column ${i + 1}`} value={k.column} columns={columns} onChange={(column) => set({ keys: op.keys.map((x, j) => (j === i ? { ...x, column } : x)) })} />
              </div>
              <select aria-label="Direction" value={k.desc ? 'd' : 'a'} onChange={(e) => set({ keys: op.keys.map((x, j) => (j === i ? { ...x, desc: e.target.value === 'd' } : x)) })} className={cn(fieldClass, 'h-10 w-[84px] px-2 text-sm cursor-pointer')}>
                <option value="a">A → Z</option>
                <option value="d">Z → A</option>
              </select>
              {op.keys.length > 1 && (
                <button type="button" aria-label="Remove" onClick={() => set({ keys: op.keys.filter((_, j) => j !== i) })} className="w-8 h-8 shrink-0 grid place-items-center rounded-full text-gray-400 hover:text-ft-ink hover:bg-ft-mist dark:hover:bg-white/10">
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          ))}
          <button type="button" className={smallButton} onClick={() => set({ keys: [...op.keys, { column: columns[0] ?? '', desc: false }] })}>
            <Plus className="w-4 h-4" /> Then by
          </button>
        </div>
      );
    case 'select': {
      const move = (i: number, d: number) => {
        const c = [...op.columns];
        const j = i + d;
        if (j < 0 || j >= c.length) return;
        [c[i], c[j]] = [c[j], c[i]];
        set({ columns: c });
      };
      const left = columns.filter((c) => !op.columns.includes(c));
      return (
        <div className="pt-1.5">
          <ul className="max-h-56 overflow-auto rounded-xl border border-gray-200 dark:border-white/15 py-1">
            {op.columns.map((c, i) => (
              <li key={c} className="flex items-center gap-1 pl-3 pr-1 text-sm text-ft-ink dark:text-gray-200">
                <span className={cn('min-w-0 flex-1 truncate', !columns.includes(c) && 'line-through text-gray-400')}>{c}</span>
                <button type="button" aria-label={`Move ${c} up`} disabled={i === 0} onClick={() => move(i, -1)} className="w-7 h-7 grid place-items-center rounded-md text-gray-500 hover:bg-ft-mist disabled:opacity-30 dark:hover:bg-white/10">
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button type="button" aria-label={`Move ${c} down`} disabled={i === op.columns.length - 1} onClick={() => move(i, 1)} className="w-7 h-7 grid place-items-center rounded-md text-gray-500 hover:bg-ft-mist disabled:opacity-30 dark:hover:bg-white/10">
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button type="button" aria-label={`Leave out ${c}`} onClick={() => set({ columns: op.columns.filter((x) => x !== c) })} className="w-7 h-7 grid place-items-center rounded-md text-gray-500 hover:bg-ft-mist dark:hover:bg-white/10">
                  <X className="w-3.5 h-3.5" />
                </button>
              </li>
            ))}
          </ul>
          {left.length > 0 && (
            <select aria-label="Add a column" value="" onChange={(e) => e.target.value && set({ columns: [...op.columns, e.target.value] })} className={cn(inputClass, 'mt-1.5 cursor-pointer')}>
              <option value="">+ Add a column ({left.length} left out)</option>
              {left.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          )}
        </div>
      );
    }
    case 'distinct':
      return (
        <Field title="Unique combinations of" hint="The result has only these columns, one row for each different combination. None chosen means whole rows.">
          <ColumnsPick label="Columns" value={op.columns} columns={columns} onChange={(c) => set({ columns: c })} />
        </Field>
      );
    case 'sample': {
      const random = op.how === 'random' || op.how === 'stratified';
      return (
        <>
          <Field title="Take">
            <Select
              label="Take"
              value={op.how}
              onChange={(how) => set({ how })}
              options={[
                { value: 'first', label: 'The first rows' },
                { value: 'last', label: 'The last rows' },
                { value: 'random', label: 'Random rows' },
                { value: 'stratified', label: 'Random rows from each group' },
              ]}
            />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field title="Rows">
              <input type="number" min={0} value={op.percent ? '' : (op.n ?? '')} placeholder={op.percent ? '—' : ''} onChange={(e) => set({ n: Math.max(0, Math.floor(Number(e.target.value)) || 0), percent: undefined })} className={inputClass} />
            </Field>
            {random ? (
              <Field title="Or percent">
                <input type="number" min={0} max={100} value={op.percent ?? ''} onChange={(e) => set({ percent: e.target.value === '' ? undefined : Math.max(0, Math.min(100, Number(e.target.value))) })} className={inputClass} />
              </Field>
            ) : (
              <span />
            )}
          </div>
          {op.how === 'stratified' && (
            <Field title="Group by">
              <ColumnSelect label="Group by" value={op.by ?? ''} columns={columns} onChange={(by) => set({ by })} />
            </Field>
          )}
          {random && (
            <Field title="Seed" hint="The same seed picks the same rows again.">
              <input type="number" value={op.seed ?? 1} onChange={(e) => set({ seed: Math.floor(Number(e.target.value)) || 0 })} className={inputClass} />
            </Field>
          )}
        </>
      );
    }
    case 'join': {
      const other = files.find((f) => f.key === op.with);
      if (!files.length) return <Note>Open another file first. It is joined as it is after its own steps.</Note>;
      return (
        <>
          <Field title="File">
            <select aria-label="File" value={op.with} onChange={(e) => set({ with: e.target.value })} className={cn(inputClass, 'cursor-pointer')}>
              {!other && <option value={op.with}>Choose a file</option>}
              {files.map((f) => (
                <option key={f.key} value={f.key}>
                  {f.name}
                </option>
              ))}
            </select>
          </Field>
          <Field title="Keep" hint="Matching rows: only rows found in both. All of this file: every row here, filled where a match exists. Cross: every pair (capped).">
            <Select
              label="Keep"
              value={op.how}
              onChange={(how) => set({ how })}
              options={[
                { value: 'left', label: 'All of this file' },
                { value: 'inner', label: 'Matching rows only' },
                { value: 'right', label: 'All of the other file' },
                { value: 'full', label: 'All rows of both' },
                { value: 'cross', label: 'Every pair (cross)' },
              ]}
            />
          </Field>
          {op.how !== 'cross' && (
            <Field title="Match" hint="Empty cells never match.">
              <div className="space-y-1.5">
                {op.on.map((p, i) => (
                  <div key={i} className="flex items-center gap-1.5">
                    <div className="min-w-0 flex-1">
                      <ColumnSelect label="This file" value={p.left} columns={columns} onChange={(left) => set({ on: op.on.map((x, j) => (j === i ? { ...x, left } : x)) })} />
                    </div>
                    <span className="text-gray-400">=</span>
                    <div className="min-w-0 flex-1">
                      <ColumnSelect label="Other file" value={p.right} columns={other?.columns ?? []} onChange={(right) => set({ on: op.on.map((x, j) => (j === i ? { ...x, right } : x)) })} />
                    </div>
                    {op.on.length > 1 && (
                      <button type="button" aria-label="Remove" onClick={() => set({ on: op.on.filter((_, j) => j !== i) })} className="w-7 h-7 shrink-0 grid place-items-center rounded-full text-gray-400 hover:text-ft-ink hover:bg-ft-mist dark:hover:bg-white/10">
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
                <button type="button" className={smallButton} onClick={() => set({ on: [...op.on, { left: columns[0] ?? '', right: other?.columns[0] ?? '' }] })}>
                  <Plus className="w-4 h-4" /> And
                </button>
              </div>
            </Field>
          )}
        </>
      );
    }
    case 'union':
      if (!files.length) return <Note>Open other files first. They are added as they are after their own steps.</Note>;
      return (
        <>
          <Field title="Add rows from">
            <div className="rounded-xl border border-gray-200 dark:border-white/15 py-1">
              {files.map((f) => (
                <label key={f.key} className="flex items-center gap-2 px-3 py-1 text-sm text-ft-ink dark:text-gray-200 cursor-pointer">
                  <input type="checkbox" checked={op.with.includes(f.key)} onChange={() => set({ with: op.with.includes(f.key) ? op.with.filter((k) => k !== f.key) : [...op.with, f.key] })} className="accent-ft-purple" />
                  <span className="truncate">{f.name}</span>
                </label>
              ))}
            </div>
          </Field>
          <Field title="Line up columns">
            <Select
              label="Line up columns"
              value={op.match}
              onChange={(match) => set({ match })}
              options={[
                { value: 'name', label: 'By name' },
                { value: 'position', label: 'By position' },
              ]}
            />
          </Field>
        </>
      );
    case 'group':
      return (
        <>
          <Field title="Group by" hint="None chosen gives one row for the whole table.">
            <ColumnsPick label="Group by" value={op.by} columns={columns} onChange={(by) => set({ by })} />
          </Field>
          <Field title="Work out">
            <div className="space-y-1.5">
              {op.aggs.map((a, i) => (
                <div key={i} className="flex items-center gap-1.5">
                  <select aria-label="Function" value={a.fn} onChange={(e) => set({ aggs: op.aggs.map((x, j) => (j === i ? { ...x, fn: e.target.value as Agg } : x)) })} className={cn(fieldClass, 'h-10 w-[46%] px-2 text-sm cursor-pointer')}>
                    {AGGS.map((g) => (
                      <option key={g.value} value={g.value}>
                        {g.label}
                      </option>
                    ))}
                  </select>
                  <div className="min-w-0 flex-1">
                    {a.fn === 'count' ? <span className="block px-1 text-sm text-gray-500">in each group</span> : <ColumnSelect label="Of" value={a.column} columns={columns} onChange={(column) => set({ aggs: op.aggs.map((x, j) => (j === i ? { ...x, column } : x)) })} />}
                  </div>
                  {op.aggs.length > 1 && (
                    <button type="button" aria-label="Remove" onClick={() => set({ aggs: op.aggs.filter((_, j) => j !== i) })} className="w-7 h-7 shrink-0 grid place-items-center rounded-full text-gray-400 hover:text-ft-ink hover:bg-ft-mist dark:hover:bg-white/10">
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
              <button type="button" className={smallButton} onClick={() => set({ aggs: [...op.aggs, { column: columns[0] ?? '', fn: 'sum' }] })}>
                <Plus className="w-4 h-4" /> Add
              </button>
            </div>
          </Field>
        </>
      );
    case 'pivot':
      return (
        <>
          <Field title="Rows" hint="One row for each different combination of these.">
            <ColumnsPick label="Rows" value={op.index} columns={columns} onChange={(index) => set({ index })} />
          </Field>
          <Field title="New columns from" hint="Each different value becomes a column (up to 1,000).">
            <ColumnSelect label="New columns from" value={op.column} columns={columns} onChange={(column) => set({ column })} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field title="Values">
              <ColumnSelect label="Values" value={op.value} columns={columns} onChange={(value) => set({ value })} />
            </Field>
            <Field title="Combine as">
              <Select label="Combine as" value={op.fn} options={AGGS} onChange={(fn) => set({ fn })} />
            </Field>
          </div>
        </>
      );
    case 'unpivot':
      return (
        <>
          <Field title="Keep as they are" hint="Every other column becomes a pair of name and value rows.">
            <ColumnsPick label="Keep" value={op.keep} columns={columns} onChange={(keep) => set({ keep })} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field title="Name column">
              <input value={op.name} onChange={(e) => set({ name: e.target.value })} className={inputClass} />
            </Field>
            <Field title="Value column">
              <input value={op.value} onChange={(e) => set({ value: e.target.value })} className={inputClass} />
            </Field>
          </div>
        </>
      );
    case 'transpose':
      return <Check label="Use the first column as headers" checked={op.header} onChange={(header) => set({ header })} />;
    case 'explode':
      return (
        <Field title="List column" hint="Each item of the list gets its own row; other cells are repeated.">
          <ColumnSelect label="List column" value={op.column} columns={columns} onChange={(column) => set({ column })} />
        </Field>
      );
    case 'map':
      return <MapForm spec={op.spec} columns={columns} onChange={(spec) => set({ spec })} />;
  }
};

/* ---------------- the panel ---------------- */

export const StepsPanel = ({ ds, files, onOps, onClean }: { ds: Ds; files: { key: string; name: string; columns: string[] }[]; onOps: (ops: Op[], stopAt?: string) => void; onClean: (s: Steps) => void }) => {
  const [ops, setOps] = useState<Op[]>(ds.ops);
  const [open, setOpen] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const stopAt = ds.stopAt && ops.some((o) => o.id === ds.stopAt) ? ds.stopAt : undefined;
  const result = ds.result!;
  const reports = new Map<string, OpReport>(result.reports.map((r) => [r.id, r]));

  useEffect(() => () => clearTimeout(timer.current), []);

  /** show: the step to look at; left out, the current one is kept. */
  const push = (next: Op[], now: boolean, show?: { at: string | undefined }) => {
    setOps(next);
    clearTimeout(timer.current);
    const want = show ? show.at : stopAt;
    const at2 = want && next.some((o) => o.id === want) ? want : undefined;
    if (now) onOps(next, at2);
    else timer.current = setTimeout(() => onOps(next, at2), 450);
  };

  // columns before each step: the last report before it, else the cleaned table
  const before = (i: number) => {
    let cols = result.baseColumns;
    for (let k = 0; k < i; k++) {
      const r = reports.get(ops[k].id);
      if (r && !ops[k].off) cols = r.columns;
    }
    return cols;
  };
  const fileName = (key: string) => files.find((f) => f.key === key)?.name ?? 'a closed file';

  const [loaded, setLoaded] = useState<{ name: string; missing: string[]; files: string[]; error?: string } | null>(null);
  const [lang, setLang] = useState<CodeLang>('sql');

  const saveRecipe = () => {
    const name = ds.name.replace(/\.[^.]+$/, '') || 'data';
    const r = makeRecipe(`${name} steps`, result.baseColumns, ds.steps, ops, (k) => files.find((f) => f.key === k)?.name);
    download(recipeText(r), `${name}.recipe.json`, 'application/json');
  };
  const loadRecipe = async (file: File) => {
    if (file.size > RECIPE_MAX_BYTES) return setLoaded({ name: file.name, missing: [], files: [], error: 'This recipe file is too big.' });
    try {
      const r = parseRecipe(await file.text());
      const keyOf = (n: string) => files.find((f) => f.name === n)?.key;
      const steps = resolveFiles(r.steps, keyOf);
      const unknown = [...new Set(r.steps.flatMap((o) => (o.op === 'join' ? [o.with] : o.op === 'union' ? o.with : [])).filter((n) => !keyOf(n)))];
      onClean(r.clean);
      push(steps, true, { at: undefined });
      setOpen(null);
      setLoaded({ name: r.name, missing: r.columns.length ? columnCheck(r, result.baseColumns).missing : [], files: unknown });
    } catch (e) {
      setLoaded({ name: file.name, missing: [], files: [], error: e instanceof Error ? e.message : 'This recipe could not be read.' });
    }
  };
  const code = ops.length ? recipeCode(ops, ops.map((_, i) => before(i)), lang, tableName(ds.name, new Set())) : null;

  const add = (kind: Kind) => {
    const cols = before(ops.length);
    const op = { ...make(kind, cols, files), id: newId() } as Op;
    push([...ops, op], true);
    setOpen(op.id);
  };

  return (
    <div className="pt-1">
      <select aria-label="Add a step" value="" onChange={(e) => e.target.value && add(e.target.value as Kind)} className={cn(inputClass, 'h-11 cursor-pointer font-semibold text-ft-purple dark:text-ft-violet')}>
        <option value="">+ Add a step</option>
        {KINDS.map((g) => (
          <optgroup key={g.group} label={g.group}>
            {g.items.map((i) => (
              <option key={i.op} value={i.op}>
                {i.label}
              </option>
            ))}
          </optgroup>
        ))}
      </select>

      <div className="mt-2 grid grid-cols-2 gap-1.5">
        <button type="button" className={smallButton} onClick={saveRecipe} disabled={!ops.length} title="Save these steps and the Clean settings as a recipe file">
          <Download className="w-4 h-4" /> Save recipe
        </button>
        <label className={cn(smallButton, 'cursor-pointer')} title="Use steps saved from another file">
          <Upload className="w-4 h-4" /> Load recipe
          <input
            type="file"
            accept=".json,application/json"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void loadRecipe(f);
            }}
          />
        </label>
      </div>
      {loaded && (
        <div className="mt-2">
          {loaded.error ? (
            <Note tone="error">{loaded.error}</Note>
          ) : loaded.missing.length || loaded.files.length ? (
            <Note tone="warn">
              Loaded “{loaded.name}”.{loaded.missing.length > 0 && ` This file has no ${loaded.missing.length === 1 ? 'column' : 'columns'} ${loaded.missing.slice(0, 5).map((m) => `“${m}”`).join(', ')}${loaded.missing.length > 5 ? ` and ${loaded.missing.length - 5} more` : ''}; steps that need ${loaded.missing.length === 1 ? 'it' : 'them'} are skipped.`}
              {loaded.files.length > 0 && ` Open ${loaded.files.map((f) => `“${f}”`).join(', ')} to use the steps that join or append ${loaded.files.length === 1 ? 'it' : 'them'}.`}
            </Note>
          ) : (
            <Note>Loaded “{loaded.name}”. Every column it needs is here.</Note>
          )}
        </div>
      )}

      {!ops.length && <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">Steps run in order after Clean, on every row. The table shows the result, and Download saves it.</p>}

      {stopAt && (
        <div className="mt-3">
          <Note tone="warn">
            Showing the data after step {ops.findIndex((o) => o.id === stopAt) + 1}.{' '}
            <button type="button" className="font-semibold underline" onClick={() => push(ops, true, { at: undefined })}>
              Show all steps
            </button>
          </Note>
        </div>
      )}

      <ol className="mt-3 space-y-2">
        {ops.map((op, i) => {
          const r = reports.get(op.id);
          const isOpen = open === op.id;
          const ran = !!r && !op.off;
          const cut = stopAt && ops.findIndex((o) => o.id === stopAt) < i;
          return (
            <li key={op.id} className={cn('rounded-2xl border bg-white dark:bg-white/[0.03]', stopAt === op.id ? 'border-ft-purple' : 'border-gray-200 dark:border-white/10', (op.off || cut) && 'opacity-60')}>
              <div className="flex items-center gap-2 pl-3 pr-2 py-2">
                <button type="button" onClick={() => setOpen(isOpen ? null : op.id)} aria-expanded={isOpen} className="min-w-0 flex-1 text-left">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-[14px] font-semibold text-ft-ink dark:text-white">{LABEL[op.op]}</span>
                    <ChevronDown className={cn('w-3.5 h-3.5 shrink-0 text-gray-400 transition-transform', isOpen && 'rotate-180')} />
                  </span>
                  <span className="block truncate text-[12.5px] text-gray-500 dark:text-gray-400">{summary(op, fileName)}</span>
                </button>
                <Switch checked={!op.off} onChange={() => push(ops.map((o) => (o.id === op.id ? { ...o, off: !o.off } : o)), true)} label={`Use step ${i + 1}`} />
              </div>
              {ran && (r.error || r.failed || r.note || r.rowsIn !== r.rowsOut) && (
                <div className="px-3 pb-2 -mt-0.5 text-[12.5px]">
                  {r.error ? (
                    <p className="text-amber-700 dark:text-amber-300">Skipped: {r.error}</p>
                  ) : (
                    <>
                      {r.rowsIn !== r.rowsOut && (
                        <p className="text-gray-500 dark:text-gray-400">
                          {r.rowsIn.toLocaleString()} → {r.rowsOut.toLocaleString()} rows
                        </p>
                      )}
                      {r.failed && (
                        <details>
                          <summary className="cursor-pointer text-amber-700 dark:text-amber-300">
                            {r.failed.count.toLocaleString()} {r.failed.count === 1 ? 'cell' : 'cells'} left empty
                          </summary>
                          <ul className="mt-1 space-y-0.5 text-gray-600 dark:text-gray-300">
                            {r.failed.examples.map((x, k) => (
                              <li key={k}>
                                Row {(x.row + 1).toLocaleString()}: {x.message}
                              </li>
                            ))}
                          </ul>
                        </details>
                      )}
                      {r.note && <p className="text-gray-500 dark:text-gray-400">{r.note}</p>}
                    </>
                  )}
                </div>
              )}
              {isOpen && (
                <div className="border-t border-gray-100 dark:border-white/10 px-3 pb-3 pt-1">
                  <StepForm op={op} columns={before(i)} files={files} onChange={(body) => push(ops.map((o) => (o.id === op.id ? ({ ...body, id: o.id, off: o.off } as Op) : o)), false)} />
                  <div className="mt-2 flex items-center gap-1">
                    <StepButton label={stopAt === op.id ? 'Showing' : 'Show here'} title="Look at the data as it is after this step" icon={Eye} onClick={() => push(ops, true, { at: stopAt === op.id ? undefined : op.id })} active={stopAt === op.id} />
                    <span className="flex-1" />
                    <IconButton label="Duplicate step" icon={Copy} onClick={() => push([...ops.slice(0, i + 1), { ...structuredClone(op), id: newId() }, ...ops.slice(i + 1)], true)} />
                    <IconButton label="Move step up" icon={ArrowUp} disabled={i === 0} onClick={() => push([...ops.slice(0, i - 1), op, ops[i - 1], ...ops.slice(i + 1)], true)} />
                    <IconButton label="Move step down" icon={ArrowDown} disabled={i === ops.length - 1} onClick={() => push([...ops.slice(0, i), ops[i + 1], op, ...ops.slice(i + 2)], true)} />
                    <IconButton label="Remove step" icon={Trash2} onClick={() => push(ops.filter((o) => o.id !== op.id), true)} />
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ol>

      {code && (
        <details className="mt-3 rounded-2xl border border-gray-200 dark:border-white/10">
          <summary className="cursor-pointer px-3 py-2.5 text-[14px] font-semibold text-ft-ink dark:text-white">Steps as code</summary>
          <div className="px-3 pb-3">
            <div className="flex items-center gap-2">
              <div role="group" aria-label="Language" className="flex rounded-lg bg-ft-mist dark:bg-white/5 p-0.5">
                {(['sql', 'pandas'] as const).map((l) => (
                  <button key={l} type="button" aria-pressed={lang === l} onClick={() => setLang(l)} className={cn('h-7 rounded-md px-2.5 text-[13px] font-medium', lang === l ? 'bg-white text-ft-ink shadow-none dark:bg-white/15 dark:text-white' : 'text-gray-500')}>
                    {l === 'sql' ? 'DuckDB SQL' : 'pandas'}
                  </button>
                ))}
              </div>
              <span className="flex-1" />
              <CopyAction text={code.code} primary={false} />
            </div>
            <p className="mt-2 text-[12.5px] text-gray-500 dark:text-gray-400">
              {code.stoppedAt ? `The first ${code.done} of ${ops.filter((o) => !o.off).length} steps. Step ${code.stoppedAt.step} has no exact ${lang === 'sql' ? 'SQL' : 'pandas'} version, so the code stops there.` : 'Gives the same values as these steps, starting from the table after Clean.'}
            </p>
            <pre className="mt-2 max-h-72 overflow-auto rounded-xl bg-ft-mist dark:bg-white/5 p-3 font-mono text-[12px] leading-relaxed text-ft-ink dark:text-gray-100 whitespace-pre">{code.code}</pre>
          </div>
        </details>
      )}
    </div>
  );
};

const StepButton = ({ label, title, icon: Icon, onClick, disabled, active }: { label: string; title: string; icon: React.ComponentType<{ className?: string }>; onClick: () => void; disabled?: boolean; active?: boolean }) => (
  <button
    type="button"
    title={title}
    onClick={onClick}
    disabled={disabled}
    className={cn(
      'inline-flex items-center gap-1 rounded-lg h-8 px-2 text-[12.5px] font-medium transition-colors disabled:opacity-35 disabled:pointer-events-none',
      active ? 'bg-ft-lilac text-ft-purple dark:bg-ft-purple/20 dark:text-ft-violet' : 'text-gray-600 hover:bg-ft-mist hover:text-ft-ink dark:text-gray-300 dark:hover:bg-white/10',
    )}
  >
    <Icon className="w-3.5 h-3.5" />
    {label}
  </button>
);

const IconButton = ({ label, icon: Icon, onClick, disabled }: { label: string; icon: React.ComponentType<{ className?: string }>; onClick: () => void; disabled?: boolean }) => (
  <button type="button" title={label} aria-label={label} onClick={onClick} disabled={disabled} className="w-8 h-8 grid place-items-center rounded-lg text-gray-500 hover:bg-ft-mist hover:text-ft-ink dark:text-gray-300 dark:hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none transition-colors">
    <Icon className="w-4 h-4" />
  </button>
);
