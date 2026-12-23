'use client';

/* Escape and unescape text for JSON, HTML, XML, JavaScript, Java, C#, CSV, SQL, regex, URL and shell. */
import React, { useMemo, useState } from 'react';
import { Quote } from 'lucide-react';
import { PanelSection } from '@/components/tools/Editor';
import { Choice, Toggle } from '@/components/tools/PanelControls';
import { ESCAPE_MODES, escapeText, unescapeText, type EscapeMode } from '@/lib/devdata/text/escape';
import { TwoPane } from '../ui/TwoPane';
import { Select, errMsg } from '../ui/bits';

export default function EscapeTool() {
  const [input, setInput] = useState('');
  const [mode, setMode] = useState<EscapeMode>('json');
  const [dir, setDir] = useState<'escape' | 'unescape'>('escape');
  const [wrap, setWrap] = useState(false);
  const [quote, setQuote] = useState<'"' | "'" | '`'>("'");
  const [verbatim, setVerbatim] = useState(false);
  const [asciiOnly, setAsciiOnly] = useState(false);
  const info = ESCAPE_MODES.find((m) => m.id === mode)!;

  const out = useMemo(() => {
    if (!input) return { title: dir === 'escape' ? 'Escaped' : 'Unescaped', text: '' };
    try {
      const text = dir === 'escape' ? escapeText(input, mode, { wrap, quote, verbatim, asciiOnly }) : unescapeText(input, mode);
      return { title: `${dir === 'escape' ? 'Escaped' : 'Unescaped'} · ${info.name}`, text, filename: 'output.txt' };
    } catch (e) {
      return { title: info.name, error: errMsg(e), text: '' };
    }
  }, [input, mode, dir, wrap, quote, verbatim, asciiOnly, info.name]);

  const tabs = [
    {
      id: 'escape',
      label: 'Escape',
      icon: Quote,
      content: (
        <>
          <PanelSection>
            <Choice
              value={dir}
              onChange={(v) => setDir(v as typeof dir)}
              options={[
                { value: 'escape', label: 'Escape' },
                { value: 'unescape', label: 'Unescape' },
              ]}
            />
            <div className="pt-2">
              <Select id="esc-mode" label="Format" value={mode} onChange={setMode} options={ESCAPE_MODES.map((m) => ({ value: m.id, label: m.name }))} />
            </div>
            <p className="mt-2 text-[13px] text-gray-600 dark:text-gray-300">{info.hint}</p>
          </PanelSection>
          {dir === 'escape' && ['json', 'javascript', 'java', 'csharp', 'sql'].includes(mode) && (
            <PanelSection title="Options">
              <Toggle label="Add quotes" checked={wrap} onChange={setWrap} />
              {mode === 'javascript' && (
                <Choice
                  label="Quote style"
                  value={quote}
                  onChange={(v) => setQuote(v as typeof quote)}
                  options={[
                    { value: "'", label: "'single'" },
                    { value: '"', label: '"double"' },
                    { value: '`', label: '`template`' },
                  ]}
                />
              )}
              {mode === 'csharp' && <Toggle label="Verbatim string (@&quot;…&quot;)" checked={verbatim} onChange={setVerbatim} />}
            </PanelSection>
          )}
          {dir === 'escape' && mode === 'html' && (
            <PanelSection title="Options">
              <Toggle label="Escape all non-ASCII" checked={asciiOnly} onChange={setAsciiOnly} hint="é becomes &#xE9;" />
            </PanelSection>
          )}
        </>
      ),
    },
  ];

  return <TwoPane tabs={tabs} input={input} onInput={setInput} inLang="plaintext" output={out} placeholder="Type or paste text…" footer={`${input.length.toLocaleString()} characters in · ${(out.text ?? '').length.toLocaleString()} out`} />;
}
