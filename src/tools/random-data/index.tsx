'use client';

/*
 * Random data generator in the Canva-style editor:
 *   panels Templates / Fields / Settings on the left,
 *   a page with the generated rows (as a table or as text),
 *   rows, "New data" and the format in the top bar, Download and Copy on the right.
 */
import { useEffect, useMemo, useState } from 'react';
import type { Faker } from '@faker-js/faker';
import { ChevronDown, LayoutTemplate, ListPlus, Plus, RefreshCw, Settings2, SlidersHorizontal, Trash2, FolderPlus } from 'lucide-react';
import { SEOHelmet } from '../../components/SEOHelmet';
import { Editor, PanelSection, toolbarSecondary } from '@/components/tools/Editor';
import { Range } from '@/components/tools/PanelControls';
import { SelectField, Switch, fieldClass } from '@/components/tools/Studio';
import { ChoiceTile, CopyAction, DownloadAction, Page, PageSection, ToggleRow, pageAction, usePageAspect } from '@/components/tools/TextKit';
import { useToolStore } from '../../store/toolStore';
import { cn } from '@/lib/utils';
import { OUTPUTS, flatten, columnsOf, formatBytes, outInfo, toBlob, toText, yamlOf, type OutFormat, type OutOptions } from '../data-converter/utils';
import { DECIMALS, FIELD_TYPES, NUMERIC, generateRecord, type FieldDef, type FieldType } from './generators';

let _id = 0;
const nid = () => `f${++_id}`;
const F = (name: string, type: FieldType, config: FieldDef['config'] = {}, extra: Partial<FieldDef> = {}): FieldDef => ({ id: nid(), name, type, config, ...extra });
const G = (name: string, fields: FieldDef[], list?: number): FieldDef => ({ id: nid(), name, type: 'word', config: {}, isNested: true, nestedFields: fields, isArray: !!list, arrayCount: list });

const TEMPLATES: { id: string; title: string; hint: string; make: () => FieldDef[] }[] = [
  {
    id: 'users',
    title: 'Users',
    hint: 'Sign-ups for an app',
    make: () => [F('id', 'rowNumber'), F('name', 'fullName'), F('email', 'email'), F('phone', 'phone'), F('city', 'city'), F('plan', 'oneOf', { list: 'Free, Pro, Team' }), F('joined', 'pastDate'), F('active', 'boolean')],
  },
  {
    id: 'products',
    title: 'Products',
    hint: 'A shop catalogue',
    make: () => [F('sku', 'sku'), F('name', 'productName'), F('category', 'productCategory'), F('price', 'price', { min: 5, max: 250, decimals: 2 }), F('stock', 'integer', { min: 0, max: 400 }), F('description', 'productDescription')],
  },
  {
    id: 'orders',
    title: 'Orders',
    hint: 'With customer and items',
    make: () => [
      F('order_id', 'uuid'),
      F('placed', 'recentDate'),
      F('status', 'oneOf', { list: 'paid, shipped, delivered, refunded' }),
      G('customer', [F('name', 'fullName'), F('email', 'email'), F('city', 'city')]),
      G('items', [F('product', 'productName'), F('qty', 'integer', { min: 1, max: 4 }), F('price', 'price', { min: 5, max: 120 })], 2),
      F('total', 'amount', { min: 10, max: 600 }),
    ],
  },
  {
    id: 'employees',
    title: 'Employees',
    hint: 'A staff list',
    make: () => [F('id', 'rowNumber'), F('name', 'fullName'), F('job_title', 'jobTitle'), F('department', 'department'), F('salary', 'integer', { min: 30000, max: 160000 }), F('start_date', 'pastDate'), G('manager', [F('name', 'fullName'), F('email', 'email')])],
  },
  {
    id: 'students',
    title: 'Students',
    hint: 'Grades and courses',
    make: () => [F('id', 'rowNumber'), F('name', 'fullName'), F('age', 'age', { min: 17, max: 26 }), F('course', 'oneOf', { list: 'Maths, Physics, History, Design, Biology' }), F('gpa', 'float', { min: 2, max: 4, decimals: 2 }), F('graduates', 'integer', { min: 2026, max: 2030 })],
  },
  {
    id: 'books',
    title: 'Books',
    hint: 'A small library',
    make: () => [F('isbn', 'isbn'), F('title', 'words'), G('author', [F('first_name', 'firstName'), F('last_name', 'lastName')]), F('rating', 'float', { min: 1, max: 5, decimals: 1 }), F('tags', 'word', {}, { isArray: true, arrayCount: 3 })],
  },
  {
    id: 'recipes',
    title: 'Recipes',
    hint: 'Dishes and ingredients',
    make: () => [F('id', 'rowNumber'), F('dish', 'dish'), F('calories', 'integer', { min: 120, max: 1100 }), F('price', 'price', { min: 3, max: 30 }), F('ingredients', 'ingredient', {}, { isArray: true, arrayCount: 4 })],
  },
  {
    id: 'servers',
    title: 'Server logs',
    hint: 'Requests and IPs',
    make: () => [F('time', 'recentDate'), F('ip', 'ipv4'), F('method', 'oneOf', { list: 'GET, GET, GET, POST, PUT, DELETE' }), F('path', 'slug'), F('status', 'oneOf', { list: '200, 200, 200, 201, 304, 404, 500' }), F('ms', 'integer', { min: 4, max: 900 }), F('agent', 'userAgent')],
  },
];

const LOCALES: { id: string; label: string }[] = [
  { id: 'en_US', label: 'United States' },
  { id: 'en_GB', label: 'United Kingdom' },
  { id: 'en_IN', label: 'India' },
  { id: 'en_AU', label: 'Australia' },
  { id: 'de', label: 'Germany' },
  { id: 'fr', label: 'France' },
  { id: 'es', label: 'Spain' },
  { id: 'it', label: 'Italy' },
  { id: 'pt_BR', label: 'Brazil' },
  { id: 'ja', label: 'Japan' },
];

/** One import per country so the bundler can split them; each loads only when picked. */
const LOCALE_IMPORTS: Record<string, () => Promise<{ faker: Faker }>> = {
  en_US: () => import('@faker-js/faker/locale/en_US'),
  en_GB: () => import('@faker-js/faker/locale/en_GB'),
  en_IN: () => import('@faker-js/faker/locale/en_IN'),
  en_AU: () => import('@faker-js/faker/locale/en_AU'),
  de: () => import('@faker-js/faker/locale/de'),
  fr: () => import('@faker-js/faker/locale/fr'),
  es: () => import('@faker-js/faker/locale/es'),
  it: () => import('@faker-js/faker/locale/it'),
  pt_BR: () => import('@faker-js/faker/locale/pt_BR'),
  ja: () => import('@faker-js/faker/locale/ja'),
};
const fakers = new Map<string, Promise<Faker>>();
const loadFaker = (loc: string) => {
  if (!fakers.has(loc)) fakers.set(loc, (LOCALE_IMPORTS[loc] ?? LOCALE_IMPORTS.en_US)().then((m) => m.faker));
  return fakers.get(loc)!;
};

const GROUPS = [...new Set(FIELD_TYPES.map((t) => t.category))];
const newSeed = () => Math.floor(Math.random() * 1_000_000);
const PREVIEW_ROWS = 200;
const PREVIEW_CHARS = 120_000;

/* ---------- field editor ---------- */

const smallInput = 'h-9 rounded-lg border border-gray-200 dark:border-white/10 bg-transparent px-2.5 text-sm text-ft-ink dark:text-white focus:outline-none focus:border-ft-purple';

function TypeSelect({ value, onChange }: { value: FieldType; onChange: (t: FieldType) => void }) {
  return (
    <div className="relative min-w-0 flex-1">
      <select value={value} onChange={(e) => onChange(e.target.value as FieldType)} aria-label="Kind of data" className={cn(smallInput, 'w-full appearance-none pl-2 pr-6 text-[13px] cursor-pointer')}>
        {GROUPS.map((g) => (
          <optgroup key={g} label={g}>
            {FIELD_TYPES.filter((t) => t.category === g).map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
    </div>
  );
}

function FieldRow({ field, onChange, onRemove, depth }: { field: FieldDef; onChange: (f: FieldDef) => void; onRemove: () => void; depth: number }) {
  const [open, setOpen] = useState(false);
  const c = field.config;
  const set = (p: Partial<FieldDef>) => onChange({ ...field, ...p });
  const setC = (p: Partial<FieldDef['config']>) => onChange({ ...field, config: { ...c, ...p } });
  const numberIn = (label: string, key: 'min' | 'max' | 'decimals') => (
    <label className="flex-1 min-w-0 text-xs text-gray-500">
      {label}
      <input type="number" value={c[key] ?? ''} onChange={(e) => setC({ [key]: e.target.value === '' ? undefined : Number(e.target.value) })} className={cn(smallInput, 'mt-1 w-full')} />
    </label>
  );

  return (
    <li className={cn('rounded-xl', open && 'bg-ft-mist/70 dark:bg-white/5 p-2 -mx-2')}>
      <div className="flex items-center gap-1.5">
        <input value={field.name} onChange={(e) => set({ name: e.target.value })} aria-label="Column name" className={cn(smallInput, 'w-[34%] min-w-0 font-medium')} />
        {field.isNested ? (
          <span className="flex-1 truncate text-sm text-gray-500">{field.isArray ? `List of ${field.arrayCount ?? 2} groups` : 'Group'}</span>
        ) : (
          <TypeSelect value={field.type} onChange={(type) => set({ type })} />
        )}
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={`Options for ${field.name}`} className={cn('shrink-0 rounded-lg p-1.5 text-gray-500 hover:bg-ft-mist hover:text-ft-ink', open && 'text-ft-purple')}>
          <SlidersHorizontal className="w-4 h-4" />
        </button>
        <button type="button" onClick={onRemove} aria-label={`Remove ${field.name}`} className="shrink-0 rounded-lg p-1.5 text-gray-400 hover:bg-ft-mist hover:text-[#be123c]">
          <Trash2 className="w-4 h-4" />
        </button>
      </div>

      {open && (
        <div className="mt-2 space-y-2.5 px-1 pb-1">
          {!field.isNested && NUMERIC.includes(field.type) && (
            <div className="flex gap-2">
              {numberIn('From', 'min')}
              {numberIn('To', 'max')}
              {DECIMALS.includes(field.type) && numberIn('Decimals', 'decimals')}
            </div>
          )}
          {!field.isNested && field.type === 'oneOf' && (
            <label className="block text-xs text-gray-500">
              Choices, separated by commas. Repeat one to make it more common.
              <input value={c.list ?? ''} onChange={(e) => setC({ list: e.target.value })} placeholder="small, medium, large" className={cn(smallInput, 'mt-1 w-full')} />
            </label>
          )}
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm text-ft-ink dark:text-white">Make it a list</span>
            <span className="flex items-center gap-2">
              {field.isArray && (
                <input type="number" min={1} max={50} value={field.arrayCount ?? 2} onChange={(e) => set({ arrayCount: Math.max(1, Math.min(50, Number(e.target.value) || 1)) })} aria-label="Items in the list" className={cn(smallInput, 'w-16')} />
              )}
              <Switch checked={!!field.isArray} onChange={() => set({ isArray: !field.isArray, arrayCount: field.arrayCount ?? 2 })} label="Make it a list" />
            </span>
          </div>
          {!field.isNested && !field.isArray && (
            <label className="flex items-center justify-between gap-3 text-sm text-ft-ink dark:text-white">
              Empty sometimes
              <span className="flex items-center gap-2 text-xs text-gray-500">
                <input type="range" min={0} max={90} step={5} value={c.blank ?? 0} onChange={(e) => setC({ blank: Number(e.target.value) })} className="w-24 accent-[#5b2be0]" aria-label="How often it is empty" />
                <span className="w-8 text-right tabular-nums">{c.blank ?? 0}%</span>
              </span>
            </label>
          )}
        </div>
      )}

      {field.isNested && field.nestedFields && (
        <div className={cn('mt-1.5 border-l-2 border-ft-lilac dark:border-white/10 pl-3', depth > 1 && 'pl-2')}>
          <FieldList fields={field.nestedFields} onChange={(nestedFields) => set({ nestedFields })} depth={depth + 1} />
        </div>
      )}
    </li>
  );
}

function FieldList({ fields, onChange, depth = 0 }: { fields: FieldDef[]; onChange: (f: FieldDef[]) => void; depth?: number }) {
  return (
    <>
      <ul className="space-y-1.5">
        {fields.map((f, i) => (
          <FieldRow
            key={f.id}
            field={f}
            depth={depth}
            onChange={(nf) => onChange(fields.map((x, j) => (j === i ? nf : x)))}
            onRemove={() => onChange(fields.filter((_, j) => j !== i))}
          />
        ))}
      </ul>
      <div className="mt-2 flex gap-3">
        <button type="button" className={cn(pageAction, 'inline-flex items-center gap-1 text-ft-purple')} onClick={() => onChange([...fields, F(`field_${fields.length + 1}`, 'word')])}>
          <Plus className="w-3.5 h-3.5" /> Add field
        </button>
        {depth < 2 && (
          <button type="button" className={cn(pageAction, 'inline-flex items-center gap-1')} onClick={() => onChange([...fields, G('group', [F('name', 'fullName'), F('email', 'email')])])}>
            <FolderPlus className="w-3.5 h-3.5" /> Add group
          </button>
        )}
      </div>
    </>
  );
}

/* ---------- table preview ---------- */

const cell = (v: unknown) => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));

const Table = ({ rows, columns, total }: { rows: Record<string, unknown>[]; columns: string[]; total: number }) => (
  <div className="flex-1 min-h-0 overflow-auto -mx-1">
    <table className="min-w-full border-separate border-spacing-0 text-[13px]">
      <thead>
        <tr>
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
            {columns.map((c) => (
              <td key={c} className="border-t border-gray-200/70 dark:border-white/5 px-3 py-1.5 max-w-[260px] truncate text-gray-700 dark:text-gray-200" title={cell(r[c])}>
                {r[c] === null ? <span className="text-gray-300">empty</span> : cell(r[c])}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
    {total > rows.length && <p className="px-2 py-3 text-sm text-gray-500">Showing {rows.length} of {total.toLocaleString()} rows. The download has all of them.</p>}
  </div>
);

/* ---------- page ---------- */

export default function RandomData() {
  const setOutputGlobal = useToolStore((s) => s.setOutput);
  const [template, setTemplate] = useState('users');
  const [fields, setFields] = useState<FieldDef[]>(() => TEMPLATES[0].make());
  const [count, setCount] = useState(25);
  const [locale, setLocale] = useState('en_US');
  const [seed, setSeed] = useState(1234);
  const [data, setData] = useState<Record<string, unknown>[]>([]);
  const [format, setFormat] = useState<OutFormat>('json');
  const [o, setO] = useState<OutOptions>({ delimiter: ',', header: true, indent: 2, nest: true, table: 'users', excelSheet: 'Data' });
  const [view, setView] = useState<'table' | 'text'>('table');
  const [ms, setMs] = useState(0);
  const [note, setNote] = useState('');
  const aspect = usePageAspect(1.35, 0.62);
  const info = outInfo(format);

  // first visit: a fresh seed so each person sees different data
  useEffect(() => {
    const t = window.setTimeout(() => setSeed(newSeed()), 0);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    let live = true;
    const t = window.setTimeout(
      async () => {
        const f = await loadFaker(locale);
        if (!live) return;
        const t0 = performance.now();
        f.seed(seed);
        // dates count back from "now": pin it to today so the same seed gives the same rows
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        f.setDefaultRefDate(today);
        const rows = Array.from({ length: count }, (_, i) => generateRecord(f, fields, i));
        setMs(performance.now() - t0);
        setData(rows);
      },
      count > 2000 ? 250 : 80,
    );
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [fields, count, locale, seed]);

  useEffect(() => {
    if (!note) return;
    const t = window.setTimeout(() => setNote(''), 2600);
    return () => window.clearTimeout(t);
  }, [note]);

  const flat = useMemo(() => data.map((r) => flatten(r)), [data]);
  const columns = useMemo(() => columnsOf(flat.slice(0, 50)), [flat]);

  const text = useMemo(() => {
    if (!data.length || info.binary) return '';
    if (format === 'json') return JSON.stringify(data, null, o.indent || undefined);
    if (format === 'jsonl') return data.map((r) => JSON.stringify(r)).join('\n');
    if (format === 'yaml') return yamlOf(data);
    return toText(flat, columns, format, o);
  }, [data, flat, columns, format, o, info]);

  const pickTemplate = (id: string) => {
    const t = TEMPLATES.find((x) => x.id === id);
    if (!t) return;
    setTemplate(id);
    setFields(t.make());
    setO((x) => ({ ...x, table: id }));
  };

  const download = async () => {
    if (!data.length) return;
    const name = `${template || 'data'}.${info.ext}`;
    const blob = info.binary ? await toBlob(flat, columns, format, o) : new Blob([text], { type: `${info.mime};charset=utf-8` });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    if (text) setOutputGlobal(text);
    setNote(`Saved ${name} · ${formatBytes(blob.size)}`);
  };

  /* ---------- panels ---------- */

  const templatesPanel = (
    <PanelSection>
      <div className="grid grid-cols-2 gap-2">
        {TEMPLATES.map((t) => (
          <ChoiceTile key={t.id} selected={template === t.id} onClick={() => pickTemplate(t.id)} title={t.title} hint={t.hint} />
        ))}
      </div>
      <button
        type="button"
        className={cn(pageAction, 'mt-3 inline-flex items-center gap-1')}
        onClick={() => {
          setTemplate('');
          setFields([F('id', 'rowNumber'), F('name', 'fullName')]);
        }}
      >
        <ListPlus className="w-3.5 h-3.5" /> Start from scratch
      </button>
    </PanelSection>
  );

  const fieldsPanel = (
    <PanelSection title={`${fields.length} ${fields.length === 1 ? 'column' : 'columns'}`} hint="Name each column and pick the kind of data. Use the sliders icon for ranges, lists and empty cells.">
      <FieldList fields={fields} onChange={(f) => setFields(f)} />
    </PanelSection>
  );

  const settingsPanel = (
    <>
      <PanelSection>
        <Range id="rd-rows" label="Rows" value={count} min={1} max={10000} onChange={setCount} hint="Up to 10,000. The page shows the first 200." />
      </PanelSection>
      <PanelSection title="Country" hint="Names, addresses and phone numbers follow this country’s style.">
        <SelectField id="rd-locale" value={locale} onChange={setLocale} options={LOCALES.map((l) => ({ value: l.id, label: l.label }))} />
      </PanelSection>
      <PanelSection title="Same data every time" hint="The same number always makes the same rows. Share it so others get your exact data.">
        <input type="number" aria-label="Seed number" value={seed} onChange={(e) => setSeed(Math.max(0, Math.floor(Number(e.target.value) || 0)))} className={fieldClass} />
      </PanelSection>
      {(format === 'json' || format === 'csv' || format === 'sql') && (
        <PanelSection title="Format">
          {format === 'json' && (
            <ToggleRow title="One line" hint="No spaces or line breaks, for smaller files">
              <Switch checked={o.indent === 0} onChange={() => setO({ ...o, indent: o.indent ? 0 : 2 })} label="One line" />
            </ToggleRow>
          )}
          {format === 'csv' && (
            <ToggleRow title="Semicolons" hint="For Excel in countries that use a decimal comma">
              <Switch checked={o.delimiter === ';'} onChange={() => setO({ ...o, delimiter: o.delimiter === ';' ? ',' : ';' })} label="Use semicolons" />
            </ToggleRow>
          )}
          {format === 'sql' && (
            <label className="block text-sm text-gray-600 dark:text-gray-300">
              Table name
              <input value={o.table} onChange={(e) => setO({ ...o, table: e.target.value })} className={cn(fieldClass, 'mt-1.5')} />
            </label>
          )}
        </PanelSection>
      )}
    </>
  );

  /* ---------- page ---------- */

  const showTable = view === 'table' || !!info.binary;
  const page = (
    <Page>
      <PageSection
        label={`${count.toLocaleString()} rows · ${columns.length} columns`}
        accent
        action={
          !info.binary ? (
            <span className="flex items-center gap-3">
              {(['table', 'text'] as const).map((v) => (
                <button key={v} type="button" onClick={() => setView(v)} className={cn(pageAction, view === v && 'text-ft-ink dark:text-white underline underline-offset-4')}>
                  {v === 'table' ? 'Table' : info.label}
                </button>
              ))}
            </span>
          ) : null
        }
      >
        {!data.length ? (
          <p className="text-[15px] text-gray-300 dark:text-gray-600">{fields.length ? 'Making your data…' : 'Add a column in Fields to start.'}</p>
        ) : showTable ? (
          <Table rows={flat.slice(0, PREVIEW_ROWS)} columns={columns} total={count} />
        ) : (
          <div className="flex-1 min-h-0 overflow-auto whitespace-pre font-mono text-[12.5px] sm:text-[13px] leading-relaxed text-ft-ink dark:text-white select-text">
            {text.length > PREVIEW_CHARS ? `${text.slice(0, PREVIEW_CHARS)}\n…` : text}
          </div>
        )}
      </PageSection>
    </Page>
  );

  return (
    <div className="w-full">
      <SEOHelmet
        title="Random Data Generator — Fake Test Data as JSON, CSV, SQL or Excel"
        description="Make realistic test data in seconds: names, emails, addresses, prices, dates and more. Start from a template, pick a country, get up to 10,000 rows as JSON, CSV, SQL, Excel and more."
      />
      <Editor
        hints="info"
        tabs={[
          { id: 'templates', label: 'Templates', icon: LayoutTemplate, content: templatesPanel },
          { id: 'fields', label: 'Fields', icon: SlidersHorizontal, content: fieldsPanel },
          { id: 'settings', label: 'Settings', icon: Settings2, content: settingsPanel },
        ]}
        aspect={aspect}
        toolbar={
          <>
            <label className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
              <span className="hidden sm:inline">Rows</span>
              <input
                type="number"
                min={1}
                max={10000}
                value={count}
                onChange={(e) => setCount(Math.max(1, Math.min(10000, Math.floor(Number(e.target.value) || 1))))}
                aria-label="Number of rows"
                className="h-10 w-20 rounded-xl border-[1.5px] border-gray-200 dark:border-white/15 bg-white dark:bg-white/5 px-3 text-[15px] tabular-nums text-ft-ink dark:text-white focus:outline-none focus:border-ft-purple"
              />
            </label>
            <button type="button" className={toolbarSecondary} onClick={() => setSeed(newSeed())} aria-label="Make new data">
              <RefreshCw className="w-4 h-4" />
              <span className="hidden sm:inline">New data</span>
            </button>
            <SelectField id="rd-format" value={format} onChange={(v) => setFormat(v as OutFormat)} className="w-32 sm:w-36" options={OUTPUTS.map((f) => ({ value: f.id, label: f.label }))} />
          </>
        }
        actions={
          <>
            <DownloadAction onClick={download} disabled={!data.length} primary={!!info.binary} label={info.binary ? `Download .${info.ext}` : 'Download'} />
            {!info.binary && <CopyAction text={text} />}
          </>
        }
        canvas={page}
        footer={note || (data.length ? `${LOCALES.find((l) => l.id === locale)?.label} · seed ${seed} · made in ${Math.max(1, Math.round(ms))} ms` : 'Made on your device. All data is fake.')}
      />
    </div>
  );
}
