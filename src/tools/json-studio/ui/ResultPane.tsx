'use client';

/* The right-hand pane's "Result" view: output of the last panel action, with copy/download/apply. */
import React from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ResultView } from '../useJsonStudio';
import { CodeEditor } from './CodeEditor';
import { copyText, download } from './bits';
import { formatBytes } from '@/lib/devdata/json/stats';

const btn = 'h-8 rounded-lg px-2.5 text-[12px] font-semibold border border-gray-200 dark:border-white/15 hover:border-gray-900 dark:hover:border-white inline-flex items-center gap-1.5 whitespace-nowrap';

export const ResultPane = ({ r, wrap }: { r: ResultView | null; wrap: boolean }) => {
  if (!r) return <div className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-gray-500 dark:text-gray-400">Results of queries, conversions, code and other actions appear here.</div>;
  return (
    <div className="absolute inset-0 flex flex-col">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-gray-100 dark:border-white/10">
        <h3 className="text-[13px] font-semibold text-ft-ink dark:text-white mr-auto truncate" title={r.title}>
          {r.title}
        </h3>
        {r.onApply && (
          <button type="button" className={cn(btn, 'bg-ft-purple text-white border-ft-purple hover:bg-brand-700 hover:border-brand-700')} onClick={r.onApply}>
            <Check className="w-3.5 h-3.5" /> {r.applyLabel ?? 'Apply'}
          </button>
        )}
        {r.text !== undefined && (
          <button type="button" className={btn} onClick={() => void copyText(r.text!)}>
            <Copy className="w-3.5 h-3.5" /> Copy
          </button>
        )}
        {(r.text !== undefined || r.bytes) && (
          <button type="button" className={btn} onClick={() => download(r.bytes ?? r.text!, r.filename ?? 'result.txt', r.mime)}>
            <Download className="w-3.5 h-3.5" /> Download
          </button>
        )}
      </div>
      {r.notes && r.notes.length > 0 && (
        <ul className="px-3 py-2 border-b border-gray-100 dark:border-white/10 bg-amber-50/60 dark:bg-amber-500/5 text-[12.5px] text-gray-700 dark:text-gray-300 space-y-0.5 max-h-28 overflow-y-auto">
          {r.notes.map((n, i) => (
            <li key={i}>• {n}</li>
          ))}
        </ul>
      )}
      <div className="relative flex-1 min-h-0">
        {r.node ? (
          r.node
        ) : r.bytes ? (
          <div className="absolute inset-0 overflow-auto p-4 text-[13px] text-gray-600 dark:text-gray-300">
            <p className="mb-2">Binary file, {formatBytes(r.bytes.length)}. Download it to use it. First bytes:</p>
            <pre className="font-mono text-[12px] whitespace-pre-wrap break-all">
              {Array.from(r.bytes.subarray(0, 256), (b) => b.toString(16).padStart(2, '0')).join(' ')}
              {r.bytes.length > 256 ? ' …' : ''}
            </pre>
          </div>
        ) : (
          <CodeEditor value={r.text ?? ''} language={r.language ?? 'plaintext'} readOnly wrap={wrap} ariaLabel={r.title} />
        )}
      </div>
    </div>
  );
};
