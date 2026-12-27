'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, BookOpen, Check, ClipboardPaste, Copy, Download, FileUp, Hash, Target, X } from 'lucide-react';
import { SEOHelmet } from '../../components/SEOHelmet';
import { Editor, PanelSection, toolbarPrimary, toolbarSecondary } from '@/components/tools/Editor';
import { OptionButton, Switch, fieldClass } from '@/components/tools/Studio';
import { cn } from '@/lib/utils';
import { analyze, keywords } from './utils';

/*
 * Word counter in the Canva-style editor:
 *   panels Counts / Limits / Keywords / Reading on the left,
 *   a writing page in the middle with the main counts across the top (and a progress bar when a limit is set),
 *   Paste / Upload / Clear in the top bar, Download report and Copy on the right.
 */

type Unit = 'words' | 'characters';
interface Goal {
  name: string;
  unit: Unit;
  limit: number;
}

const GOALS: Goal[] = [
  { name: 'X post', unit: 'characters', limit: 280 },
  { name: 'Instagram caption', unit: 'characters', limit: 2200 },
  { name: 'LinkedIn post', unit: 'characters', limit: 3000 },
  { name: 'SMS', unit: 'characters', limit: 160 },
  { name: 'Page title', unit: 'characters', limit: 60 },
  { name: 'Meta description', unit: 'characters', limit: 160 },
  { name: 'Short essay', unit: 'words', limit: 500 },
  { name: 'Blog post', unit: 'words', limit: 1500 },
];

const SAMPLE = `Writing is easier when you can see your progress. This page counts your words, characters and sentences as you type.

Set a limit for an X post or a meta description, and the bar at the top fills up as you write. Open Keywords to see the words you use most, and Reading to check how easy your text is to follow.`;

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

export default function WordCounter() {
  const [input, setInput] = useState('');
  const [goal, setGoal] = useState<Goal | null>(null);
  const [custom, setCustom] = useState<{ limit: string; unit: Unit }>({ limit: '', unit: 'words' });
  const [gram, setGram] = useState<1 | 2 | 3>(1);
  const [skipCommon, setSkipCommon] = useState(true);
  const [copied, setCopied] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const wide = useWide();

  const a = useMemo(() => analyze(input), [input]);
  const top = useMemo(() => keywords(input, gram, skipCommon), [input, gram, skipCommon]);

  const used = goal ? (goal.unit === 'words' ? a.words : a.characters) : 0;
  const over = goal ? used - goal.limit : 0;
  const pct = goal ? Math.min(100, (used / goal.limit) * 100) : 0;

  const paste = async () => {
    try {
      const t = await navigator.clipboard.readText();
      if (t) setInput(t);
    } catch {
      setNote('Press Ctrl+V or ⌘V in the page to paste');
      setTimeout(() => setNote(null), 2200);
      boxRef.current?.focus();
    }
  };
  const upload = (file?: File) => file && file.text().then(setInput);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(input);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard blocked */
    }
  };
  const report = () => {
    const lines = [
      'Text report',
      '',
      `Words: ${a.words}`,
      `Characters: ${a.characters}`,
      `Characters without spaces: ${a.noSpaces}`,
      `Sentences: ${a.sentences}`,
      `Paragraphs: ${a.paragraphs}`,
      `Lines: ${a.lines}`,
      `Unique words: ${a.unique}`,
      `Reading time: ${a.reading}`,
      `Speaking time: ${a.speaking}`,
      `Reading ease: ${a.ease} (${a.level})`,
      `School grade: ${a.grade}`,
      '',
      'Top words:',
      ...keywords(input, 1, true, 10).map((k) => `  ${k.word} — ${k.count} (${k.share.toFixed(1)}%)`),
    ];
    const el = document.createElement('a');
    el.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }));
    el.download = 'word-count-report.txt';
    el.click();
    URL.revokeObjectURL(el.href);
  };

  const applyCustom = () => {
    const n = parseInt(custom.limit, 10);
    if (n > 0) setGoal({ name: 'Your limit', unit: custom.unit, limit: n });
  };

  /* ---------- panels ---------- */

  const tile = (label: string, value: string | number) => (
    <div key={label} className="rounded-xl bg-ft-mist dark:bg-white/5 px-3.5 py-3">
      <div className="text-xl font-semibold tabular-nums tracking-[-0.03em] text-ft-ink dark:text-white truncate">{typeof value === 'number' ? value.toLocaleString() : value}</div>
      <div className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{label}</div>
    </div>
  );

  const countsPanel = (
    <>
      <PanelSection title="Text">
        <div className="grid grid-cols-2 gap-2">
          {tile('Words', a.words)}
          {tile('Characters', a.characters)}
          {tile('Without spaces', a.noSpaces)}
          {tile('Sentences', a.sentences)}
          {tile('Paragraphs', a.paragraphs)}
          {tile('Lines', a.lines)}
        </div>
      </PanelSection>
      <PanelSection title="Time">
        <div className="grid grid-cols-2 gap-2">
          {tile('Reading time', a.reading)}
          {tile('Speaking time', a.speaking)}
        </div>
      </PanelSection>
      <PanelSection title="Words">
        <div className="grid grid-cols-2 gap-2">
          {tile('Different words', a.unique)}
          {tile('Letters per word', a.avgWord.toFixed(1))}
          {tile('Words per sentence', a.avgSentence.toFixed(1))}
          {tile('Longest word', a.longest || '—')}
        </div>
      </PanelSection>
    </>
  );

  const limitsPanel = (
    <>
      <PanelSection title="Write for" hint="Pick a limit and watch the bar on the page.">
        <div className="grid grid-cols-2 gap-2">
          {GOALS.map((g) => {
            const on = goal?.name === g.name;
            return (
              <button
                key={g.name}
                type="button"
                onClick={() => setGoal(on ? null : g)}
                aria-pressed={on}
                className={cn(
                  'rounded-xl border-[1.5px] px-3 py-2.5 text-left transition-colors',
                  on ? 'border-ft-purple ring-4 ring-ft-purple/15' : 'border-gray-200 dark:border-white/10 hover:border-gray-900 dark:hover:border-white',
                )}
              >
                <span className={cn('block truncate text-sm font-semibold', on ? 'text-ft-purple dark:text-ft-violet' : 'text-ft-ink dark:text-white')}>{g.name}</span>
                <span className="block mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                  {g.limit.toLocaleString()} {g.unit}
                </span>
              </button>
            );
          })}
        </div>
      </PanelSection>
      <PanelSection title="Your own limit">
        <div className="flex gap-2">
          <input
            type="number"
            min={1}
            inputMode="numeric"
            value={custom.limit}
            onChange={(e) => setCustom({ ...custom, limit: e.target.value })}
            onKeyDown={(e) => e.key === 'Enter' && applyCustom()}
            placeholder="e.g. 300"
            aria-label="Your limit"
            className={cn(fieldClass, 'flex-1 min-w-0')}
          />
          <button type="button" onClick={applyCustom} className={cn(toolbarPrimary, 'h-12')}>
            Set
          </button>
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {(['words', 'characters'] as const).map((u) => (
            <OptionButton key={u} selected={custom.unit === u} onClick={() => setCustom({ ...custom, unit: u })} className="text-sm capitalize">
              {u}
            </OptionButton>
          ))}
        </div>
        {goal && (
          <button type="button" onClick={() => setGoal(null)} className={cn(toolbarSecondary, 'mt-3 w-full')}>
            Remove limit
          </button>
        )}
      </PanelSection>
    </>
  );

  const maxCount = top[0]?.count ?? 1;
  const keywordsPanel = (
    <>
      <PanelSection>
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              [1, 'Words'],
              [2, '2 words'],
              [3, '3 words'],
            ] as const
          ).map(([n, label]) => (
            <OptionButton key={n} selected={gram === n} onClick={() => setGram(n)} className="text-sm px-1">
              {label}
            </OptionButton>
          ))}
        </div>
        <div className="mt-4 flex items-center justify-between gap-4">
          <span>
            <span className="block text-[15px] font-medium text-ft-ink dark:text-white">Skip common words</span>
            <span className="block text-sm text-gray-500 dark:text-gray-400">Like the, and, of</span>
          </span>
          <Switch checked={skipCommon} onChange={() => setSkipCommon(!skipCommon)} label="Skip common words" />
        </div>
      </PanelSection>
      <PanelSection title="Used most">
        {top.length ? (
          <ul className="space-y-2.5">
            {top.map((k) => (
              <li key={k.word}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="truncate font-medium text-ft-ink dark:text-white">{k.word}</span>
                  <span className="shrink-0 tabular-nums text-gray-500 dark:text-gray-400">
                    {k.count}× · {k.share.toFixed(1)}%
                  </span>
                </div>
                <div className="mt-1 h-1.5 rounded-full bg-ft-mist dark:bg-white/10 overflow-hidden">
                  <div className="h-full rounded-full bg-ft-purple" style={{ width: `${(k.count / maxCount) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-gray-500 dark:text-gray-400">{gram === 1 ? 'Start writing to see your top words.' : 'Phrases show here once they appear twice.'}</p>
        )}
      </PanelSection>
    </>
  );

  const readingPanel = (
    <>
      <PanelSection title="How easy to read">
        <div className="rounded-xl border border-gray-200 dark:border-white/10 p-4">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-3xl font-semibold tabular-nums tracking-[-0.04em] text-ft-ink dark:text-white">{a.words ? a.ease : '—'}</span>
            <span className="text-sm font-medium text-ft-purple dark:text-ft-violet">{a.words ? a.level : 'Start writing'}</span>
          </div>
          <div className="mt-3 h-2 rounded-full bg-gradient-to-r from-ft-pink via-ft-yellow to-ft-lime relative">
            {a.words > 0 && <span className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-ft-ink ring-2 ring-white" style={{ left: `${a.ease}%` }} />}
          </div>
          <div className="mt-1.5 flex justify-between text-[11px] text-gray-400">
            <span>Hard</span>
            <span>Easy</span>
          </div>
          {a.words > 0 && <p className="mt-3 text-sm text-gray-600 dark:text-gray-300">{a.levelHint}.</p>}
        </div>
      </PanelSection>
      <PanelSection title="Details" hint="Scores work best for English text.">
        <div className="grid grid-cols-2 gap-2">
          {tile('School grade', a.words ? a.grade : '—')}
          {tile('Words per sentence', a.avgSentence.toFixed(1))}
          {tile('Long sentences', a.longSentences)}
          {tile('Long words', a.hardWords)}
        </div>
        {a.longSentences > 0 && <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">Sentences over 25 words are harder to follow. Try splitting them.</p>}
      </PanelSection>
    </>
  );

  /* ---------- page ---------- */

  const headline: [string, string | number][] = [
    ['Words', a.words.toLocaleString()],
    ['Characters', a.characters.toLocaleString()],
    ['Sentences', a.sentences.toLocaleString()],
    ['Reading', a.reading],
  ];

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
      <div className="border-b border-gray-100 dark:border-white/10 px-5 sm:px-8 pt-4 sm:pt-5 pb-3.5">
        <dl className="grid grid-cols-4 gap-2">
          {headline.map(([label, v]) => (
            <div key={label} className="min-w-0">
              <dd className="truncate text-xl sm:text-[28px] font-semibold tabular-nums tracking-[-0.04em] text-ft-ink dark:text-white">{v}</dd>
              <dt className="text-[11px] sm:text-xs text-gray-500 dark:text-gray-400">{label}</dt>
            </div>
          ))}
        </dl>
        {goal && (
          <div className="mt-3">
            <div className="h-1.5 rounded-full bg-ft-mist dark:bg-white/10 overflow-hidden">
              <div className={cn('h-full rounded-full transition-all', over > 0 ? 'bg-ft-orange' : 'bg-ft-purple')} style={{ width: `${pct}%` }} />
            </div>
            <p className="mt-1.5 flex justify-between gap-3 text-xs">
              <span className="text-gray-500 dark:text-gray-400 truncate">{goal.name}</span>
              <span className={cn('tabular-nums shrink-0', over > 0 ? 'text-ft-orange font-medium' : 'text-gray-500 dark:text-gray-400')}>
                {over > 0 ? `${over.toLocaleString()} ${goal.unit} over` : `${(goal.limit - used).toLocaleString()} ${goal.unit} left`}
              </span>
            </p>
          </div>
        )}
      </div>
      <textarea
        ref={boxRef}
        value={input}
        onChange={(e) => setInput(e.target.value)}
        placeholder="Start writing, or paste your text here"
        aria-label="Your text"
        className="flex-1 min-h-0 w-full resize-none bg-transparent px-5 sm:px-8 py-4 sm:py-5 text-[15px] sm:text-base leading-relaxed text-ft-ink dark:text-white placeholder:text-gray-300 focus:outline-none"
      />
      {note && <p className="px-5 sm:px-8 pb-3 text-sm text-gray-500">{note}</p>}
    </div>
  );

  return (
    <div className="w-full">
      <SEOHelmet
        title="Word Counter — Words, Characters, Reading Time and Keywords"
        description="Count words, characters, sentences and paragraphs as you type. Set limits for X, Instagram or meta descriptions, see your top keywords and check how easy your text is to read."
      />
      <Editor
        tabs={[
          { id: 'counts', label: 'Counts', icon: BarChart3, content: countsPanel },
          { id: 'limits', label: 'Limits', icon: Target, content: limitsPanel },
          { id: 'keywords', label: 'Keywords', icon: Hash, content: keywordsPanel },
          { id: 'reading', label: 'Reading', icon: BookOpen, content: readingPanel },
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
              accept=".txt,.md,.csv,.html,text/*"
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
            <button type="button" onClick={report} disabled={!input} className={toolbarSecondary} aria-label="Download a report">
              <Download className="w-4 h-4" />
              <span className="hidden sm:inline">Report</span>
            </button>
            <button type="button" onClick={copy} disabled={!input} className={toolbarPrimary}>
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </>
        }
        canvas={page}
        footer={`${a.paragraphs.toLocaleString()} paragraphs · ${a.noSpaces.toLocaleString()} characters without spaces · ${a.speaking} to say out loud`}
      />
    </div>
  );
}
