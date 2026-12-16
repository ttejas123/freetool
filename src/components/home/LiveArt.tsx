'use client';

import { useEffect, useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import type { RegistryTool } from '@/tools/toolRegistry';
import { ToolArt } from './ToolArt';

/*
 * Looping "the tool is working" scenes for the Popular Tools cards.
 * Each scene steps through a short story (input → working → result) on a timer.
 * Elements set their own ink colours, so scenes work on pastel and dark cards.
 * With prefers-reduced-motion the scene shows its finished state and stays still.
 */

/** Steps 0..count-1 forever, `ms` apart. Frozen on the last step for reduced motion. */
const useStep = (count: number, ms: number) => {
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const t = window.setTimeout(() => setStep(count - 1));
      return () => window.clearTimeout(t);
    }
    const t = window.setInterval(() => {
      if (!document.hidden) setStep((s) => (s + 1) % count);
    }, ms);
    return () => window.clearInterval(t);
  }, [count, ms]);
  return step;
};

const Status = ({ busy, busyText, doneText, dark }: { busy: boolean; busyText: string; doneText: string; dark?: boolean }) => (
  <span
    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[10px] font-medium uppercase tracking-[0.08em] transition-colors duration-300 ${
      busy ? (dark ? 'bg-white/10 text-white' : 'bg-white/70 text-ft-ink') : 'bg-emerald-500 text-white'
    }`}
  >
    {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
    {busy ? busyText : doneText}
  </span>
);

/* ─── Color palette: photo is scanned, swatches pop out ─────────────────── */

const SWATCHES = ['#1f3b5c', '#4fa565', '#7fc97f', '#bcd7f5', '#ffd25e'];

const PaletteScene = () => {
  const step = useStep(9, 450); // 0-2 scanning, 3-7 swatches appear, 8 hold
  const shown = Math.max(0, step - 2);
  const scanning = step < 3;
  return (
    <div className="flex flex-col items-center gap-4">
      <div className="flex items-center gap-4">
        <div className="relative w-28 h-24 rounded-xl overflow-hidden bg-[#bcd7f5] shadow-md ring-4 ring-white">
          <span className="absolute top-[16%] right-[16%] w-[22%] aspect-square rounded-full bg-[#ffd25e]" />
          <span className="absolute -bottom-[30%] -left-[10%] w-[75%] aspect-square rounded-full bg-[#7fc97f]" />
          <span className="absolute -bottom-[45%] right-[-20%] w-[80%] aspect-square rounded-full bg-[#4fa565]" />
          <span className="absolute -bottom-[60%] left-[20%] w-[60%] aspect-square rounded-full bg-[#1f3b5c]" />
          {scanning && <span className="absolute inset-x-0 h-0.5 bg-white shadow-[0_0_12px_4px_rgba(255,255,255,0.8)] animate-[ftScan_1.3s_ease-in-out_infinite]" />}
        </div>
        <span className="text-ft-ink/60 text-lg">→</span>
        <div className="flex flex-col gap-1.5">
          {SWATCHES.map((c, i) => (
            <span
              key={c}
              className={`flex items-center gap-2 rounded-full bg-white pl-1 pr-2.5 py-1 shadow-sm transition-all duration-300 ${
                i < shown ? 'opacity-100 translate-x-0' : 'opacity-0 -translate-x-2'
              }`}
            >
              <span className="w-4 h-4 rounded-full" style={{ background: c }} />
              <span className="font-mono text-[10px] text-ft-ink">{c}</span>
            </span>
          ))}
        </div>
      </div>
      <Status busy={step < 8} busyText="Extracting colours" doneText="5 colours found" />
    </div>
  );
};

/* ─── Pipeline: text flows through steps, output updates ────────────────── */

const PIPE = [
  { step: 'Input', out: '  Hello FreeTool!  ' },
  { step: 'Trim', out: 'Hello FreeTool!' },
  { step: 'Slug', out: 'hello-freetool' },
  { step: 'Base64', out: 'aGVsbG8tZnJlZXRvb2w=' },
];

const PipelineScene = ({ dark }: { dark: boolean }) => {
  const step = useStep(PIPE.length + 1, 900); // last step holds the result
  const active = Math.min(step, PIPE.length - 1);
  return (
    <div className="flex flex-col items-center gap-5">
      <div className="relative flex items-center">
        {PIPE.map(({ step: name }, i) => (
          <div key={name} className="flex items-center">
            <span
              className={`relative z-10 px-3.5 py-1.5 rounded-full text-[10px] font-medium uppercase tracking-wider transition-all duration-300 ${
                i < active ? 'bg-white text-ft-ink' : i === active ? 'bg-ft-lime text-ft-ink scale-110 shadow-[0_0_0_4px_rgba(214,255,140,0.25)]' : dark ? 'bg-white/10 text-white/60' : 'bg-white/50 text-ft-ink/50'
              }`}
            >
              {name}
            </span>
            {i < PIPE.length - 1 && (
              <span className={`relative w-8 h-px mx-1 overflow-hidden ${dark ? 'bg-white/25' : 'bg-ft-ink/20'}`}>
                <span
                  className={`absolute inset-y-0 left-0 ${dark ? 'bg-ft-lime' : 'bg-ft-ink'} transition-all duration-700 ease-out ${i < active ? 'w-full' : 'w-0'}`}
                />
              </span>
            )}
          </div>
        ))}
      </div>
      <div className="w-[260px] rounded-lg bg-white px-4 py-2.5 font-mono text-sm text-ft-ink shadow-xl">
        <span className="text-[9px] uppercase tracking-wider text-gray-400 block mb-0.5">output</span>
        <span key={active} className="block truncate animate-[fadeInUp_0.3s_ease-out] whitespace-pre">
          {PIPE[active].out}
        </span>
      </div>
      <Status dark={dark} busy={step < PIPE.length} busyText={`Running ${PIPE[active].step.toLowerCase()}`} doneText="Pipeline done" />
    </div>
  );
};

/* ─── JSON: minified line → formatted, line by line ─────────────────────── */

const PRETTY = ['{', '  "tool": "JSON Formatter",', '  "runsIn": "browser",', '  "price": 0', '}'];

const JsonLine = ({ text }: { text: string }) => {
  const m = text.match(/^(\s*)("[^"]+")(: )(.*?)(,?)$/);
  if (!m) return <>{text}</>;
  const [, ind, key, colon, val, comma] = m;
  return (
    <>
      {ind}
      <span className="text-ft-purple">{key}</span>
      {colon}
      <span className={val.startsWith('"') ? 'text-blue-600' : 'text-rose-500'}>{val}</span>
      {comma}
    </>
  );
};

const JsonScene = () => {
  const step = useStep(10, 420); // 0-1 messy, 2 formatting, 3-7 lines, 8-9 valid
  const lines = Math.max(0, Math.min(PRETTY.length, step - 2));
  const messy = step < 2;
  return (
    <div className="flex flex-col items-center gap-4">
      <div className="w-[280px] bg-white text-ft-ink rounded-lg shadow-2xl overflow-hidden -rotate-2">
        <div className="flex items-center justify-between px-3 py-2 border-b border-black/5">
          <span className="flex gap-1.5">
            <span className="w-2 h-2 rounded-full bg-ft-pink" />
            <span className="w-2 h-2 rounded-full bg-ft-yellow" />
            <span className="w-2 h-2 rounded-full bg-ft-lime" />
          </span>
          <span className="text-[9px] tracking-wider text-gray-500">DATA.JSON</span>
        </div>
        <pre className="font-mono text-[11px] leading-[1.75] px-4 py-2.5 m-0 h-[118px] overflow-hidden">
          {messy ? (
            <span className="text-gray-500 break-all whitespace-pre-wrap">{'{"tool":"JSON Formatter","runsIn":"browser","price":0}'}</span>
          ) : (
            PRETTY.slice(0, lines).map((l) => (
              <span key={l} className="block animate-[fadeInUp_0.25s_ease-out]">
                <JsonLine text={l} />
              </span>
            ))
          )}
          {!messy && lines < PRETTY.length && <span className="inline-block w-1.5 h-3.5 bg-ft-ink align-middle animate-[ftBlink_1s_steps(1)_infinite]" />}
        </pre>
      </div>
      <Status busy={step < 8} busyText={messy ? 'Reading JSON' : 'Formatting'} doneText="Valid JSON" />
    </div>
  );
};

/* ─── Password: characters scramble, settle, strength fills ─────────────── */

const FINAL_PW = 'k9#Tq!2v·Lm4$';
const POOL = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$%&*';

const PasswordScene = () => {
  const step = useStep(22, 110); // 0-15 settling left→right, 16-21 hold
  // left→right, characters lock in; the rest cycle through pseudo-random symbols
  const settled = Math.min(FINAL_PW.length, Math.floor(step * 0.85));
  const noise = [...FINAL_PW].map((ch, i) => (i < settled ? ch : POOL[(i * 17 + step * 31 + i * step * 7) % POOL.length])).join('');
  const done = step >= 16;
  const strength = Math.min(100, Math.round((step / 16) * 100));
  return (
    <div className="flex flex-col items-center gap-4">
      <div className="flex items-center gap-2 rounded-xl bg-white px-5 py-3 shadow-xl">
        <span className="font-mono text-xl tracking-tight text-ft-ink tabular-nums">{noise}</span>
      </div>
      <div className="w-56">
        <div className="h-1.5 rounded-full bg-white/70 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-150 ${strength < 40 ? 'bg-rose-500' : strength < 75 ? 'bg-amber-400' : 'bg-emerald-500'}`}
            style={{ width: `${strength}%` }}
          />
        </div>
        <div className="mt-1.5 flex justify-between text-[10px] uppercase tracking-[0.08em] text-ft-ink/70">
          <span>Strength</span>
          <span>{strength < 40 ? 'Weak' : strength < 75 ? 'Good' : 'Very strong'}</span>
        </div>
      </div>
      <Status busy={!done} busyText="Generating" doneText="Copied to clipboard" />
    </div>
  );
};

/* ─── Any other tool: its illustration bobs, status cycles ──────────────── */

const GenericScene = ({ tool, dark }: { tool: RegistryTool; dark: boolean }) => {
  const step = useStep(6, 600);
  return (
    <div className="flex flex-col items-center gap-5">
      <div className="animate-[float_4s_ease-in-out_infinite]">
        <div className="scale-110 md:scale-125">
          <ToolArt tool={tool} />
        </div>
      </div>
      <Status dark={dark} busy={step < 4} busyText="Converting" doneText="Done" />
    </div>
  );
};

const SCENES: Record<string, (dark: boolean) => React.ReactNode> = {
  'color-palette': () => <PaletteScene />,
  'pipeline-builder': (dark) => <PipelineScene dark={dark} />,
  'json-formatter': () => <JsonScene />,
  'password-generator': () => <PasswordScene />,
};

export const LiveArt = ({ tool, dark = false }: { tool: RegistryTool; dark?: boolean }) =>
  SCENES[tool.id] ? <>{SCENES[tool.id](dark)}</> : <GenericScene tool={tool} dark={dark} />;
