'use client';

/* Design system builder: editable semantic tokens (names, groups, values, references, overrides) for light and dark, with WCAG checks and token exports. */
import React, { useMemo, useState } from 'react';
import { Check, Code2, Download, Plus, RotateCcw, Trash2, Wand2 } from 'lucide-react';
import { PanelSection, toolbarSecondary } from '@/components/tools/Editor';
import { Choice, Note } from '@/components/tools/PanelControls';
import { RangeField } from '@/components/tools/RangeField';
import { fieldClass } from '@/components/tools/Studio';
import { cn } from '@/lib/utils';
import { cssColor, toHex } from '../engine/format';
import { parseColor } from '../engine/parse';
import { convert, type Color } from '../engine/spaces';
import { SCALE_KEYS, buildScales, cleanName, defaultTokens, fixToken, resolveTokens, runChecks, tokensCss, tokensDtcg, tokensTailwind4, type ScaleKey, type Scales, type Theme, type Token, type TokenValue } from '../engine/tokens';
import { copyText } from './ColorDetails';

const STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];

export interface PreviewText {
  brand: string;
  headline: string;
  person: string;
}
export const useSystem = () => {
  const [edited, setEdited] = useState<Token[] | null>(null);
  const [theme, setTheme] = useState<Theme>('light');
  const [harmony, setHarmony] = useState(20);
  const [text, setText] = useState<PreviewText>({ brand: 'Brightside', headline: 'Make every day a little brighter.', person: 'Alex Morgan' });
  return { edited, setEdited, theme, setTheme, harmony, setHarmony, text, setText };
};
export type System = ReturnType<typeof useSystem>;

/** Scales and tokens for the current palette (suggested tokens follow the palette until edited). */
export const useSystemData = (sys: System, primary: Color, secondary: Color, accent: Color) => {
  const scales = useMemo(() => buildScales(primary, secondary, accent, sys.harmony / 100), [primary, secondary, accent, sys.harmony]);
  const tokens = useMemo(() => sys.edited ?? defaultTokens(scales), [sys.edited, scales]);
  const light = useMemo(() => resolveTokens(tokens, scales, 'light'), [tokens, scales]);
  const dark = useMemo(() => resolveTokens(tokens, scales, 'dark'), [tokens, scales]);
  return { scales, tokens, light, dark };
};
export type SystemData = ReturnType<typeof useSystemData>;

const encode = (v: TokenValue) => (v.kind === 'step' ? `step:${v.scale}:${v.step}` : v.kind === 'ref' ? `ref:${v.token}` : v.kind === 'text-on' ? `on:${v.token}` : 'color');

/* ---------- stage: token table ---------- */

const ValueCell = ({ v, color, tokens, self, onChange }: { v: TokenValue; color: Color; tokens: Token[]; self: string; onChange: (v: TokenValue) => void }) => {
  const [hex, setHex] = useState(toHex(color, false));
  return (
    <div className="flex items-center gap-1.5 min-w-0">
      <span className="w-7 h-7 shrink-0 rounded-md ring-1 ring-black/10" style={{ background: cssColor(color) }} title={toHex(color)} />
      <select
        value={encode(v)}
        onChange={(e) => {
          const [k, a, b] = e.target.value.split(':');
          if (k === 'step') onChange({ kind: 'step', scale: a as ScaleKey, step: Number(b) });
          else if (k === 'ref') onChange({ kind: 'ref', token: a });
          else if (k === 'on') onChange({ kind: 'text-on', token: a });
          else onChange({ kind: 'color', color });
        }}
        aria-label="Value"
        className="min-w-0 flex-1 h-8 rounded-lg border border-gray-200 dark:border-white/15 bg-white dark:bg-white/5 px-1.5 text-[12px] text-ft-ink dark:text-white"
      >
        {SCALE_KEYS.map((k) => (
          <optgroup key={k} label={k}>
            {STEPS.map((n) => (
              <option key={n} value={`step:${k}:${n}`}>
                {k} {n}
              </option>
            ))}
          </optgroup>
        ))}
        <optgroup label="Same as">
          {tokens
            .filter((t) => t.key !== self)
            .map((t) => (
              <option key={t.key} value={`ref:${t.key}`}>
                = {t.name}
              </option>
            ))}
        </optgroup>
        <optgroup label="Readable text on">
          {tokens
            .filter((t) => t.key !== self)
            .map((t) => (
              <option key={t.key} value={`on:${t.key}`}>
                text on {t.name}
              </option>
            ))}
        </optgroup>
        <option value="color">Custom colour</option>
      </select>
      {v.kind === 'color' && (
        <input
          value={hex}
          onChange={(e) => setHex(e.target.value)}
          onBlur={() => {
            const c = parseColor(hex);
            if (c) onChange({ kind: 'color', color: convert(c, 'oklch') });
            else setHex(toHex(color, false));
          }}
          aria-label="Custom colour"
          spellCheck={false}
          className="w-[5.5rem] h-8 rounded-lg border border-gray-200 dark:border-white/15 bg-white dark:bg-white/5 px-1.5 font-mono text-[12px] text-ft-ink dark:text-white"
        />
      )}
    </div>
  );
};

export const SystemStage = ({ sys, data }: { sys: System; data: SystemData }) => {
  const { tokens, light, dark } = data;
  const set = (next: Token[]) => sys.setEdited(next);
  const update = (key: string, p: Partial<Token>) => set(tokens.map((t) => (t.key === key ? { ...t, ...p } : t)));
  const group = (i: number) => tokens[i].name.split('.')[0];
  return (
    <div className="absolute inset-0 overflow-auto bg-ft-mist/70 dark:bg-white/[0.03] p-3 sm:p-6">
      <div className="min-w-[640px] rounded-xl bg-white dark:bg-[#141418] p-3 sm:p-4 ring-1 ring-black/5">
        <div className="grid grid-cols-[minmax(0,1.1fr)_minmax(0,1.4fr)_minmax(0,1.4fr)_2rem] gap-2 px-1 pb-2 text-[12px] font-medium text-gray-500 dark:text-gray-400">
          <span>Token</span>
          <span>Light</span>
          <span>Dark</span>
          <span />
        </div>
        {tokens.map((t, i) => {
          const head = i === 0 || group(i) !== group(i - 1);
          return (
            <React.Fragment key={t.key}>
              {head && <p className="mt-3 first:mt-0 mb-1 px-1 text-[12px] font-semibold uppercase tracking-wide text-gray-400">{group(i)}</p>}
              <div className="grid grid-cols-[minmax(0,1.1fr)_minmax(0,1.4fr)_minmax(0,1.4fr)_2rem] items-center gap-2 py-1">
                <input
                  defaultValue={t.name}
                  key={`${t.key}-${t.name}`}
                  onBlur={(e) => {
                    const name = cleanName(e.target.value);
                    if (name !== t.name) update(t.key, { name });
                    e.target.value = name;
                  }}
                  aria-label={`Name of ${t.name}`}
                  spellCheck={false}
                  className="h-8 min-w-0 rounded-lg border border-transparent hover:border-gray-200 focus:border-ft-purple bg-transparent px-1.5 font-mono text-[12px] text-ft-ink dark:text-white outline-none"
                />
                <ValueCell v={t.light} color={light.get(t.key)!} tokens={tokens} self={t.key} onChange={(v) => update(t.key, { light: v })} />
                <ValueCell v={t.dark} color={dark.get(t.key)!} tokens={tokens} self={t.key} onChange={(v) => update(t.key, { dark: v })} />
                <button type="button" onClick={() => set(tokens.filter((x) => x.key !== t.key))} className="w-8 h-8 grid place-items-center rounded-lg text-gray-400 hover:text-ft-ink hover:bg-ft-mist" aria-label={`Delete ${t.name}`}>
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </React.Fragment>
          );
        })}
        <p className="mt-3 text-[12px] text-gray-500 dark:text-gray-400">Dots in a name make groups (text.muted is in “text”). Values can be a scale step, the same as another token, readable text on another token, or your own colour.</p>
      </div>
    </div>
  );
};

/* ---------- panel ---------- */

type TokenFormat = 'css' | 'dtcg' | 'studio' | 'tw4';
const download = (text: string, name: string, type: string) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
let nid = 0;

export const SystemPanel = ({ sys, data, pick }: { sys: System; data: SystemData; pick: Color }) => {
  const { tokens, scales } = data;
  const [fmt, setFmt] = useState<TokenFormat>('css');
  const [copied, setCopied] = useState(false);
  const [newName, setNewName] = useState('');
  const checks = runChecks(tokens, scales, sys.theme);
  const other = runChecks(tokens, scales, sys.theme === 'light' ? 'dark' : 'light').filter((c) => !c.pass).length;
  const text = fmt === 'css' ? tokensCss(tokens, scales) : fmt === 'tw4' ? tokensTailwind4(tokens, scales) : tokensDtcg(tokens, scales, fmt === 'studio');
  const file = { css: ['tokens.css', 'text/css'], tw4: ['tokens.theme.css', 'text/css'], dtcg: ['tokens.json', 'application/json'], studio: ['tokens-studio.json', 'application/json'] }[fmt];

  return (
    <>
      <PanelSection title="Theme">
        <Choice
          value={sys.theme}
          options={[
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
          ]}
          onChange={sys.setTheme}
        />
        <p className="text-[12px] text-gray-500 dark:text-gray-400">Also used by the previews (top bar → Preview).</p>
      </PanelSection>

      <PanelSection title="Checks" hint="WCAG 2 contrast for the pairs a real interface uses. Disabled colours are exempt in WCAG, so they are not checked.">
        <ul className="space-y-1">
          {checks.map((c) => (
            <li key={c.label} className="flex items-center gap-2 text-[13px]">
              <span className={cn('w-2 h-2 shrink-0 rounded-full', c.pass ? 'bg-[#2f9e44]' : 'bg-[#e03131]')} />
              <span className="flex-1 min-w-0 truncate text-gray-700 dark:text-gray-300">{c.label}</span>
              <span className="tabular-nums text-gray-500">
                {c.value.toFixed(1)} / {c.ratio}
              </span>
              {!c.pass && (
                <button type="button" onClick={() => sys.setEdited(fixToken(tokens, scales, sys.theme, c))} className="w-7 h-7 grid place-items-center rounded-lg text-ft-purple hover:bg-ft-lilac" aria-label={`Fix ${c.label}`} title="Move to the nearest step that passes">
                  <Wand2 className="w-3.5 h-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
        {other > 0 && <p className="mt-2 text-[12px] text-amber-700">The {sys.theme === 'light' ? 'dark' : 'light'} theme has {other} failing check{other === 1 ? '' : 's'}.</p>}
        <div className="mt-3">
          <Note>Passing these checks does not by itself make a product accessible: also test focus order, text size, motion and screen readers.</Note>
        </div>
      </PanelSection>

      <PanelSection title="Tokens">
        <div className="flex gap-2">
          <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="brand.highlight" aria-label="New token name" spellCheck={false} className={cn(fieldClass, 'h-10 flex-1 min-w-0 font-mono text-[13px]')} />
          <button type="button" onClick={() => {
            const name = cleanName(newName || `custom.color-${tokens.length + 1}`);
            sys.setEdited([...tokens, { key: `custom-${++nid}-${name}`, name, light: { kind: 'color', color: pick }, dark: { kind: 'color', color: pick } }]);
            setNewName('');
          }} className={cn(toolbarSecondary, 'h-10')} aria-label="Add token">
            <Plus className="w-4 h-4" /> Add
          </button>
        </div>
        <p className="mt-1.5 text-[12px] text-gray-500 dark:text-gray-400">New tokens start with the selected palette colour.</p>
        <RangeField id="sys-harm" label="Status colours match brand" value={sys.harmony} min={0} max={100} unit="%" hint="Turns success, warning, error and info up to 15° towards your main colour." onChange={sys.setHarmony} />
        <button type="button" disabled={!sys.edited} onClick={() => sys.setEdited(null)} className={cn(toolbarSecondary, 'w-full')}>
          <RotateCcw className="w-4 h-4" /> Back to suggested tokens
        </button>
        {sys.edited && <p className="mt-1.5 text-[12px] text-gray-500 dark:text-gray-400">Edited tokens keep pointing at your scales, so palette changes still flow through.</p>}
      </PanelSection>

      <PanelSection title="Preview text">
        <label className="block text-[13px] text-gray-500 dark:text-gray-400">
          Brand
          <input value={sys.text.brand} maxLength={28} onChange={(e) => sys.setText({ ...sys.text, brand: e.target.value })} className={cn(fieldClass, 'mt-1 h-10')} />
        </label>
        <label className="mt-2 block text-[13px] text-gray-500 dark:text-gray-400">
          Headline
          <input value={sys.text.headline} maxLength={70} onChange={(e) => sys.setText({ ...sys.text, headline: e.target.value })} className={cn(fieldClass, 'mt-1 h-10')} />
        </label>
        <label className="mt-2 block text-[13px] text-gray-500 dark:text-gray-400">
          Name on the business card
          <input value={sys.text.person} maxLength={32} onChange={(e) => sys.setText({ ...sys.text, person: e.target.value })} className={cn(fieldClass, 'mt-1 h-10')} />
        </label>
      </PanelSection>

      <PanelSection title="Export tokens">
        <Choice
          value={fmt}
          options={[
            { value: 'css', label: 'CSS', title: 'Custom properties with light, dark and system themes' },
            { value: 'dtcg', label: 'DTCG', title: 'W3C Design Tokens JSON with references' },
            { value: 'studio', label: 'Figma', title: 'Tokens Studio for Figma JSON (sets: primitives, light, dark)' },
            { value: 'tw4', label: 'Tailwind 4', title: '@theme with switchable semantic colours' },
          ]}
          onChange={setFmt}
        />
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={async () => {
            if (await copyText(text)) {
              setCopied(true);
              setTimeout(() => setCopied(false), 1400);
            }
          }} className={toolbarSecondary}>
            {copied ? <Check className="w-4 h-4" /> : <Code2 className="w-4 h-4" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
          <button type="button" onClick={() => download(text, file[0], file[1])} className={toolbarSecondary}>
            <Download className="w-4 h-4" /> {file[0]}
          </button>
        </div>
        <pre className="mt-3 max-h-48 overflow-auto rounded-xl bg-[#23222a] p-3 text-[11px] leading-relaxed text-white/90">{text}</pre>
      </PanelSection>
    </>
  );
};

export type { Scales };
