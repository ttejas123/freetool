'use client';

/* Right panel: the selected colour in every format (with copy), its closest name, gamut and contrast. */
import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { InfoTip } from '@/components/tools/Editor';
import { cn } from '@/lib/utils';
import { BLACK, WHITE, wcag } from '../engine/contrast';
import { FORMATS, cssColor, formatColor, nearestName, type Format } from '../engine/format';
import { gamutOf } from '../engine/gamut';
import type { Color } from '../engine/spaces';

export const copyText = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
};

const Badge = ({ ok, children }: { ok: boolean; children: React.ReactNode }) => <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', ok ? 'bg-ft-lime text-[#2f5d12]' : 'bg-ft-pink text-[#9d174d]')}>{children}</span>;

export const ContrastRow = ({ fg, bg, label }: { fg: Color; bg: Color; label: string }) => {
  const w = wcag(fg, bg);
  return (
    <div className="flex items-center gap-3 py-1.5">
      <span className="w-10 h-10 shrink-0 rounded-lg grid place-items-center text-[15px] font-bold ring-1 ring-black/10" style={{ background: cssColor(bg), color: cssColor(fg) }}>
        Aa
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] text-gray-500 dark:text-gray-400">{label}</span>
        <span className="block text-[15px] font-semibold tabular-nums text-ft-ink dark:text-white">{w.ratio.toFixed(2)}:1</span>
      </span>
      <span className="flex flex-wrap justify-end gap-1 max-w-[7.5rem]">
        <Badge ok={w.aa}>AA</Badge>
        <Badge ok={w.aaa}>AAA</Badge>
        <Badge ok={w.aaLarge}>Large</Badge>
      </span>
    </div>
  );
};

export const ColorDetails = ({ color, title }: { color: Color; title?: string }) => {
  const [copied, setCopied] = useState<Format | null>(null);
  const name = nearestName(color);
  const gamut = gamutOf(color);
  const copy = async (f: Format) => {
    if (await copyText(formatColor(color, f))) {
      setCopied(f);
      setTimeout(() => setCopied(null), 1400);
    }
  };
  return (
    <div>
      <div className="relative h-24 rounded-2xl overflow-hidden ring-1 ring-black/10">
        <span aria-hidden="true" className="absolute inset-0 bg-[length:16px_16px] bg-[conic-gradient(#ddd_25%,#fff_0_50%,#ddd_0_75%,#fff_0)]" />
        <span className="absolute inset-0" style={{ background: cssColor(color) }} />
      </div>
      <div className="mt-3 flex items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold tracking-[-0.03em] text-ft-ink dark:text-white truncate">{title ?? formatColor(color, 'hex').toUpperCase()}</h2>
        <span className="text-[13px] text-gray-500 dark:text-gray-400 truncate" title={`Closest CSS colour name (ΔE ${name.distance.toFixed(1)})`}>
          {name.distance < 1 ? name.name : `near ${name.name}`}
        </span>
      </div>
      <p className="mt-1 text-[13px] text-gray-500 dark:text-gray-400 flex items-center gap-1">
        {gamut === 'srgb' ? 'Fits every screen (sRGB).' : gamut === 'display-p3' ? 'Wide colour: only P3 screens show it fully. Elsewhere it is mapped.' : 'Wider than P3 screens: shown mapped.'}
      </p>

      <section className="mt-4">
        <h3 className="text-[15px] font-semibold text-ft-ink dark:text-white mb-1">Formats</h3>
        <ul className="divide-y divide-gray-100 dark:divide-white/10">
          {FORMATS.map((f) => (
            <li key={f.id} className="flex items-center gap-2 py-1.5">
              <span className="w-[4.5rem] shrink-0 text-[12px] text-gray-500 dark:text-gray-400 flex items-center gap-0.5">
                {f.label}
                {f.note && <InfoTip text={f.note} label={`About ${f.label}`} />}
              </span>
              <code className="flex-1 min-w-0 truncate text-[12px] text-ft-ink dark:text-white" title={formatColor(color, f.id)}>
                {formatColor(color, f.id)}
              </code>
              <button type="button" onClick={() => void copy(f.id)} className="w-7 h-7 shrink-0 grid place-items-center rounded-lg text-gray-500 hover:bg-ft-mist hover:text-ft-ink dark:hover:bg-white/10 dark:hover:text-white" aria-label={`Copy ${f.label}`}>
                {copied === f.id ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-4">
        <h3 className="text-[15px] font-semibold text-ft-ink dark:text-white mb-1 flex items-center gap-1">
          Contrast
          <InfoTip text="WCAG 2 contrast ratios. Passing helps, but contrast alone does not make a design accessible." label="About contrast" />
        </h3>
        <ContrastRow fg={color} bg={WHITE} label="On white" />
        <ContrastRow fg={color} bg={BLACK} label="On black" />
        <ContrastRow fg={WHITE} bg={color} label="White text on it" />
      </section>
    </div>
  );
};
