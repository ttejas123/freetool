'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import type { RegistryTool } from '@/tools/toolRegistry';
import { recordToolView } from '@/lib/toolStats';
import { PASTELS, PixelatedIcon, SectionHead } from './StudioSections';
import { QUICK_TOOLS, STEPS } from './QuickTools';
import { LiveArt } from './LiveArt';

/*
 * "Popular tools.": the most-opened tools take the stage one by one, each one really working: type on the
 * left, the result is the big picture on the right. The line under the stage fills, then the next tool
 * comes. It waits under the pointer or while out of view, and stops for good once someone uses a tool.
 */

type StageProps = { tool: RegistryTool };

/** Every tool has the same places: big words, what you type, the way into the full tool, the result. */
const Stage = ({ tool, title, field, children }: StageProps & { title: string[]; field?: React.ReactNode; children: React.ReactNode }) => (
  <div className="anim-fade-up grid h-full grid-rows-[auto_minmax(0,1fr)] gap-7 p-6 md:grid-cols-2 md:grid-rows-1 md:gap-12 md:p-10 lg:p-12">
    <div className="flex min-w-0 flex-col">
      <h3 className="text-[2.1rem] md:text-[clamp(2.4rem,5vw,6rem)] font-light leading-[1.02] tracking-[-0.055em]">
        {title.map((line) => (
          <span key={line} className="block">{line}</span>
        ))}
      </h3>
      <div className="mt-6 md:mt-auto">
        {field}
        <a
          href={`/${tool.path}/`}
          onClick={() => recordToolView(tool.id)}
          className="group mt-5 inline-flex items-center gap-2 text-base lg:text-lg font-light underline decoration-1 underline-offset-[6px] decoration-ft-ink/40 hover:decoration-current transition-colors"
        >
          Open {tool.name}
          <ArrowUpRight className="h-4 w-4 transition-transform group-hover:rotate-45" strokeWidth={1.5} aria-hidden="true" />
        </a>
      </div>
    </div>
    <div className="grid min-h-0 min-w-0 place-items-center">{children}</div>
  </div>
);

const Field = ({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) => (
  <input
    aria-label={label}
    value={value}
    onChange={(e) => onChange(e.target.value)}
    maxLength={300}
    spellCheck={false}
    autoComplete="off"
    autoCapitalize="off"
    className="w-full rounded-none border-0 border-b-2 border-ft-ink bg-transparent pb-3 text-2xl lg:text-[clamp(1.75rem,2.6vw,3rem)] font-light leading-tight tracking-[-0.04em] text-ft-ink outline-none focus:border-ft-purple transition-colors"
  />
);

const QrStage = ({ tool }: StageProps) => {
  const [text, setText] = useState('freetool.shop');
  const link = text.trim();
  // phones only open what starts with https://
  const value = /^[^\s:/]+\.[^\s]+$/.test(link) && !link.includes('@') ? `https://${link}` : link || ' ';
  return (
    <Stage tool={tool} title={['Type a link.', 'Get a QR code.']} field={<Field label="Link for the QR code" value={text} onChange={setText} />}>
      <QRCodeSVG value={value} level="M" bgColor="transparent" fgColor="#141414" className="h-full w-full md:justify-self-end" preserveAspectRatio="xMidYMid meet" />
    </Stage>
  );
};

const JsonStage = ({ tool }: StageProps) => {
  const [text, setText] = useState('{"tool":"JSON","free":true,"price":0}');
  let tidy = '';
  try {
    tidy = JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    // still being typed
  }
  return (
    <Stage tool={tool} title={['Paste messy JSON.', 'Get it clean.']} field={<Field label="JSON to format" value={text} onChange={setText} />}>
      <pre className="h-full w-full overflow-auto rounded-2xl bg-ft-ink p-5 md:p-8 font-mono text-base md:text-[clamp(1.1rem,1.9vw,2.2rem)] leading-[1.6] text-white">
        {tidy
          ? tidy.split(/("(?:[^"\\]|\\.)*"\s*:)/).map((part, i) => <span key={i} className={i % 2 ? 'text-ft-violet' : 'text-ft-lime'}>{part}</span>)
          : <span className="text-white/60">Not valid JSON yet.</span>}
      </pre>
    </Stage>
  );
};

const PIPE = ['Trim', 'lowercase', 'Slug'];

const PipelineStage = ({ tool }: StageProps) => {
  const [text, setText] = useState('  My Summer Photos 2026 ');
  const rows = PIPE.map((name, i) => ({ name, out: PIPE.slice(0, i + 1).reduce((t, s) => STEPS[s](t), text) }));
  return (
    <Stage tool={tool} title={['Type some text.', 'Fix it step by step.']} field={<Field label="Text for the pipeline" value={text} onChange={setText} />}>
      <ol className="w-full">
        {rows.map(({ name, out }, i) => (
          <li key={name}>
            {i > 0 && <span aria-hidden="true" className="ml-8 block h-4 md:h-8 w-0.5 bg-ft-ink" />}
            <div className={`rounded-2xl px-5 py-3 md:px-8 md:py-6 ${i === rows.length - 1 ? 'bg-ft-ink text-white' : 'bg-white'}`}>
              <span className="block text-sm opacity-60 first-letter:uppercase">{name}</span>
              <span className="block truncate text-xl md:text-[clamp(1.4rem,2.3vw,2.8rem)] font-light leading-tight tracking-[-0.04em]">{out || '\u00a0'}</span>
            </div>
          </li>
        ))}
      </ol>
    </Stage>
  );
};

const FileStage = ({ tool }: StageProps) => (
  <Stage tool={tool} title={['Pick a file.', 'Share one link.']}>
    <div className="scale-[1.15] md:scale-[1.3] xl:scale-[1.8]">
      <LiveArt tool={tool} />
    </div>
  </Stage>
);

/** Any other tool that becomes popular: its small working version, or its picture. */
const OtherStage = ({ tool }: StageProps) => {
  const Quick = QUICK_TOOLS[tool.id];
  return (
    <Stage tool={tool} title={[tool.name]}>
      {Quick ? (
        <div className="max-h-full w-full overflow-auto rounded-2xl bg-white p-4 md:p-6">
          <Quick />
        </div>
      ) : (
        <div className="scale-[1.15] md:scale-[1.3] xl:scale-[1.6]">
          <LiveArt tool={tool} />
        </div>
      )}
    </Stage>
  );
};

const STAGES: Partial<Record<string, (p: StageProps) => React.ReactElement>> = {
  'qr-generator': QrStage,
  'json-formatter': JsonStage,
  'pipeline-builder': PipelineStage,
  'file-share': FileStage,
};

export const PopularTools = ({ tools }: { tools: RegistryTool[] }) => {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [held, setHeld] = useState(false);
  const [used, setUsed] = useState(false);
  const [seen, setSeen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!box.current) return;
    const io = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { threshold: 0.35 });
    io.observe(box.current);
    return () => io.disconnect();
  }, []);

  const at = Math.max(0, tools.findIndex((t) => t.id === activeId));
  const tool = tools[at];
  if (!tool) return null;
  const Show = STAGES[tool.id] ?? OtherStage;

  return (
    <section className="mx-auto max-w-[1920px] px-4 md:px-6 mb-28 md:mb-36">
      <SectionHead title="Popular tools." text="The ones people open most. Try them right here." href="/tools/" link="All tools" />

      <div
        ref={box}
        onPointerEnter={(e) => e.pointerType === 'mouse' && setHeld(true)}
        onPointerLeave={() => setHeld(false)}
      >
        <div
          id="popular-stage"
          role="tabpanel"
          aria-label={tool.name}
          onFocus={() => setUsed(true)}
          onPointerDown={() => setUsed(true)}
          className={`h-[600px] md:h-[clamp(480px,43vw,760px)] overflow-hidden rounded-[20px] text-ft-ink transition-colors duration-700 ${PASTELS[at % PASTELS.length]}`}
        >
          <Show key={tool.id} tool={tool} />
        </div>

        <div role="tablist" aria-label="Popular tools" className="mt-5 grid auto-cols-fr grid-flow-col gap-3 text-gray-900 dark:text-white">
          {tools.map((t, i) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={i === at}
              aria-controls="popular-stage"
              aria-label={t.name}
              onClick={() => {
                setActiveId(t.id);
                setUsed(true);
              }}
              className={`min-w-0 text-left transition-opacity duration-300 ${i === at ? '' : 'opacity-45 hover:opacity-100'}`}
            >
              <span className="block h-0.5 overflow-hidden bg-gray-300 dark:bg-white/25">
                {i === at && (
                  <span
                    className={`block h-full bg-current ${used ? '' : 'popular-fill'}`}
                    style={{ animationPlayState: held || !seen ? 'paused' : 'running' }}
                    onAnimationEnd={() => setActiveId(tools[(at + 1) % tools.length].id)}
                  />
                )}
              </span>
              <span className="flex items-center gap-3 py-4">
                <PixelatedIcon icon={t.icon} className="h-7 w-7 shrink-0" />
                <span className="hidden truncate text-lg lg:text-xl font-light tracking-[-0.03em] md:block">{t.name}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
};
