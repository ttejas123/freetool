'use client';

import { useEffect, useRef, useState } from 'react';
import type { Summary } from '@/lib/compare/summary';
import type { Report } from '@/lib/compare/report';
import type { NoteAnchor } from '@/lib/compare/projects';
import { JobStopped } from '../worker/client';

/** A download a mode offers besides the report (patches, CSV of changes, annotated workbook). */
export interface Extra {
  label: string;
  name: string;
  type: string;
  make: () => Promise<string | Uint8Array> | string | Uint8Array;
}

/** What a finished comparison tells the shell: summary, report, downloads and footer text. */
export interface Outcome {
  summary: Summary;
  report: () => Report;
  extras: Extra[];
  /** Text for the Copy button (a patch, the merged result). */
  copy?: string;
  footer: string;
  /** The changes notes can be attached to (missing: notes go on the whole comparison). */
  anchors?: NoteAnchor[];
  /** Settings and contents for history. */
  history?: { settings: unknown; textA?: string; textB?: string };
}

/**
 * Runs a comparison whenever its inputs change (after a short pause), cancelling the previous run.
 * `fn` returns null when there is nothing to compare yet.
 */
export function useJob<T>(fn: (signal: AbortSignal) => Promise<T> | null, deps: unknown[], delay = 250) {
  const [state, setState] = useState<{ result: T | null; error: string | null; busy: boolean; ms: number }>({ result: null, error: null, busy: false, ms: 0 });
  const ctl = useRef<AbortController | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    ctl.current?.abort();
    const c = new AbortController();
    ctl.current = c;
    const t = setTimeout(() => {
      const p = fn(c.signal);
      if (!p) {
        setState({ result: null, error: null, busy: false, ms: 0 });
        return;
      }
      setState((s) => ({ ...s, busy: true, error: null }));
      const t0 = performance.now();
      p.then(
        (result) => !c.signal.aborted && setState({ result, error: null, busy: false, ms: Math.round(performance.now() - t0) }),
        (e: Error) => {
          if (c.signal.aborted && !(e instanceof JobStopped && e.reason === 'timeout')) return;
          setState((s) => ({ ...s, error: e.message || 'Could not compare', busy: false }));
        },
      );
    }, delay);
    return () => {
      clearTimeout(t);
      c.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- deps are passed by the caller
  }, [...deps, tick]);
  return {
    ...state,
    stop: () => {
      ctl.current?.abort();
      setState((s) => ({ ...s, busy: false, error: 'Stopped. Change a setting or press Compare again to retry.' }));
    },
    retry: () => setTick((x) => x + 1),
  };
}
