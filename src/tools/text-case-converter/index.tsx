'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, Check, ClipboardPaste, Copy, Download, Eraser, FileUp, Type, X } from 'lucide-react';
import { SEOHelmet } from '../../components/SEOHelmet';
import { Editor, PanelSection, toolbarPrimary, toolbarSecondary } from '@/components/tools/Editor';
import { Switch } from '@/components/tools/Studio';
import { cn } from '@/lib/utils';
import { CONVERT, cleanSpaces, moreStats, removeEmptyLines, sortLines, stats, uniqueLines, type CaseId } from './utils';

/*
 * Case converter in the Canva-style editor:
 *   panels Cases / Clean up / Counts on the left,
 *   a text page in the middle (your text on top, the result under it, updating as you type),
 *   Paste / Upload / Clear in the top bar, Download and Copy on the right.
 */

const GROUPS: { name: string; cases: { id: CaseId; label: string; hint: string }[] }[] = [
  {
    name: 'Writing',
    cases: [
      { id: 'sentence', label: 'Sentence case', hint: 'Emails and posts' },
      { id: 'title', label: 'Title Case', hint: 'Headlines' },
      { id: 'capitalized', label: 'Capitalized Case', hint: 'Every word' },
      { id: 'upper', label: 'UPPER CASE', hint: 'All capitals' },
      { id: 'lower', label: 'lower case', hint: 'All small' },
    ],
  },
  {
    name: 'Code',
    cases: [
      { id: 'camel', label: 'camelCase', hint: 'JavaScript' },
      { id: 'pascal', label: 'PascalCase', hint: 'Classes' },
      { id: 'snake', label: 'snake_case', hint: 'Python, SQL' },
      { id: 'kebab', label: 'kebab-case', hint: 'URLs, CSS' },
      { id: 'constant', label: 'CONSTANT_CASE', hint: 'Env variables' },
      { id: 'dot', label: 'dot.case', hint: 'Config keys' },
      { id: 'path', label: 'path/case', hint: 'Folders' },
    ],
  },
  {
    name: 'Fun',
    cases: [
      { id: 'alternating', label: 'aLtErNaTiNg', hint: 'Every other letter' },
      { id: 'inverse', label: 'iNVERSE cASE', hint: 'Swap capitals' },
      { id: 'reverse', label: 'txet esreveR', hint: 'Back to front' },
    ],
  },
];
const LABEL = Object.fromEntries(GROUPS.flatMap((g) => g.cases.map((c) => [c.id, c.label]))) as Record<CaseId, string>;
const CODE = new Set(GROUPS[1].cases.map((c) => c.id));

const SAMPLE = 'the quick brown fox jumps over the lazy dog. it was a sunny day in the park.\n\nwhat a lovely afternoon for a walk!';

/** Taller page on phones so there is room to read. */
const useWide = () => {
  const [wide, setWide] = useState(true);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const update = () => setWide(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  return wide;
};

export default function TextCaseConverter() {
  const [input, setInput] = useState('');
  const [mode, setMode] = useState<CaseId>('title');
  const [clean, setClean] = useState({ spaces: false, empty: false, unique: false, sort: false });
  const [copied, setCopied] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const wide = useWide();

  const output = useMemo(() => {
    let t = input;
    if (clean.spaces) t = cleanSpaces(t);
    if (clean.empty) t = removeEmptyLines(t);
    if (clean.unique) t = uniqueLines(t);
    if (clean.sort) t = sortLines(t);
    return CONVERT[mode](t);
  }, [input, mode, clean]);
  const count = useMemo(() => ({ ...stats(input), ...moreStats(input) }), [input]);

  const flash = (msg: string) => {
    setNote(msg);
    setTimeout(() => setNote(null), 2200);
  };
  const paste = async () => {
    try {
      const t = await navigator.clipboard.readText();
      if (t) setInput(t);
    } catch {
      flash('Press Ctrl+V or ⌘V in the page to paste');
      boxRef.current?.focus();
    }
  };
  const upload = (file?: File) => file && file.text().then(setInput);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(output);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard blocked */
    }
  };
  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([output], { type: 'text/plain;charset=utf-8' }));
    a.download = `text-${mode}.txt`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  /* ---------- panels ---------- */

  const casesPanel = (
    <>
      {GROUPS.map((g) => (
        <PanelSection key={g.name} title={g.name}>
          <div className="grid grid-cols-2 gap-2">
            {g.cases.map((c) => {
              const on = mode === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setMode(c.id)}
                  aria-pressed={on}
                  className={cn(
                    'rounded-xl border-[1.5px] px-3 py-2.5 text-left transition-colors',
                    on ? 'border-ft-purple ring-4 ring-ft-purple/15' : 'border-gray-200 dark:border-white/10 hover:border-gray-900 dark:hover:border-white',
                  )}
                >
                  <span
                    className={cn(
                      'block truncate font-semibold',
                      CODE.has(c.id) ? 'font-mono text-[13px]' : 'text-sm',
                      on ? 'text-ft-purple dark:text-ft-violet' : 'text-ft-ink dark:text-white',
                    )}
                  >
                    {c.label}
                  </span>
                  <span className="block mt-0.5 text-xs text-gray-500 dark:text-gray-400">{c.hint}</span>
                </button>
              );
            })}
          </div>
        </PanelSection>
      ))}
    </>
  );

  const cleanRows: { key: keyof typeof clean; title: string; hint: string }[] = [
    { key: 'spaces', title: 'Remove extra spaces', hint: 'One space between words' },
    { key: 'empty', title: 'Remove empty lines', hint: 'Close the gaps' },
    { key: 'unique', title: 'Remove repeated lines', hint: 'Keep each line once' },
    { key: 'sort', title: 'Sort lines A to Z', hint: 'Good for lists' },
  ];
  const cleanPanel = (
    <PanelSection hint="Tidy your text before the case is changed.">
      <ul className="divide-y divide-gray-100 dark:divide-white/10">
        {cleanRows.map((r) => (
          <li key={r.key} className="py-3.5 flex items-center justify-between gap-4">
            <span>
              <span className="block text-[15px] font-medium text-ft-ink dark:text-white">{r.title}</span>
              <span className="block text-sm text-gray-500 dark:text-gray-400">{r.hint}</span>
            </span>
            <Switch checked={clean[r.key]} onChange={() => setClean((c) => ({ ...c, [r.key]: !c[r.key] }))} label={r.title} />
          </li>
        ))}
      </ul>
    </PanelSection>
  );

  const countsPanel = (
    <PanelSection hint="Counts for the text you added.">
      <div className="grid grid-cols-2 gap-2">
        {(
          [
            ['Characters', count.characters.toLocaleString()],
            ['Without spaces', count.noSpaces.toLocaleString()],
            ['Words', count.words.toLocaleString()],
            ['Sentences', count.sentences.toLocaleString()],
            ['Lines', count.lines.toLocaleString()],
            ['Paragraphs', count.paragraphs.toLocaleString()],
            ['Reading time', count.reading],
            ['Speaking time', count.speaking],
          ] as const
        ).map(([label, v]) => (
          <div key={label} className="rounded-xl bg-ft-mist dark:bg-white/5 px-3.5 py-3">
            <div className="text-xl font-semibold tabular-nums tracking-[-0.03em] text-ft-ink dark:text-white">{v}</div>
            <div className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{label}</div>
          </div>
        ))}
      </div>
    </PanelSection>
  );

  /* ---------- page ---------- */

  const page = (
    <div
      className="absolute inset-0 flex flex-col bg-white dark:bg-[#141414]"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        const f = e.dataTransfer.files[0];
        if (f) {
          e.preventDefault();
          upload(f);
        }
      }}
    >
      <div className="flex-1 min-h-0 flex flex-col px-5 sm:px-8 pt-4 sm:pt-6 pb-3">
        <label htmlFor="case-input" className="mb-2 text-xs font-medium uppercase tracking-[0.14em] text-gray-400">
          Your text
        </label>
        <textarea
          id="case-input"
          ref={boxRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Type or paste your text here"
          spellCheck={false}
          className="flex-1 min-h-0 w-full resize-none bg-transparent text-[15px] sm:text-base leading-relaxed text-ft-ink dark:text-white placeholder:text-gray-300 focus:outline-none"
        />
        {note && <p className="pt-1 text-sm text-gray-500">{note}</p>}
      </div>
      <div className="flex-1 min-h-0 flex flex-col border-t border-dashed border-gray-200 dark:border-white/10 bg-ft-mist/50 dark:bg-white/[0.02] px-5 sm:px-8 pt-4 pb-4 sm:pb-6">
        <div className="mb-2 flex items-center justify-between gap-3">
          <span className="text-xs font-medium uppercase tracking-[0.14em] text-ft-purple dark:text-ft-violet">{LABEL[mode]}</span>
          <button
            type="button"
            onClick={() => setInput(output)}
            disabled={!output || output === input}
            title="Put the result back on top to change it again"
            className="text-xs font-medium text-gray-500 hover:text-ft-ink dark:hover:text-white disabled:opacity-40 disabled:pointer-events-none"
          >
            Use as your text
          </button>
        </div>
        <div
          aria-live="polite"
          aria-label="Result"
          className={cn(
            'flex-1 min-h-0 overflow-y-auto whitespace-pre-wrap break-words leading-relaxed select-text',
            CODE.has(mode) ? 'font-mono text-sm' : 'text-[15px] sm:text-base',
            output ? 'text-ft-ink dark:text-white' : 'text-gray-300',
          )}
        >
          {output || 'The result shows here as you type.'}
        </div>
      </div>
    </div>
  );

  return (
    <div className="w-full">
      <SEOHelmet
        title="Text Case Converter — UPPER, lower, Title, Sentence, camelCase, snake_case"
        description="Change text to Sentence case, lower case, UPPER CASE, Title Case, camelCase, PascalCase, snake_case, kebab-case and more. Live word and character counts, copy or download."
      />
      <Editor
        tabs={[
          { id: 'cases', label: 'Cases', icon: Type, content: casesPanel },
          { id: 'clean', label: 'Clean up', icon: Eraser, content: cleanPanel },
          { id: 'counts', label: 'Counts', icon: BarChart3, content: countsPanel },
        ]}
        aspect={wide ? 1.45 : 0.82}
        toolbar={
          <>
            <button type="button" onClick={paste} className={toolbarSecondary}>
              <ClipboardPaste className="w-4 h-4" />
              <span className="hidden sm:inline">Paste</span>
            </button>
            <button type="button" onClick={() => fileRef.current?.click()} className={toolbarSecondary} aria-label="Upload a text file">
              <FileUp className="w-4 h-4" />
              <span className="hidden sm:inline">Upload</span>
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".txt,.md,.csv,.json,text/*"
              className="sr-only"
              onChange={(e) => {
                upload(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            {input ? (
              <button type="button" onClick={() => setInput('')} className={toolbarSecondary} aria-label="Clear">
                <X className="w-4 h-4" />
                <span className="hidden sm:inline">Clear</span>
              </button>
            ) : (
              <button type="button" onClick={() => setInput(SAMPLE)} className={toolbarSecondary}>
                Sample
              </button>
            )}
          </>
        }
        actions={
          <>
            <button type="button" onClick={download} disabled={!output} className={toolbarSecondary} aria-label="Download as a text file">
              <Download className="w-4 h-4" />
              <span className="hidden sm:inline">Download</span>
            </button>
            <button type="button" onClick={copy} disabled={!output} className={toolbarPrimary}>
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </>
        }
        canvas={page}
        footer={`${count.characters.toLocaleString()} characters · ${count.words.toLocaleString()} words · ${count.lines.toLocaleString()} lines · ${count.reading} read`}
      />
    </div>
  );
}
