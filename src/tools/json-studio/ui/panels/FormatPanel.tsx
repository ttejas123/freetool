'use client';

import React from 'react';
import { AlertTriangle, CheckCircle2, Loader2, Wand2 } from 'lucide-react';
import { PanelSection } from '@/components/tools/Editor';
import { Choice, Note, Toggle } from '@/components/tools/PanelControls';
import { cn } from '@/lib/utils';
import type { Value } from '@/lib/devdata/value';
import { formatBytes } from '@/lib/devdata/json/stats';
import { stringifyOptions, type DocMode, type FormatSettings, type Studio } from '../../useJsonStudio';
import { run } from '../../worker/client';
import { Row, smallButton, errMsg } from '../bits';
import { toast } from '@/store/toastStore';

export const FormatPanel = ({ s }: { s: Studio }) => {
  const p = s.parsed;
  const setF = (patch: Partial<FormatSettings>) => s.setFmt({ ...s.fmt, ...patch });

  const format = (minify = false) =>
    s.job(minify ? 'Minifying' : 'Formatting', async () => {
      if (!p?.ok || p.value === undefined) throw new Error('Fix the error first (or press Repair).');
      if (p.mode === 'jsonl') {
        if (minify) s.setText(await run('toJsonl', [p.value as Value[]]));
        else s.setText(await run('stringify', [p.value, stringifyOptions(s.fmt)]));
        if (!minify) s.setMode('auto');
        return;
      }
      const out = await run('stringify', [p.value, stringifyOptions(minify ? { ...s.fmt, indent: 0, inlineArrays: 0 } : s.fmt)]);
      s.setText(out);
    });

  const repair = () =>
    s.job('Repairing', async () => {
      const r = await run('repair', [s.text]);
      const check = await run('parse', [r.text, { mode: 'json' }]);
      if (!r.fixes.length && check.ok) return toast.info('Nothing to repair: this is valid JSON.');
      if (!check.ok) {
        s.showResult({ title: 'Repair could not finish', text: r.text, language: 'json', notes: [...r.fixes.map((f) => `Fixed: ${f}`), `Still wrong at line ${check.error?.line}, column ${check.error?.column}: ${check.error?.message}`] });
        return;
      }
      const pretty = await run('stringify', [check.value!, stringifyOptions(s.fmt.indent === 0 ? { ...s.fmt, indent: 2 } : s.fmt)]);
      s.showResult({ title: `Repaired: ${r.fixes.length} ${r.fixes.length === 1 ? 'fix' : 'fixes'}`, text: pretty, language: 'json', notes: r.fixes, applyLabel: 'Use repaired JSON', onApply: () => s.setText(pretty) });
    });

  const toStrict = () =>
    s.job('Converting', async () => {
      if (!p?.ok || p.value === undefined) throw new Error('Fix the error first.');
      s.setText(await run('stringify', [p.value, stringifyOptions({ ...s.fmt, json5Out: false, indent: s.fmt.indent || 2 })]));
      s.setMode('auto');
    });

  const toJsonl = () =>
    s.job('Converting', async () => {
      if (!p?.ok || !Array.isArray(p.value)) throw new Error('JSON Lines needs a list at the top of the document.');
      s.setText(await run('toJsonl', [p.value]));
      s.setMode('jsonl');
    });

  const asStringLiteral = () => s.showResult({ title: 'As a string literal', text: JSON.stringify(s.text), language: 'json', notes: ['The whole text as one JSON string (escaped quotes, backslashes and line breaks), ready to embed in code or another JSON document.'], applyLabel: 'Replace the text with it', onApply: () => s.setText(JSON.stringify(s.text)) });

  const unwrapString = () => {
    try {
      if (typeof p?.value !== 'string') throw new Error('The document is not a string. Paste a JSON string such as "{\\"a\\":1}".');
      const inner = p.value;
      s.setText(inner);
      toast.success('Unescaped the string');
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const mode = s.mode;
  return (
    <>
      <PanelSection title="Status">
        {!p && !s.text.trim() && <Note>Paste, type or drop JSON into the editor.</Note>}
        {s.parsing && (
          <p className="flex items-center gap-2 text-sm text-gray-500">
            <Loader2 className="w-4 h-4 animate-spin" /> Checking…
          </p>
        )}
        {p && !s.parsing && (
          <div className="space-y-2">
            {p.ok ? (
              <p className="flex items-center gap-2 text-[15px] font-semibold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="w-5 h-5" /> Valid {p.mode === 'jsonl' ? 'JSON Lines' : p.mode.toUpperCase()}
              </p>
            ) : (
              <div className="rounded-xl bg-red-50 dark:bg-red-500/10 p-3 text-[13px] text-red-700 dark:text-red-300" role="alert">
                <p className="flex items-center gap-2 font-semibold">
                  <AlertTriangle className="w-4 h-4" /> {p.mode === 'jsonl' ? `${p.lineErrors.length} bad ${p.lineErrors.length === 1 ? 'line' : 'lines'}` : `Line ${p.error?.line}, column ${p.error?.column}`}
                </p>
                <p className="mt-1">{p.error?.message}</p>
                <Row className="mt-2">
                  <button type="button" className={cn(smallButton, 'bg-white dark:bg-transparent')} onClick={() => p.error && s.editor.current?.revealLine(p.error.line, p.error.column)}>
                    Go to error
                  </button>
                  <button type="button" className={cn(smallButton, 'bg-white dark:bg-transparent')} onClick={() => void repair()}>
                    <Wand2 className="w-4 h-4" /> Repair
                  </button>
                </Row>
              </div>
            )}
            <p className="text-[12.5px] text-gray-500 dark:text-gray-400">
              {formatBytes(p.stats?.bytes ?? p.bytes)} · checked in {Math.max(1, Math.round(p.ms))} ms
              {p.stats ? ` · ${p.stats.nodes.toLocaleString()} values, depth ${p.stats.maxDepth}` : ''}
            </p>
            {p.exactNumbers > 0 && <Note>{p.exactNumbers.toLocaleString()} {p.exactNumbers === 1 ? 'number is' : 'numbers are'} larger or longer than JavaScript can hold. Every digit is kept here; turn on “Big numbers as text” for tools that would round them.</Note>}
            {p.duplicates.length > 0 && (
              <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 p-3 text-[13px] text-amber-800 dark:text-amber-200">
                <p className="font-semibold">
                  {p.duplicates.length} duplicate {p.duplicates.length === 1 ? 'key' : 'keys'}: the last value wins in most parsers
                </p>
                <ul className="mt-1 space-y-0.5 max-h-32 overflow-y-auto">
                  {p.duplicates.slice(0, 50).map((d, i) => (
                    <li key={i}>
                      <button type="button" className="underline-offset-2 hover:underline font-mono text-[12px]" onClick={() => s.editor.current?.revealLine(d.line, d.column)}>
                        “{d.key}” at line {d.line}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {p.warnings.length > 0 && <Note tone="warn">{p.warnings.slice(0, 3).map((w) => `Line ${w.line}: ${w.message}`).join(' · ')}</Note>}
            {p.lineErrors.length > 1 && (
              <ul className="text-[12.5px] text-red-700 dark:text-red-300 max-h-32 overflow-y-auto">
                {p.lineErrors.slice(0, 100).map((e) => (
                  <li key={e.line}>
                    <button type="button" className="hover:underline" onClick={() => s.editor.current?.revealLine(e.line)}>
                      Line {e.line}: {e.message}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {s.stale && <Note tone="warn">The views show the last valid version until the error is fixed.</Note>}
          </div>
        )}
      </PanelSection>

      <PanelSection title="Format">
        <Row>
          <button type="button" className={smallButton} disabled={!p?.ok} onClick={() => void format(false)}>
            Format
          </button>
          <button type="button" className={smallButton} disabled={!p?.ok} onClick={() => void format(true)}>
            Minify
          </button>
          <button type="button" className={smallButton} disabled={!s.text.trim()} onClick={() => void repair()}>
            <Wand2 className="w-4 h-4" /> Repair
          </button>
        </Row>
        <Choice
          label="Indent"
          value={String(s.fmt.indent)}
          onChange={(v) => setF({ indent: (v === 'tab' ? 'tab' : Number(v)) as FormatSettings['indent'] })}
          options={[
            { value: '2', label: '2' },
            { value: '3', label: '3' },
            { value: '4', label: '4' },
            { value: 'tab', label: 'Tab' },
            { value: '0', label: 'None' },
          ]}
        />
        <Choice
          label="Sort keys"
          value={String(s.fmt.sortKeys)}
          onChange={(v) => setF({ sortKeys: v === 'false' ? false : v === 'true' ? true : 'natural' })}
          options={[
            { value: 'false', label: 'Keep order' },
            { value: 'true', label: 'A–Z' },
            { value: 'natural', label: 'Natural', title: 'item2 before item10' },
          ]}
        />
        <Toggle label="Short lists on one line" checked={s.fmt.inlineArrays > 0} onChange={(v) => setF({ inlineArrays: v ? 72 : 0 })} hint="Lists of plain values that fit in 72 characters stay on one line." />
        <Toggle label="Escape non-ASCII" checked={s.fmt.ascii} onChange={(v) => setF({ ascii: v })} hint="Writes é as \u00e9, for systems that only take ASCII." />
        <Toggle label="Big numbers as text" checked={s.fmt.bigAsText} onChange={(v) => setF({ bigAsText: v })} hint="Integers past 2^53 and long decimals become strings, so JavaScript cannot round them." />
        <Toggle label="Write JSON5" checked={s.fmt.json5Out} onChange={(v) => setF({ json5Out: v })} hint="Unquoted keys and single quotes where allowed." />
      </PanelSection>

      <PanelSection title="Dialect" hint="Auto tells JSON, JSON with comments, JSON5 and JSON Lines apart.">
        <Choice
          value={mode}
          onChange={(v) => s.setMode(v as DocMode)}
          cols={3}
          options={[
            { value: 'auto', label: 'Auto' },
            { value: 'json', label: 'JSON' },
            { value: 'jsonc', label: 'JSONC' },
            { value: 'json5', label: 'JSON5' },
            { value: 'jsonl', label: 'JSONL' },
          ]}
        />
        <Row className="mt-1">
          <button type="button" className={smallButton} disabled={!p?.ok || p.mode === 'json'} onClick={() => void toStrict()} title="Comments are dropped; JSON5 values become plain JSON">
            To strict JSON
          </button>
          <button type="button" className={smallButton} disabled={!p?.ok || !Array.isArray(p.value) || p.mode === 'jsonl'} onClick={() => void toJsonl()}>
            List → JSON Lines
          </button>
          <button type="button" className={smallButton} disabled={!p?.ok || p.mode !== 'jsonl'} onClick={() => void format(false)}>
            JSON Lines → list
          </button>
        </Row>
      </PanelSection>

      <PanelSection title="Stringify and parse" hint="For JSON stored inside a string (logs, databases, API payloads).">
        <Row>
          <button type="button" className={smallButton} disabled={!s.text} onClick={asStringLiteral}>
            Stringify
          </button>
          <button type="button" className={smallButton} disabled={typeof p?.value !== 'string'} onClick={unwrapString} title="The document is a JSON string: replace it with its contents">
            Parse string
          </button>
        </Row>
      </PanelSection>
    </>
  );
};
