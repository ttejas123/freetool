'use client';

/*
 * Tool search for components: answers at once with the plain search, and gets smarter when the
 * language model (search.worker.ts) has loaded. Loading starts in the background once the page has
 * finished and is idle, or straight away when a search box is opened. If it can't load, the plain
 * search simply stays.
 */
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { RegistryTool } from '../tools/toolRegistry';
import { searchTools, toolPhrases, type SearchAi, type SearchOutcome } from './search';
import type { SearchAiRequest, SearchAiResponse } from './search.worker';

let worker: Worker | null = null;
let ai: SearchAi | null = null;
/** What the model has read so far: text → closeness to each tool. */
let known = new Map<string, number[]>();
const asked = new Set<string>();
const listeners = new Set<() => void>();
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
/** Each change is a new object, which is how React notices it. */
const update = (next: SearchAi | null) => {
  ai = next;
  listeners.forEach((f) => f());
};
const send = (m: SearchAiRequest) => worker?.postMessage(m);

const stop = () => {
  worker?.terminate();
  worker = null; // the next search box opened tries again
  known = new Map();
  asked.clear();
  if (ai) update(null);
};

const load = (tools: readonly RegistryTool[]) => {
  if (worker) return;
  try {
    worker = new Worker(new URL('./search.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return; // very old browser
  }
  let words = new Set<string>();
  const near = (text: string) => known.get(text) ?? null;
  worker.onmessage = (e: MessageEvent<SearchAiResponse>) => {
    const m = e.data;
    if (m.type === 'failed') return stop();
    if (m.type === 'ready') words = new Set(m.words);
    else {
      if (known.size > 500) known.clear();
      m.texts.forEach((t, i) => {
        known.set(t, m.near[i]);
        asked.delete(t);
      });
    }
    update({ knows: (w) => words.has(w), near });
  };
  worker.onerror = stop;
  send({ type: 'start', tools: tools.map(toolPhrases) });
};

/** Not for people who asked their browser to save data, or whose connection is slow. */
const shouldLoad = () => {
  const c = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  return !c?.saveData && !/2g|3g/.test(c?.effectiveType ?? '');
};

const none = () => null;

/** `open` = someone is searching, so load the model now rather than at an idle moment. */
export const useToolSearch = (query: string, tools: RegistryTool[], open: boolean): SearchOutcome => {
  const model = useSyncExternalStore(subscribe, () => ai, none);
  const outcome = useMemo(() => searchTools(query, tools, model), [query, tools, model]);

  // texts the model hasn't read yet: the plain ranking shows until it answers, a few milliseconds later
  useEffect(() => {
    const texts = outcome.unread.filter((t) => !asked.has(t));
    if (!texts.length) return;
    texts.forEach((t) => asked.add(t));
    send({ type: 'read', texts });
  }, [outcome]);

  useEffect(() => {
    if (worker || !shouldLoad()) return;
    if (open) return load(tools);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let idle: number | undefined;
    const whenIdle = () => {
      if (typeof requestIdleCallback === 'function') idle = requestIdleCallback(() => load(tools), { timeout: 5000 });
      else timer = setTimeout(() => load(tools), 1500); // Safari
    };
    if (document.readyState === 'complete') whenIdle();
    else window.addEventListener('load', whenIdle, { once: true });
    return () => {
      window.removeEventListener('load', whenIdle);
      clearTimeout(timer);
      if (idle !== undefined) cancelIdleCallback(idle);
    };
  }, [open, tools]);

  return outcome;
};
