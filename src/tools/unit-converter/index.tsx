'use client';

import { useState } from 'react';
import { ArrowUpDown, Check, ChevronDown, Copy, History, LayoutGrid, SlidersHorizontal } from 'lucide-react';
import { SEOHelmet } from '../../components/SEOHelmet';
import { Editor, PanelSection, ToolbarSegment, toolbarSecondary } from '@/components/tools/Editor';
import { Switch, fieldClass } from '@/components/tools/Studio';
import { CopyAction, Page, PageSection, ToggleRow, usePageAspect } from '@/components/tools/TextKit';
import { cn } from '@/lib/utils';
import { categories, convert, type Category } from './units';

/*
 * Units in the Canva-style editor:
 *   panels Kind / Number style / History on the left,
 *   a page in the middle (From and To, both editable, then the value in every unit of the kind),
 *   Swap in the top bar, Copy on the right.
 */

type Precision = 'auto' | '2' | '4' | '8';

/** Two common pairs for each kind, shown as quick picks. */
const QUICK: Record<string, [string, string][]> = {
  length: [['km', 'mi'], ['cm', 'in'], ['m', 'ft']],
  mass: [['kg', 'lb'], ['g', 'oz'], ['st', 'kg']],
  temperature: [['c', 'f'], ['f', 'c'], ['c', 'k']],
  area: [],
  volume: [],
  speed: [],
  digital: [],
  time: [],
  energy: [],
  pressure: [],
  fuel: [['mpg', 'l100km'], ['l100km', 'mpg']],
  angle: [['deg', 'rad'], ['rad', 'deg']],
  power: [['kw', 'hp'], ['hp', 'kw']],
  frequency: [['rpm', 'hz'], ['mhz', 'ghz']],
};

const short = (label: string) => label.match(/\(([^)]+)\)/)?.[1] ?? label;

const UnitSelect = ({ cat, value, onChange, label }: { cat: Category; value: string; onChange: (v: string) => void; label: string }) => (
  <div className="relative w-[46%] sm:w-64 shrink-0">
    <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} className={cn(fieldClass, 'appearance-none pr-9 cursor-pointer text-sm sm:text-[15px]')}>
      {cat.units.map((u) => (
        <option key={u.id} value={u.id}>
          {u.label}
        </option>
      ))}
    </select>
    <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
  </div>
);

const RowCopy = ({ value }: { value: string }) => {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setDone(true);
          setTimeout(() => setDone(false), 1400);
        } catch {
          /* blocked */
        }
      }}
      aria-label={`Copy ${value}`}
      className="shrink-0 w-8 h-8 rounded-lg grid place-items-center text-gray-400 hover:text-ft-ink hover:bg-white dark:hover:bg-white/10 dark:hover:text-white"
    >
      {done ? <Check className="w-4 h-4 text-ft-purple" /> : <Copy className="w-4 h-4" />}
    </button>
  );
};

export default function UnitConverter() {
  const [catId, setCatId] = useState('length');
  const [fromId, setFromId] = useState('km');
  const [toId, setToId] = useState('mi');
  const [value, setValue] = useState('1');
  const [side, setSide] = useState<'from' | 'to'>('from'); // which box you typed in
  const [precision, setPrecision] = useState<Precision>('auto');
  const [group, setGroup] = useState(true);
  const [history, setHistory] = useState<string[]>([]);
  const aspect = usePageAspect();

  const cat = categories.find((c) => c.id === catId)!;
  const from = cat.units.find((u) => u.id === fromId) ?? cat.units[0];
  const to = cat.units.find((u) => u.id === toId) ?? cat.units[1] ?? cat.units[0];

  const fmt = (n: number) => {
    if (!Number.isFinite(n)) return '∞';
    if (precision === 'auto') {
      const abs = Math.abs(n);
      if (abs !== 0 && (abs < 1e-6 || abs >= 1e15)) return n.toExponential(6).replace(/\.?0+e/, 'e');
      const r = Number(n.toPrecision(10));
      return group ? r.toLocaleString(undefined, { maximumFractionDigits: 10 }) : String(r);
    }
    const d = Number(precision);
    return group ? n.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: d }) : String(Number(n.toFixed(d)));
  };

  const num = parseFloat(value.replace(/,/g, ''));
  const valid = value.trim() !== '' && !Number.isNaN(num);
  // the box you typed in keeps your text; the other one shows the answer
  const fromNum = valid ? (side === 'from' ? num : convert(num, to, from)) : NaN;
  const toNum = valid ? (side === 'to' ? num : convert(num, from, to)) : NaN;
  const fromText = side === 'from' ? value : valid ? fmt(fromNum) : '';
  const toText = side === 'to' ? value : valid ? fmt(toNum) : '';

  const all = Number.isNaN(fromNum) ? [] : cat.units.map((u) => ({ id: u.id, label: u.label, value: fmt(convert(fromNum, from, u)) }));

  const remember = () => {
    if (!valid) return;
    const line = `${fmt(fromNum)} ${short(from.label)} = ${fmt(toNum)} ${short(to.label)}`;
    setHistory((h) => [line, ...h.filter((x) => x !== line)].slice(0, 12));
  };

  const pickCat = (id: string) => {
    const c = categories.find((x) => x.id === id)!;
    const q = QUICK[id]?.[0];
    setCatId(id);
    setFromId(q?.[0] ?? c.units[0].id);
    setToId(q?.[1] ?? c.units[1]?.id ?? c.units[0].id);
    setValue('1');
    setSide('from');
  };
  const swap = () => {
    remember();
    setFromId(to.id);
    setToId(from.id);
    setSide(side === 'from' ? 'to' : 'from');
  };

  /* ---------- panels ---------- */

  const kindPanel = (
    <PanelSection>
      <div className="grid grid-cols-2 gap-2">
        {categories.map((c) => {
          const on = c.id === catId;
          const Icon = c.icon;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => pickCat(c.id)}
              aria-pressed={on}
              className={cn(
                'flex items-center gap-2.5 rounded-xl border-[1.5px] px-3 py-2.5 text-left text-sm font-semibold transition-colors',
                on ? 'border-ft-purple ring-4 ring-ft-purple/15 text-ft-purple dark:text-ft-violet' : 'border-gray-200 dark:border-white/10 text-ft-ink dark:text-white hover:border-gray-900 dark:hover:border-white',
              )}
            >
              <Icon className="w-4 h-4 shrink-0" strokeWidth={1.8} />
              <span className="truncate">{c.label}</span>
            </button>
          );
        })}
      </div>
    </PanelSection>
  );

  const stylePanel = (
    <>
      <PanelSection title="Decimal places">
        <ToolbarSegment
          label="Decimal places"
          value={precision}
          onChange={setPrecision}
          options={[
            { value: 'auto', label: 'Auto' },
            { value: '2', label: '2' },
            { value: '4', label: '4' },
            { value: '8', label: '8' },
          ]}
        />
      </PanelSection>
      <PanelSection>
        <ToggleRow title="Group thousands" hint="1,000,000 instead of 1000000">
          <Switch checked={group} onChange={() => setGroup(!group)} label="Group thousands" />
        </ToggleRow>
      </PanelSection>
    </>
  );

  const historyPanel = (
    <PanelSection hint="Conversions you swapped or copied. Only for this visit.">
      {history.length ? (
        <ul className="space-y-1.5">
          {history.map((h) => (
            <li key={h} className="flex items-center gap-2 rounded-xl bg-ft-mist dark:bg-white/5 pl-3 pr-1 py-1">
              <span className="flex-1 min-w-0 truncate text-sm text-ft-ink dark:text-white">{h}</span>
              <RowCopy value={h} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-gray-500 dark:text-gray-400">Nothing yet.</p>
      )}
      {history.length > 0 && (
        <button type="button" onClick={() => setHistory([])} className={cn(toolbarSecondary, 'mt-3 w-full')}>
          Clear history
        </button>
      )}
    </PanelSection>
  );

  /* ---------- page ---------- */

  const box = (which: 'from' | 'to') => {
    const isFrom = which === 'from';
    return (
      <div>
        <label htmlFor={`uc-${which}`} className="block mb-1.5 text-xs font-medium uppercase tracking-[0.14em] text-gray-400">
          {isFrom ? 'From' : 'To'}
        </label>
        <div className="flex items-center gap-2 sm:gap-3">
          <input
            id={`uc-${which}`}
            inputMode="decimal"
            value={isFrom ? fromText : toText}
            onChange={(e) => {
              setSide(which);
              setValue(e.target.value);
            }}
            onFocus={(e) => e.target.select()}
            placeholder="0"
            className={cn(
              'min-w-0 flex-1 bg-transparent text-3xl sm:text-5xl font-semibold tabular-nums tracking-[-0.04em] focus:outline-none placeholder:text-gray-300',
              isFrom ? 'text-ft-ink dark:text-white' : 'text-ft-purple dark:text-ft-violet',
            )}
          />
          <UnitSelect cat={cat} value={isFrom ? from.id : to.id} onChange={isFrom ? setFromId : setToId} label={isFrom ? 'From unit' : 'To unit'} />
        </div>
      </div>
    );
  };

  const page = (
    <Page>
      <div className="px-5 sm:px-8 pt-5 sm:pt-7 pb-4 space-y-3">
        {box('from')}
        <div className="flex items-center gap-3">
          <span className="h-px flex-1 bg-gray-100 dark:bg-white/10" />
          <button type="button" onClick={swap} aria-label="Swap units" className="w-9 h-9 rounded-full border-[1.5px] border-gray-200 dark:border-white/15 grid place-items-center text-gray-500 hover:border-gray-900 hover:text-ft-ink dark:hover:border-white dark:hover:text-white">
            <ArrowUpDown className="w-4 h-4" />
          </button>
          <span className="h-px flex-1 bg-gray-100 dark:bg-white/10" />
        </div>
        {box('to')}
        {QUICK[catId]?.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {QUICK[catId].map(([a, b]) => {
              const ua = cat.units.find((u) => u.id === a)!;
              const ub = cat.units.find((u) => u.id === b)!;
              const on = from.id === a && to.id === b;
              return (
                <button
                  key={a + b}
                  type="button"
                  onClick={() => {
                    setFromId(a);
                    setToId(b);
                    setSide('from');
                  }}
                  className={cn('rounded-full border px-3 py-1 text-xs font-medium transition-colors', on ? 'border-ft-purple text-ft-purple bg-ft-lilac/60' : 'border-gray-200 dark:border-white/15 text-gray-600 dark:text-gray-300 hover:border-gray-900')}
                >
                  {short(ua.label)} → {short(ub.label)}
                </button>
              );
            })}
          </div>
        )}
      </div>
      <PageSection label={`Every ${cat.label.toLowerCase()} unit`} accent tint divider>
        <ul className="flex-1 min-h-0 overflow-auto grid sm:grid-cols-2 gap-1.5 content-start">
          {all.map((r) => (
            <li key={r.id} className={cn('flex items-center gap-2 rounded-xl pl-3 pr-1 py-1', r.id === to.id ? 'bg-ft-lilac/70 dark:bg-ft-purple/20' : 'bg-white/70 dark:bg-white/5')}>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-mono text-[13px] font-semibold text-ft-ink dark:text-white">{r.value}</span>
                <span className="block truncate text-[11px] text-gray-500">{r.label}</span>
              </span>
              <RowCopy value={r.value} />
            </li>
          ))}
          {!all.length && <li className="text-gray-300">Type a number to see it in every unit.</li>}
        </ul>
      </PageSection>
    </Page>
  );

  const result = valid ? `${fmt(fromNum)} ${short(from.label)} = ${fmt(toNum)} ${short(to.label)}` : '';

  return (
    <div className="w-full">
      <SEOHelmet
        title="Unit Converter — Length, Weight, Temperature, Data and 11 More"
        description="Convert length, weight, temperature, area, volume, speed, data, time, energy, pressure, fuel, angle, power and frequency. Both ways, every unit at once, with history."
      />
      <Editor
        tabs={[
          { id: 'kind', label: 'Kind', icon: LayoutGrid, content: kindPanel },
          { id: 'style', label: 'Numbers', icon: SlidersHorizontal, content: stylePanel },
          { id: 'history', label: 'History', icon: History, content: historyPanel },
        ]}
        aspect={aspect}
        toolbar={
          <>
            <span className="text-sm font-semibold text-ft-ink dark:text-white px-1">{cat.label}</span>
            <button type="button" onClick={swap} className={toolbarSecondary}>
              <ArrowUpDown className="w-4 h-4" />
              <span className="hidden sm:inline">Swap</span>
            </button>
          </>
        }
        actions={
          <span onClick={remember}>
            <CopyAction text={result} />
          </span>
        }
        canvas={page}
        footer={result || 'Type in either box; the other one updates'}
      />
    </div>
  );
}
