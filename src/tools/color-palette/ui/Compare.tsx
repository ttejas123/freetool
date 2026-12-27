'use client';

/* Comparing colours: a colour map, a distance grid, near-duplicates, similarity groups, nearest match, and matching against a second palette. */
import React, { useMemo, useState } from 'react';
import { PanelSection, toolbarSecondary } from '@/components/tools/Editor';
import { Choice } from '@/components/tools/PanelControls';
import { RangeField } from '@/components/tools/RangeField';
import { fieldClass } from '@/components/tools/Studio';
import { cn } from '@/lib/utils';
import { clusters, distanceMatrix, duplicates, matchPalettes } from '../engine/compare';
import { describeDelta, deltaE, nearest, type DeltaE } from '../engine/difference';
import { cssColor, nearestName, toHex } from '../engine/format';
import { toGamut } from '../engine/gamut';
import { findColors, parseColor } from '../engine/parse';
import { color, convert, type Color } from '../engine/spaces';
import type { Swatch } from './PaletteStrip';

export interface CompareState {
  method: DeltaE;
  dup: number;
  group: number;
  match: number;
  query: string;
  bText: string;
  b: Color[];
  bName: string;
  view: 'map' | 'grid' | 'pairs';
}
export const useCompare = () => {
  const [s, setS] = useState<CompareState>({ method: '2000', dup: 2, group: 12, match: 5, query: '', bText: '', b: [], bName: '', view: 'map' });
  return { s, set: (p: Partial<CompareState>) => setS((x) => ({ ...x, ...p })) };
};
export type Compare = ReturnType<typeof useCompare>;

const unit = (m: DeltaE) => (m === 'ok' ? 'ΔEOK×100' : m === '76' ? 'ΔE76' : 'ΔE2000');
const cellTone = (d: number) => (d < 2 ? 'bg-ft-pink' : d < 5 ? 'bg-ft-yellow' : d < 10 ? 'bg-ft-mist' : 'bg-white dark:bg-transparent');

/* ---------- stage ---------- */

const HueRing = () => (
  <g aria-hidden="true">
    {Array.from({ length: 36 }, (_, i) => {
      const a0 = (i * 10 * Math.PI) / 180;
      const a1 = ((i + 1) * 10 * Math.PI) / 180;
      const R = 47;
      const r = 44;
      const p = (a: number, rr: number) => `${50 + rr * Math.cos(a)},${50 - rr * Math.sin(a)}`;
      return <polygon key={i} points={`${p(a0, r)} ${p(a0, R)} ${p(a1, R)} ${p(a1, r)}`} fill={cssColor(toGamut(color('oklch', [0.75, 0.13, i * 10 + 5]), 'srgb'))} />;
    })}
  </g>
);

export const CompareStage = ({ cs, swatches, names }: { cs: Compare; swatches: Swatch[]; names: string[] }) => {
  const A = swatches.map((s) => s.color);
  const B = cs.s.b;
  const D = useMemo(() => distanceMatrix(A, cs.s.method), [A, cs.s.method]);
  const match = useMemo(() => (B.length ? matchPalettes(A, B, cs.s.match, cs.s.method) : null), [A, B, cs.s.match, cs.s.method]);
  const ab = (c: Color) => {
    const [, a, b] = convert(c, 'oklab').coords;
    return { x: 50 + (a / 0.4) * 42, y: 50 - (b / 0.4) * 42 };
  };
  const lc = (c: Color) => {
    const [L, C] = convert(c, 'oklch').coords;
    return { x: 6 + (C / 0.37) * 88, y: 6 + (1 - L) * 88 };
  };
  const view = cs.s.view === 'pairs' && !match ? 'map' : cs.s.view;
  return (
    <div className="absolute inset-0 overflow-auto bg-ft-mist/70 dark:bg-white/[0.03] p-3 sm:p-6">
      <div className="mb-3 inline-flex rounded-lg bg-white dark:bg-[#1a1a1f] p-0.5 ring-1 ring-black/10">
        {(
          [
            ['map', 'Map'],
            ['grid', 'Distances'],
            ['pairs', 'Two palettes'],
          ] as const
        ).map(([v, l]) => (
          <button key={v} type="button" disabled={v === 'pairs' && !match} aria-pressed={view === v} onClick={() => cs.set({ view: v })} className={cn('h-8 rounded-md px-3 text-[13px] font-medium disabled:opacity-40', view === v ? 'bg-ft-lilac text-ft-purple dark:bg-ft-purple/25 dark:text-white' : 'text-gray-600 dark:text-gray-300')}>
            {l}
          </button>
        ))}
      </div>

      {view === 'map' && (
        <div className="grid sm:grid-cols-2 gap-3">
          {(
            [
              ['Hue and colourfulness (OKLab, seen from above)', ab, true],
              ['Lightness (up) and colourfulness (right)', lc, false],
            ] as const
          ).map(([title, pos, ring]) => (
            <figure key={title} className="rounded-xl bg-white dark:bg-[#141418] p-3 ring-1 ring-black/5">
              <figcaption className="mb-2 text-[13px] font-medium text-ft-ink dark:text-white">{title}</figcaption>
              <svg viewBox="0 0 100 100" className="w-full aspect-square" role="img" aria-label={title}>
                {ring ? <HueRing /> : <rect x="6" y="6" width="88" height="88" fill="none" stroke="#e5e7eb" strokeWidth="0.4" />}
                {ring && <circle cx="50" cy="50" r="1" fill="#9ca3af" />}
                {match?.pairs.map((p) => {
                  const a = pos(A[p.a]);
                  const b = pos(B[p.b]);
                  return <line key={`${p.a}-${p.b}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#9ca3af" strokeWidth="0.4" strokeDasharray="1 1" />;
                })}
                {B.map((c, i) => {
                  const p = pos(c);
                  return <rect key={`b${i}`} x={p.x - 2.4} y={p.y - 2.4} width="4.8" height="4.8" rx="1" fill={cssColor(c)} stroke="#16151f" strokeWidth="0.5"><title>{`B: ${toHex(c)}`}</title></rect>;
                })}
                {A.map((c, i) => {
                  const p = pos(c);
                  return <circle key={i} cx={p.x} cy={p.y} r="2.8" fill={cssColor(c)} stroke="#fff" strokeWidth="0.8"><title>{`${names[i]}: ${toHex(c)}`}</title></circle>;
                })}
              </svg>
            </figure>
          ))}
          <p className="sm:col-span-2 text-[12px] text-gray-500 dark:text-gray-400">Circles are your palette{B.length ? '; squares are the other palette, joined to their closest match' : ''}. Close dots look alike.</p>
        </div>
      )}

      {view === 'grid' && (
        <div className="rounded-xl bg-white dark:bg-[#141418] p-3 ring-1 ring-black/5 overflow-auto">
          <table className="border-separate border-spacing-1 text-[11px] tabular-nums">
            <thead>
              <tr>
                <th className="w-16 text-left font-medium text-gray-500">{unit(cs.s.method)}</th>
                {swatches.map((s) => (
                  <th key={s.id} className="p-0">
                    <span className="block w-11 h-5 rounded ring-1 ring-black/10" style={{ background: cssColor(s.color) }} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {swatches.map((s, i) => (
                <tr key={s.id}>
                  <th className="p-0">
                    <span className="flex items-center gap-1 font-medium text-ft-ink dark:text-white">
                      <span className="w-4 h-4 rounded ring-1 ring-black/10" style={{ background: cssColor(s.color) }} />
                      <span className="truncate max-w-[3rem]">{names[i]}</span>
                    </span>
                  </th>
                  {swatches.map((t, j) => (
                    <td key={t.id} className={cn('w-11 h-9 rounded text-center text-ft-ink dark:text-white', i === j ? 'bg-gray-50 dark:bg-white/5' : cellTone(D[i][j]))} title={i === j ? '' : describeDelta(D[i][j])}>
                      {i === j ? '' : D[i][j].toFixed(1)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-[12px] text-gray-500 dark:text-gray-400">Pink: looks the same (under 2). Yellow: slightly different (under 5). Grey: clearly different (under 10).</p>
        </div>
      )}

      {view === 'pairs' && match && (
        <div className="rounded-xl bg-white dark:bg-[#141418] p-3 sm:p-4 ring-1 ring-black/5">
          <p className="mb-3 text-[14px] text-ft-ink dark:text-white">
            Average difference of matched pairs: <strong className="tabular-nums">{match.mean.toFixed(1)}</strong> ({describeDelta(match.mean).toLowerCase()})
          </p>
          <ul className="space-y-1.5">
            {match.pairs.map((p) => (
              <li key={`${p.a}-${p.b}`} className="flex items-center gap-3">
                <span className="flex-1 h-10 rounded-lg flex items-center px-3 font-mono text-[12px]" style={{ background: cssColor(A[p.a]), color: convert(A[p.a], 'oklch').coords[0] > 0.6 ? '#16151f' : '#fff' }}>
                  {toHex(A[p.a]).toUpperCase()}
                </span>
                <span className={cn('w-24 shrink-0 text-center text-[12px] rounded-full py-0.5', p.d < cs.s.match ? 'bg-ft-lime text-[#2f5d12]' : 'bg-ft-mist text-gray-600')}>{p.d.toFixed(1)}</span>
                <span className="flex-1 h-10 rounded-lg flex items-center justify-end px-3 font-mono text-[12px]" style={{ background: cssColor(B[p.b]), color: convert(B[p.b], 'oklch').coords[0] > 0.6 ? '#16151f' : '#fff' }}>
                  {toHex(B[p.b]).toUpperCase()}
                </span>
              </li>
            ))}
          </ul>
          {(match.unmatchedA.length > 0 || match.unmatchedB.length > 0) && (
            <p className="mt-3 text-[12px] text-gray-500 dark:text-gray-400">
              Without a partner: {[...match.unmatchedA.map((i) => toHex(A[i])), ...match.unmatchedB.map((j) => toHex(B[j]))].join(', ')}.
            </p>
          )}
        </div>
      )}
    </div>
  );
};

/* ---------- panel ---------- */

export const ComparePanel = ({ cs, swatches, names, moods, imageColors, onRemove }: { cs: Compare; swatches: Swatch[]; names: string[]; moods: { label: string; colors: string[] }[]; imageColors: Color[]; onRemove: (id: string) => void }) => {
  const { s, set } = cs;
  const A = swatches.map((x) => x.color);
  const dups = useMemo(() => duplicates(A, s.dup, s.method), [A, s.dup, s.method]);
  const groups = useMemo(() => clusters(A, s.group, s.method), [A, s.group, s.method]);
  const q = s.query.trim() ? parseColor(s.query) : null;
  const hit = q ? nearest(q, swatches, (x) => x.color, s.method) : null;
  const near = hit && hit.index >= 0 ? swatches[hit.index] : null;
  const match = useMemo(() => (s.b.length ? matchPalettes(A, s.b, s.match, s.method) : null), [A, s.b, s.match, s.method]);
  const applyB = (list: Color[], name: string) => set({ b: list.slice(0, 32).map((c) => convert(c, 'oklch')), bName: name, view: 'pairs' });

  return (
    <>
      <PanelSection title="Difference" hint="ΔE2000 is the standard measure of how different two colours look: under 2 looks the same, over 10 clearly different.">
        <Choice
          value={s.method}
          options={[
            { value: '2000', label: 'ΔE2000' },
            { value: '76', label: 'ΔE76', title: 'Simple distance in Lab' },
            { value: 'ok', label: 'OKLab', title: 'Distance in OKLab, ×100' },
          ]}
          onChange={(method) => set({ method })}
        />
      </PanelSection>

      <PanelSection title="Near-duplicates">
        <RangeField id="cmp-dup" label="Closer than" value={s.dup} min={0.5} max={10} step={0.5} onChange={(dup) => set({ dup })} />
        {dups.length ? (
          <ul className="space-y-1.5">
            {dups.map((d) => (
              <li key={`${d.a}-${d.b}`} className="flex items-center gap-2 text-[13px]">
                <span className="w-6 h-6 rounded-md ring-1 ring-black/10" style={{ background: cssColor(A[d.a]) }} />
                <span className="w-6 h-6 rounded-md ring-1 ring-black/10" style={{ background: cssColor(A[d.b]) }} />
                <span className="text-gray-600 dark:text-gray-300 truncate">
                  {names[d.a]} / {names[d.b]} · {d.d.toFixed(1)}
                </span>
                <button type="button" onClick={() => onRemove(swatches[d.b].id)} className="ml-auto text-[13px] font-medium text-ft-purple hover:underline">
                  Remove
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-gray-500 dark:text-gray-400">No colours this close.</p>
        )}
      </PanelSection>

      <PanelSection title="Similar groups" hint="Colours in a group are all closer than this to each other.">
        <RangeField id="cmp-grp" label="Group within" value={s.group} min={2} max={40} onChange={(group) => set({ group })} />
        <div className="flex flex-wrap gap-2">
          {groups.map((g) => (
            <span key={g.join()} className="inline-flex rounded-lg overflow-hidden ring-1 ring-black/10">
              {g.map((i) => (
                <span key={i} className="w-6 h-6" style={{ background: cssColor(A[i]) }} title={names[i]} />
              ))}
            </span>
          ))}
        </div>
        <p className="mt-1.5 text-[12px] text-gray-500 dark:text-gray-400">
          {groups.length} group{groups.length === 1 ? '' : 's'} from {A.length} colours.
        </p>
      </PanelSection>

      <PanelSection title="Nearest match" hint="Type any colour to find the closest one in your palette.">
        <input value={s.query} onChange={(e) => set({ query: e.target.value })} placeholder="#3b82f6 or rgb(59 130 246)" aria-label="Colour to match" spellCheck={false} className={cn(fieldClass, 'font-mono text-[14px]')} />
        {s.query.trim() && !q && <p className="mt-1.5 text-[13px] text-red-600">That is not a colour this tool can read.</p>}
        {q && near && (
          <div className="mt-2 flex items-center gap-3">
            <span className="flex">
              <span className="w-9 h-9 rounded-l-lg" style={{ background: cssColor(q) }} />
              <span className="w-9 h-9 rounded-r-lg" style={{ background: cssColor(near.color) }} />
            </span>
            <span className="text-[13px] text-gray-600 dark:text-gray-300">
              <span className="block font-mono font-semibold text-ft-ink dark:text-white">{toHex(near.color).toUpperCase()}</span>
              {deltaE(q, near.color, s.method).toFixed(1)} · {describeDelta(deltaE(q, near.color, s.method)).toLowerCase()} · closest name {nearestName(q).name}
            </span>
          </div>
        )}
      </PanelSection>

      <PanelSection title="Compare with another palette" hint="Paste HEX codes, CSS variables, a Tailwind or JSON theme. The text is only read, never run.">
        <textarea
          value={s.bText}
          onChange={(e) => set({ bText: e.target.value })}
          rows={4}
          placeholder={'#0ea5e9, #22c55e\n--brand: #7c3aed;'}
          aria-label="Other palette"
          spellCheck={false}
          className={cn(fieldClass, 'h-auto py-2 font-mono text-[13px]')}
        />
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button type="button" onClick={() => {
            const found = findColors(s.bText).map((x) => x.color);
            if (found.length) applyB(found, 'pasted');
          }} className={toolbarSecondary} disabled={!s.bText.trim()}>
            Compare
          </button>
          <button type="button" disabled={!imageColors.length} onClick={() => applyB(imageColors, 'picture')} className={toolbarSecondary} title={imageColors.length ? 'Colours from the picture in the Image panel' : 'Add a picture in the Image panel first'}>
            Picture colours
          </button>
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {moods.map((m) => (
            <button key={m.label} type="button" onClick={() => applyB(m.colors.map((h) => parseColor(h)!), m.label)} className="inline-flex rounded-md overflow-hidden ring-1 ring-black/10" title={`Compare with ${m.label}`} aria-label={`Compare with ${m.label}`}>
              {m.colors.map((h) => (
                <span key={h} className="w-3 h-5" style={{ background: h }} />
              ))}
            </button>
          ))}
        </div>
        {s.bText.trim() && !findColors(s.bText).length && <p className="mt-1.5 text-[13px] text-red-600">No colours found in that text.</p>}
        {match && (
          <div className="mt-3 rounded-xl border border-gray-200 dark:border-white/10 p-3">
            <p className="text-[13px] text-gray-600 dark:text-gray-300">
              Comparing with {s.bName} ({s.b.length} colours). Average matched difference <strong className="text-ft-ink dark:text-white">{match.mean.toFixed(1)}</strong>.
            </p>
            <RangeField id="cmp-match" label="Similar when under" value={s.match} min={1} max={20} onChange={(m) => set({ match: m })} />
            <p className="text-[13px] text-gray-600 dark:text-gray-300">{match.similar.length ? `${match.similar.length} similar pair${match.similar.length === 1 ? '' : 's'}: ${match.similar.slice(0, 6).map((p) => `${toHex(A[p.a])} ≈ ${toHex(s.b[p.b])}`).join(', ')}${match.similar.length > 6 ? '…' : ''}` : 'No visually similar colours at this limit.'}</p>
            <button type="button" onClick={() => set({ b: [], bName: '', view: 'map' })} className="mt-2 text-[13px] font-medium text-ft-purple hover:underline">
              Clear
            </button>
          </div>
        )}
      </PanelSection>
    </>
  );
};
