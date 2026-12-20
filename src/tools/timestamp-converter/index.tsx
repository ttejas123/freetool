'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarClock, Check, Clock, Copy, Globe2, Hourglass } from 'lucide-react';
import { SEOHelmet } from '../../components/SEOHelmet';
import { Editor, PanelSection, toolbarSecondary } from '@/components/tools/Editor';
import { fieldClass } from '@/components/tools/Studio';
import { ChoiceTile, CopyAction, Page, PageSection, PageTextarea, StatTile, TextInputButtons, usePageAspect } from '@/components/tools/TextKit';
import { cn } from '@/lib/utils';

/*
 * Timestamps in the Canva-style editor:
 *   panels Time zones / Difference / Build on the left,
 *   a page in the middle (a live clock, your timestamp or date, every format under it with its own Copy;
 *   several lines turn into a list),
 *   Now and Paste / Clear in the top bar, Copy all on the right.
 */

type Parsed = { date: Date; unit: string } | null;

/** Reads Unix seconds / ms / µs / ns (by number of digits) or any date text. */
const parse = (raw: string): Parsed => {
  const s = raw.trim();
  if (!s) return null;
  if (/^now$/i.test(s)) return { date: new Date(), unit: 'Now' };
  if (/^-?\d+(\.\d+)?$/.test(s)) {
    const n = Number(s);
    const digits = s.replace(/^-/, '').split('.')[0].length;
    if (digits <= 11) return { date: new Date(n * 1000), unit: 'Unix seconds' };
    if (digits <= 14) return { date: new Date(n), unit: 'Milliseconds' };
    if (digits <= 17) return { date: new Date(n / 1000), unit: 'Microseconds' };
    return { date: new Date(n / 1e6), unit: 'Nanoseconds' };
  }
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : { date: new Date(t), unit: 'Date text' };
};

const ZONES = [
  { id: 'UTC', label: 'UTC' },
  { id: 'America/Los_Angeles', label: 'Los Angeles' },
  { id: 'America/New_York', label: 'New York' },
  { id: 'America/Sao_Paulo', label: 'São Paulo' },
  { id: 'Europe/London', label: 'London' },
  { id: 'Europe/Paris', label: 'Paris' },
  { id: 'Europe/Berlin', label: 'Berlin' },
  { id: 'Africa/Lagos', label: 'Lagos' },
  { id: 'Asia/Dubai', label: 'Dubai' },
  { id: 'Asia/Kolkata', label: 'India' },
  { id: 'Asia/Singapore', label: 'Singapore' },
  { id: 'Asia/Shanghai', label: 'Shanghai' },
  { id: 'Asia/Tokyo', label: 'Tokyo' },
  { id: 'Australia/Sydney', label: 'Sydney' },
  { id: 'Pacific/Auckland', label: 'Auckland' },
];

const inZone = (d: Date, zone: string) =>
  new Intl.DateTimeFormat(undefined, { timeZone: zone, dateStyle: 'medium', timeStyle: 'medium' }).format(d);

const relative = (d: Date, now: number) => {
  const diff = (d.getTime() - now) / 1000;
  const abs = Math.abs(diff);
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  const steps: [number, Intl.RelativeTimeFormatUnit][] = [
    [60, 'second'],
    [3600, 'minute'],
    [86400, 'hour'],
    [604800, 'day'],
    [2629800, 'week'],
    [31557600, 'month'],
    [Infinity, 'year'],
  ];
  const div = { second: 1, minute: 60, hour: 3600, day: 86400, week: 604800, month: 2629800, year: 31557600 };
  const [, unit] = steps.find(([lim]) => abs < lim)!;
  return rtf.format(Math.round(diff / div[unit as keyof typeof div]), unit);
};

const isoWeek = (d: Date) => {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t.getTime() - y.getTime()) / 86400000 + 1) / 7);
};
const dayOfYear = (d: Date) => Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 0)) / 86400000);

const breakdown = (ms: number) => {
  let s = Math.abs(Math.round(ms / 1000));
  const days = Math.floor(s / 86400);
  s -= days * 86400;
  const h = Math.floor(s / 3600);
  s -= h * 3600;
  const m = Math.floor(s / 60);
  s -= m * 60;
  return { days, h, m, s };
};

/** "2026-12-21T14:30" for a datetime-local field. */
const toLocalInput = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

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

export default function TimestampConverter() {
  const [input, setInput] = useState('');
  const [now, setNow] = useState(0);
  const [zones, setZones] = useState<string[]>(['UTC', 'America/New_York', 'Europe/London', 'Asia/Kolkata', 'Asia/Tokyo']);
  const [other, setOther] = useState('');
  const [build, setBuild] = useState('');
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const aspect = usePageAspect();

  // live clock (starts in the browser, so the server page has no clock)
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, []);

  const lines = input.split('\n').map((l) => l.trim()).filter(Boolean);
  const many = lines.length > 1;
  const parsed = useMemo(() => (many ? null : parse(input)), [input, many]);
  const list = useMemo(() => (many ? lines.map((l) => ({ raw: l, p: parse(l) })) : []), [many, lines]);

  const rows = useMemo(() => {
    if (!parsed) return [];
    const d = parsed.date;
    const ms = d.getTime();
    return [
      { label: 'Unix seconds', value: String(Math.floor(ms / 1000)) },
      { label: 'Milliseconds', value: String(ms) },
      { label: 'ISO 8601', value: d.toISOString() },
      { label: 'Your time', value: d.toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'long' }) },
      { label: 'UTC', value: d.toUTCString() },
      { label: 'Relative', value: now ? relative(d, now) : '' },
      { label: 'Week · day', value: `Week ${isoWeek(d)} · day ${dayOfYear(d)} of the year` },
    ];
  }, [parsed, now]);

  const otherParsed = parse(other);
  const diff = parsed && otherParsed ? otherParsed.date.getTime() - parsed.date.getTime() : null;
  const builtDate = build ? new Date(build) : null;

  const copyAll = many
    ? list.map((r) => `${r.raw}\t${r.p ? r.p.date.toISOString() : 'not a date'}`).join('\n')
    : [...rows.map((r) => `${r.label}: ${r.value}`), ...(parsed ? zones.map((z) => `${ZONES.find((x) => x.id === z)?.label}: ${inZone(parsed.date, z)}`) : [])].join('\n');

  /* ---------- panels ---------- */

  const zonesPanel = (
    <PanelSection title="Show the time in" hint="Pick the cities your team works in.">
      <div className="grid grid-cols-2 gap-2">
        {ZONES.map((z) => (
          <ChoiceTile
            key={z.id}
            selected={zones.includes(z.id)}
            onClick={() => setZones((s) => (s.includes(z.id) ? s.filter((x) => x !== z.id) : [...s, z.id]))}
            title={z.label}
            hint={now ? new Intl.DateTimeFormat(undefined, { timeZone: z.id, timeStyle: 'short' }).format(now) : ' '}
          />
        ))}
      </div>
    </PanelSection>
  );

  const diffPanel = (
    <>
      <PanelSection title="Compare with" hint="Another timestamp or date">
        <input value={other} onChange={(e) => setOther(e.target.value)} placeholder="e.g. 1735689600 or 2025-01-01" aria-label="Compare with" className={cn(fieldClass, 'font-mono')} />
        <button type="button" onClick={() => setOther(String(Math.floor(Date.now() / 1000)))} className={cn(toolbarSecondary, 'mt-2')}>
          Use now
        </button>
      </PanelSection>
      <PanelSection title="Difference">
        {diff != null ? (
          <>
            <div className="grid grid-cols-2 gap-2">
              <StatTile label="Days" value={breakdown(diff).days.toLocaleString()} />
              <StatTile label="Hours" value={breakdown(diff).h} />
              <StatTile label="Minutes" value={breakdown(diff).m} />
              <StatTile label="Seconds" value={breakdown(diff).s} />
            </div>
            <p className="mt-3 text-sm text-gray-600 dark:text-gray-300">
              {Math.abs(Math.round(diff / 1000)).toLocaleString()} seconds in total · the second date is {diff >= 0 ? 'later' : 'earlier'}.
            </p>
          </>
        ) : (
          <p className="text-sm text-gray-500 dark:text-gray-400">{parsed ? 'Add a second date above.' : 'Add a timestamp on the page first.'}</p>
        )}
      </PanelSection>
    </>
  );

  const buildPanel = (
    <>
      <PanelSection title="Pick a date and time" hint="In your own time zone">
        <input type="datetime-local" value={build} onChange={(e) => setBuild(e.target.value)} aria-label="Date and time" className={fieldClass} />
        <button type="button" onClick={() => setBuild(toLocalInput(new Date()))} className={cn(toolbarSecondary, 'mt-2')}>
          Now
        </button>
      </PanelSection>
      {builtDate && !Number.isNaN(builtDate.getTime()) && (
        <PanelSection title="Timestamp">
          <ul className="space-y-1.5">
            {[
              ['Unix seconds', String(Math.floor(builtDate.getTime() / 1000))],
              ['Milliseconds', String(builtDate.getTime())],
              ['ISO 8601', builtDate.toISOString()],
            ].map(([l, v]) => (
              <li key={l} className="flex items-center gap-2 rounded-xl bg-ft-mist dark:bg-white/5 pl-3 pr-1 py-1">
                <span className="min-w-0 flex-1">
                  <span className="block text-[11px] text-gray-500">{l}</span>
                  <span className="block truncate font-mono text-[13px] text-ft-ink dark:text-white">{v}</span>
                </span>
                <RowCopy value={v} />
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => setInput(String(Math.floor(builtDate.getTime() / 1000)))} className={cn(toolbarSecondary, 'mt-3 w-full')}>
            Put it on the page
          </button>
        </PanelSection>
      )}
    </>
  );

  /* ---------- page ---------- */

  const page = (
    <Page>
      <div className="flex items-center justify-between gap-3 border-b border-gray-100 dark:border-white/10 px-5 sm:px-8 py-3">
        <span className="min-w-0">
          <span className="block text-xs font-medium uppercase tracking-[0.14em] text-gray-400">Now</span>
          <span className="block font-mono text-lg sm:text-2xl font-semibold tabular-nums tracking-[-0.02em] text-ft-ink dark:text-white">{now ? Math.floor(now / 1000) : '—'}</span>
        </span>
        <span className="hidden sm:block text-right text-sm text-gray-500 dark:text-gray-400 tabular-nums">{now ? new Date(now).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'medium' }) : ''}</span>
      </div>
      <PageSection label={many ? `${lines.length} timestamps` : parsed ? `Your timestamp · ${parsed.unit}` : 'Your timestamp or date'} htmlFor="ts-input" className="flex-[0.45]">
        <PageTextarea id="ts-input" ref={boxRef} value={input} onChange={setInput} mono placeholder="Paste 1700000000, 1700000000000 or a date like 2026-05-01 14:30. One per line for a list." />
        {input.trim() && !many && !parsed && <p className="pt-1 text-sm text-[#be123c]">That does not look like a timestamp or a date.</p>}
      </PageSection>
      <PageSection label={many ? 'Dates' : 'Formats'} accent tint divider className="flex-[1.55]">
        <ul className="flex-1 min-h-0 overflow-auto space-y-1" aria-live="polite">
          {many
            ? list.map((r, i) => (
                <li key={i} className="flex items-center gap-3 rounded-xl bg-white/70 dark:bg-white/5 px-3 py-1.5">
                  <span className="w-36 shrink-0 truncate font-mono text-xs text-gray-500">{r.raw}</span>
                  <span className={cn('flex-1 min-w-0 truncate text-sm', r.p ? 'text-ft-ink dark:text-white' : 'text-[#be123c]')}>
                    {r.p ? r.p.date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'medium' }) : 'Not a date'}
                  </span>
                  {r.p && <RowCopy value={r.p.date.toISOString()} />}
                </li>
              ))
            : rows.length
              ? [
                  ...rows,
                  ...zones.map((z) => ({ label: ZONES.find((x) => x.id === z)?.label ?? z, value: inZone(parsed!.date, z), zone: true })),
                ].map((r) => (
                  <li key={r.label} className="flex items-center gap-3 rounded-xl bg-white/70 dark:bg-white/5 px-3 py-1.5">
                    <span className={cn('w-28 shrink-0 text-xs font-semibold', 'zone' in r ? 'text-ft-purple dark:text-ft-violet' : 'text-gray-500 dark:text-gray-400')}>{r.label}</span>
                    <span className="flex-1 min-w-0 truncate font-mono text-[13px] text-ft-ink dark:text-white">{r.value}</span>
                    <RowCopy value={r.value} />
                  </li>
                ))
              : <li className="text-gray-300 dark:text-gray-600">Every format and time zone shows here.</li>}
        </ul>
      </PageSection>
    </Page>
  );

  return (
    <div className="w-full">
      <SEOHelmet
        title="Unix Timestamp Converter — Seconds, Milliseconds, ISO and Time Zones"
        description="Convert Unix timestamps in seconds, milliseconds, microseconds or nanoseconds to dates and back. See any time zone, convert a list, find the time between two dates."
      />
      <Editor
        tabs={[
          { id: 'zones', label: 'Time zones', icon: Globe2, content: zonesPanel },
          { id: 'diff', label: 'Difference', icon: Hourglass, content: diffPanel },
          { id: 'build', label: 'Build', icon: CalendarClock, content: buildPanel },
        ]}
        aspect={aspect}
        toolbar={
          <>
            <button type="button" onClick={() => setInput(String(Math.floor(Date.now() / 1000)))} className={toolbarSecondary}>
              <Clock className="w-4 h-4" /> Now
            </button>
            <TextInputButtons value={input} onChange={setInput} focusRef={boxRef} />
          </>
        }
        actions={<CopyAction text={copyAll} label="Copy all" />}
        canvas={page}
        footer={parsed ? `${parsed.unit} · ${parsed.date.toISOString()}` : 'Seconds, milliseconds, microseconds and nanoseconds are found by their length'}
      />
    </div>
  );
}
