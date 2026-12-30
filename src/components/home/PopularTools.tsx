'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, ChevronDown, X } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import type { RegistryTool } from '@/tools/toolRegistry';
import { recordToolView } from '@/lib/toolStats';
import { PASTELS, PixelatedIcon, SectionHead } from './StudioSections';
import { ToolArt } from './ToolArt';
import { HowItWorks } from './HowItWorks';
import { QUICK_TOOLS, STEPS } from './QuickTools';

/*
 * "Popular tools.": the most-opened tools as one group of cards, white in light mode and black in dark, in two uneven columns. Each card
 * has its tool's illustration and a small working version of it, and folds down to its name. Once in view the cards slide
 * together, then their rows come in one by one out of a blur (.pop-* in index.css).
 */

/** Rows come in one after another: the nth thing in a card. */
const nth = (n: number) => ({ '--n': n }) as React.CSSProperties;

/** The round light at the end of a row: amber when the row is on. */
const Light = ({ on }: { on: boolean }) => (
  <span aria-hidden="true" className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border transition-colors duration-300 ${on ? 'border-amber-500/50 bg-amber-500/15' : 'border-gray-300 dark:border-white/15 bg-white dark:bg-white/5'}`}>
    <span className={`h-3 w-3 rounded-full bg-amber-500 transition-[scale,opacity] duration-300 ${on ? '' : 'scale-0 opacity-0'}`} />
  </span>
);

const ROW = 'pop-in flex w-full items-center gap-4 rounded-xl border px-3 py-2.5 text-left transition-colors duration-300';
const rowTone = (on: boolean) => (on ? 'border-gray-300 dark:border-white/20 bg-gray-100 dark:bg-white/[0.06] text-ft-ink dark:text-white' : 'border-transparent bg-gray-50 dark:bg-white/[0.02] text-gray-600 dark:text-white/65 hover:bg-gray-100 dark:hover:bg-white/[0.06] hover:text-ft-ink dark:hover:text-white');

const Field = ({ label, value, onChange, n = 0 }: { label: string; value: string; onChange: (v: string) => void; n?: number }) => (
  <input
    aria-label={label}
    value={value}
    onChange={(e) => onChange(e.target.value)}
    maxLength={300}
    spellCheck={false}
    autoComplete="off"
    autoCapitalize="off"
    style={nth(n)}
    className="pop-in w-full rounded-xl border border-gray-300 dark:border-white/15 bg-gray-100 dark:bg-white/[0.04] px-4 py-3 text-base md:text-lg font-light tracking-[-0.02em] text-ft-ink dark:text-white outline-none transition-colors focus:border-amber-500"
  />
);

/** What the text means as JSON, or undefined while it is still being typed. */
const parse = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};
const NotYet = () => <p className="px-1 py-3 text-gray-600 dark:text-white/60">Not valid JSON yet.</p>;

/* ─── What each card does ───────────────────────────────────────────────── */

const PIPE = ['Trim', 'lowercase', 'Slug'];

const PipelineCard = () => {
  const [text, setText] = useState('  My Summer Photos 2026 ');
  const [on, setOn] = useState(PIPE);
  const out = PIPE.filter((s) => on.includes(s)).reduce((t, s) => STEPS[s](t), text);
  return (
    <>
      <Field label="Text for the pipeline" value={text} onChange={setText} />
      <div className="my-2 grid gap-1">
        {PIPE.map((step, i) => {
          const is = on.includes(step);
          return (
            <button
              key={step}
              type="button"
              aria-pressed={is}
              onClick={() => setOn(is ? on.filter((s) => s !== step) : [...on, step])}
              style={nth(i + 1)}
              className={`${ROW} cursor-pointer ${rowTone(is)}`}
            >
              <span className="font-mono text-[13px] text-gray-600 dark:text-white/60">{i + 1}</span>
              <span className="flex-1 text-base md:text-lg font-light first-letter:uppercase">{step}</span>
              <Light on={is} />
            </button>
          );
        })}
      </div>
      <p style={nth(4)} className="pop-in truncate px-1 pt-2 font-mono text-[15px] text-amber-700 dark:text-amber-400" aria-live="polite">
        {out || '\u00a0'}
      </p>
    </>
  );
};

const JsonCard = () => {
  const [text, setText] = useState('{"tool":"JSON","free":true,"price":0}');
  const data = parse(text);
  return (
    <>
      <Field label="JSON to format" value={text} onChange={setText} />
      <div style={nth(1)} className="pop-in mt-2 h-[190px] overflow-auto rounded-xl bg-gray-100 dark:bg-white/[0.03] px-4 py-3">
        {data === undefined ? (
          <NotYet />
        ) : (
          <pre className="font-mono text-[15px] leading-[1.8] text-gray-600 dark:text-white/65">
            {(JSON.stringify(data, null, 2) ?? '').split(/("(?:[^"\\]|\\.)*"\s*:)/).map((part, i) => (
              <span key={i} className={i % 2 ? 'text-ft-ink dark:text-white' : 'text-amber-700 dark:text-amber-400'}>{part}</span>
            ))}
          </pre>
        )}
      </div>
    </>
  );
};

/** Every key of the JSON is a tile; its cross takes the key out of the text. */
const ViewerCard = () => {
  const [text, setText] = useState('{"shop":"FreeTool","open":true,"tools":["QR","JSON"],"team":{"size":4}}');
  const data = parse(text);
  const list = Array.isArray(data);
  const keys = data !== null && typeof data === 'object' ? Object.entries(data) : [];
  const drop = (key: string) => {
    const left = keys.filter(([k]) => k !== key);
    setText(JSON.stringify(list ? left.map(([, v]) => v) : Object.fromEntries(left)));
  };
  return (
    <>
      <Field label="JSON to view" value={text} onChange={setText} />
      {data === undefined ? (
        <NotYet />
      ) : (
        <div className="mt-2 grid max-h-[260px] grid-cols-2 gap-1.5 overflow-auto">
          {keys.map(([k, v], i) => (
            <div key={k} style={nth(Math.min(i, 5) + 1)} className="pop-in relative min-w-0 rounded-xl bg-gray-100 dark:bg-white/[0.04] px-4 py-3">
              <span className="block truncate pr-7 font-mono text-[13px] text-gray-600 dark:text-white/60">{k}</span>
              <span className="mt-2 block truncate text-base md:text-lg font-light">{JSON.stringify(v)}</span>
              <button type="button" aria-label={`Remove ${k}`} onClick={() => drop(k)} className="absolute right-1.5 top-1.5 grid h-8 w-8 cursor-pointer place-items-center rounded-full text-gray-600 dark:text-white/60 transition-colors hover:text-ft-ink dark:hover:text-white">
                <X className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </div>
          ))}
          {!keys.length && <p className="col-span-2 px-1 py-3 font-mono text-[15px] text-amber-700 dark:text-amber-400">{JSON.stringify(data)}</p>}
        </div>
      )}
    </>
  );
};

const QrCard = () => {
  const [text, setText] = useState('freetool.shop');
  const link = text.trim();
  // phones only open what starts with https://
  const value = /^[^\s:/]+\.[^\s]+$/.test(link) && !link.includes('@') ? `https://${link}` : link || ' ';
  return (
    <>
      <Field label="Link for the QR code" value={text} onChange={setText} />
      <div style={nth(1)} className="pop-in mt-2 grid place-items-center rounded-xl bg-gray-100 p-5 dark:bg-white">
        <QRCodeSVG value={value} level="M" fgColor="#141414" className="h-[180px] w-[180px]" />
      </div>
    </>
  );
};

const CARDS: Partial<Record<string, () => React.ReactNode>> = {
  'color-palette': () => null, // its illustration says enough
  'pipeline-builder': PipelineCard,
  'json-formatter': JsonCard,
  'json-viewer': ViewerCard,
  'qr-generator': QrCard,
};

/** Any other tool that becomes popular: its small working version, or nothing but its illustration. */
const Body = ({ tool }: { tool: RegistryTool }) => {
  const Own = CARDS[tool.id];
  if (Own) return <Own />;
  const Quick = QUICK_TOOLS[tool.id];
  if (!Quick) return null;
  return (
    <div style={nth(0)} className="pop-in rounded-xl border border-gray-200 bg-white p-4 text-ft-ink dark:border-transparent">
      <Quick />
    </div>
  );
};

/* ─── The cards ─────────────────────────────────────────────────────────── */

/** The tool's illustration. Under the mouse, or after a tap, a line drawing shows how the tool works instead. */
const Picture = ({ tool, tone }: { tool: RegistryTool; tone: string }) => {
  const [how, setHow] = useState(false);
  return (
    <div
      aria-hidden="true"
      style={nth(0)}
      onPointerEnter={(e) => e.pointerType === 'mouse' && setHow(true)}
      onPointerLeave={(e) => e.pointerType === 'mouse' && setHow(false)}
      onPointerUp={(e) => e.pointerType !== 'mouse' && setHow(!how)}
      className={`pop-in relative grid h-44 place-items-center overflow-hidden rounded-xl text-ft-ink not-last:mb-2 md:h-52 ${tone}`}
    >
      <div className={`transition-[opacity,scale] duration-300 motion-reduce:transition-none md:scale-110 ${how ? 'scale-95 opacity-0 md:scale-100' : ''}`}>
        <ToolArt tool={tool} />
      </div>
      {how && (
        <div className="absolute inset-0 grid place-items-center">
          <HowItWorks id={tool.id} />
        </div>
      )}
    </div>
  );
};

const Card = ({ tool, from, tone }: { tool: RegistryTool; from: string; tone: string }) => {
  const [open, setOpen] = useState(true);
  const body = `popular-${tool.id}`;
  return (
    <article style={{ '--from': from } as React.CSSProperties} className="pop-card rounded-[20px] border border-gray-200 bg-white text-ft-ink dark:border-white/10 dark:bg-ft-ink dark:text-white">
      <header style={nth(0)} className="pop-in flex items-center gap-2 p-3 pl-4 md:pl-5">
        <h3 className="min-w-0 flex-1">
          <button type="button" aria-expanded={open} aria-controls={body} onClick={() => setOpen(!open)} className="group flex w-full cursor-pointer items-center gap-4 rounded-lg text-left">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-gray-100 dark:bg-white/[0.06] text-amber-700 dark:text-amber-400">
              <PixelatedIcon icon={tool.icon} className="h-6 w-6" />
            </span>
            <span className="min-w-0 flex-1 truncate text-lg md:text-xl font-normal leading-tight tracking-[-0.03em]">{tool.name}</span>
            <ChevronDown aria-hidden="true" className={`h-5 w-5 shrink-0 text-gray-600 dark:text-white/60 transition-[rotate,color] duration-500 group-hover:text-ft-ink dark:group-hover:text-white ${open ? 'rotate-180' : ''}`} strokeWidth={1.5} />
          </button>
        </h3>
        <a
          href={`/${tool.path}/`}
          aria-label={`Open ${tool.name}`}
          title={`Open ${tool.name}`}
          onClick={() => recordToolView(tool.id)}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-gray-600 dark:text-white/60 transition-[color,rotate] duration-300 hover:rotate-45 hover:text-ft-ink dark:hover:text-white"
        >
          <ArrowUpRight className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
        </a>
      </header>
      <div id={body} inert={!open} className={`grid transition-[grid-template-rows,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr] opacity-0'}`}>
        <div className="min-h-0 overflow-hidden">
          <div className="mx-4 border-t border-gray-200 dark:border-white/10 pb-4 pt-4 md:mx-5 md:pb-5">
            <Picture tool={tool} tone={tone} />
            <Body tool={tool} />
          </div>
        </div>
      </div>
    </article>
  );
};

/** Where each card slides in from, by its place in the ranking. */
const FROM = ['0 -28px', '28px 0', '0 32px', '-28px 12px'];

export const PopularTools = ({ tools: ranked }: { tools: RegistryTool[] }) => {
  const [kept, setKept] = useState<RegistryTool[] | null>(null);
  const [seen, setSeen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const tools = kept ?? ranked;
  // the ranking refreshes by itself; once someone uses a card, the cards stay where they are
  const keep = () => setKept((k) => k ?? ranked);

  useEffect(() => {
    if (!box.current) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        setSeen(true);
        io.disconnect();
      },
      { threshold: 0.2 }
    );
    io.observe(box.current);
    return () => io.disconnect();
  }, []);

  const card = (i: number) => tools[i] && <Card key={tools[i].id} tool={tools[i]} from={FROM[i]} tone={PASTELS[i % PASTELS.length]} />;

  return (
    <section className="mx-auto max-w-[1920px] px-4 md:px-6 mb-28 md:mb-36">
      <SectionHead title="Popular tools." text="The ones people open most. Try them right here." href="/tools/" link="All tools" />

      {/* first and last on the left, a step lower; the two between them on the right */}
      <div ref={box} onFocus={keep} onPointerDown={keep} className={`pop-cards grid grid-cols-1 items-start gap-2 lg:grid-cols-2 ${seen ? 'is-seen' : ''}`}>
        <div className="grid min-w-0 grid-cols-1 gap-2 lg:mt-20">{card(0)}{card(3)}</div>
        <div className="grid min-w-0 grid-cols-1 gap-2">{card(1)}{card(2)}</div>
      </div>
    </section>
  );
};
