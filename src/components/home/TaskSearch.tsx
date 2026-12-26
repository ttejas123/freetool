'use client';

import { useEffect, useState } from 'react';
import { ArrowRight, X } from 'lucide-react';
import { toolRegistry } from '@/tools/toolRegistry';
import type { SearchMatch } from '@/utils/search';
import { PixelatedIcon } from './StudioSections';

/*
 * The /tools hero: the search as one big sentence, "I want to …". While it is empty it types out real
 * tasks, each with the tool that does it; once someone writes, the best match for their words takes
 * that place. Enter goes to the results (or searches the task on show if nothing was written).
 */

const TASKS = [
  { text: 'make a photo smaller', id: 'image-compressor' },
  { text: 'join two PDFs', id: 'merge-pdf' },
  { text: 'remove a background', id: 'remove-background' },
  { text: 'make a QR code', id: 'qr-generator' },
  { text: 'compare two files', id: 'diff-checker' },
  { text: 'tidy up some JSON', id: 'json-formatter' },
  { text: 'turn speech into text', id: 'speech-to-text' },
  { text: 'make a GIF', id: 'image-to-gif' },
];

/** Real requests score above this, unrelated ones below; a match under it is offered as a maybe. */
const SURE = 0.95;

/** Types a task, holds it, deletes it, moves on. Still under reduced motion. */
const useTyped = (running: boolean) => {
  const [at, setAt] = useState({ task: 0, chars: TASKS[0].text.length, back: false });
  useEffect(() => {
    if (!running || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const full = TASKS[at.task].text.length;
    const [delay, next] =
      !at.back && at.chars < full
        ? [65, { ...at, chars: at.chars + 1 }]
        : !at.back
          ? [2600, { ...at, back: true }]
          : at.chars > 0
            ? [28, { ...at, chars: at.chars - 1 }]
            : [250, { task: (at.task + 1) % TASKS.length, chars: 0, back: false }];
    const t = setTimeout(() => setAt(next as typeof at), delay as number);
    return () => clearTimeout(t);
  }, [at, running]);
  return { task: TASKS[at.task], typed: TASKS[at.task].text.slice(0, at.chars), answered: !at.back && at.chars === TASKS[at.task].text.length };
};

export const TaskSearch = ({
  value,
  onChange,
  best,
  onSubmit,
}: {
  value: string;
  onChange: (v: string) => void;
  /** Best match for what is written, if any. */
  best?: SearchMatch;
  onSubmit: () => void;
}) => {
  const [focused, setFocused] = useState(false);
  const written = !!value.trim();
  const { task, typed, answered } = useTyped(!written && !focused);
  const tool = written ? best?.tool : toolRegistry.find((t) => t.id === task.id);
  const unsure = written && !!best && best.score < SURE;
  const show = written || focused || answered;
  // the size both the typed example and the field use
  const type = 'text-[clamp(2.1rem,8.2vw,10.5rem)] font-light tracking-[-0.06em] leading-[1.12]';

  return (
    <div className="mx-auto max-w-[1920px] px-4 md:px-6 pt-12 md:pt-16 pb-10 md:pb-14 text-gray-900 dark:text-white">
      {/* <h1 className="text-base md:text-lg font-light text-gray-500 dark:text-gray-400">{toolRegistry.length} tools, all free.</h1> */}
      <h1 className="sr-only">Free online tools</h1>
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          if (!written) onChange(task.text);
          onSubmit();
        }}
        className="mt-6 md:mt-8"
      >
        <label htmlFor="tools-search" className={`block ${type}`}>
          I want to
        </label>
        <div className="relative flex items-center border-b border-gray-300 dark:border-white/25 focus-within:border-gray-900 dark:focus-within:border-white transition-colors">
          {!value && (
            <span aria-hidden="true" className={`pointer-events-none absolute inset-x-0 whitespace-nowrap overflow-hidden pb-[0.1em] text-gray-400 dark:text-gray-500 ${type}`}>
              {focused ? task.text : typed}
              {!focused && <span className="task-caret inline-block w-[2px] md:w-[3px] h-[0.8em] ml-[0.06em] align-[-0.08em] bg-gray-900 dark:bg-white" />}
            </span>
          )}
          <input
            id="tools-search"
            type="text"
            inputMode="search"
            enterKeyHint="search"
            autoComplete="off"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            className={`flex-1 min-w-0 bg-transparent p-0 pb-[0.1em] outline-none ${type}`}
          />
          {value && (
            <button type="button" onClick={() => onChange('')} aria-label="Clear" className="shrink-0 p-2 hover:opacity-60 transition-opacity">
              <X className="w-7 h-7 md:w-10 md:h-10" strokeWidth={1.25} aria-hidden="true" />
            </button>
          )}
        </div>
        <button type="submit" className="sr-only">
          Search
        </button>
      </form>

      {/* the answer */}
      <div className="mt-6 md:mt-8 h-14 md:h-20" aria-live={written ? 'polite' : 'off'}>
        {tool ? (
          <a
            href={`/${tool.path}/`}
            className={`group inline-flex max-w-full items-center gap-4 md:gap-6 transition-[opacity,translate] duration-500 ${show ? 'opacity-100' : 'opacity-0 translate-y-2'}`}
          >
            <PixelatedIcon icon={tool.icon} className="w-12 h-12 md:w-16 md:h-16 shrink-0" />
            <span className="truncate text-2xl md:text-4xl font-light tracking-[-0.035em] pb-1">
              {unsure && <span className="text-gray-500 dark:text-gray-400">Maybe </span>}
              {tool.name}
            </span>
            <ArrowRight className="w-6 h-6 md:w-9 md:h-9 shrink-0 transition-transform duration-500 group-hover:translate-x-2" strokeWidth={1.25} aria-hidden="true" />
          </a>
        ) : (
          <p className="text-xl md:text-3xl font-light tracking-[-0.03em] text-gray-500 dark:text-gray-400">
            We don&rsquo;t have that yet.{' '}
            <a href="/contact/" className="text-gray-900 dark:text-white underline decoration-1 underline-offset-[6px]">
              Ask for it
            </a>
          </p>
        )}
      </div>
    </div>
  );
};
