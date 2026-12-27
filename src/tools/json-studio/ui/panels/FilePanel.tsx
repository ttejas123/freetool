'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowUpRight, ClipboardPaste, Download, Link2, Loader2, Printer, Share2, Trash2, Upload } from 'lucide-react';
import { PanelSection } from '@/components/tools/Editor';
import { Note, Toggle } from '@/components/tools/PanelControls';
import { cn } from '@/lib/utils';
import { HANDOFF_MAX_TEXT, sendHandoff, type HandoffTarget } from '@/lib/handoff/client';
import { maskSensitive, SENSITIVE_KEYS } from '@/lib/devdata/transform/ops';
import type { Studio } from '../../useJsonStudio';
import { stringifyOptions } from '../../useJsonStudio';
import { run } from '../../worker/client';
import { SAMPLES } from '../../samples';
import { Row, TextField, copyText, download, smallButton, errMsg } from '../bits';
import { toast } from '@/store/toastStore';

const HISTORY_KEY = 'ft-json-history';
const HISTORY_ON = 'ft-json-history-on';
const MAX_HISTORY_DOC = 200_000;

type Entry = { at: number; text: string; size: number };

const readHistory = (): Entry[] => {
  try {
    const v = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(v) ? v.filter((x) => x && typeof x.text === 'string').slice(0, 10) : [];
  } catch {
    return [];
  }
};

const SEND: { id: HandoffTarget; name: string; what: string }[] = [
  { id: 'data-converter', name: 'Data Converter', what: 'Clean, reshape and export as a table' },
  { id: 'data-visualizer', name: 'Data Visualizer', what: 'Make charts from it' },
  { id: 'pipeline-builder', name: 'Pipeline Builder', what: 'Use it as pipeline input' },
];

export const FilePanel = ({ s, onPickFile }: { s: Studio; onPickFile: () => void }) => {
  const router = useRouter();
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [historyOn, setHistoryOn] = useState(false);
  const [history, setHistory] = useState<Entry[]>([]);
  const [sharing, setSharing] = useState<'idle' | 'confirm' | 'busy'>('idle');
  const [shared, setShared] = useState<{ url: string; expiresAt: Date } | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
     
    setHistoryOn(localStorage.getItem(HISTORY_ON) === '1');
    setHistory(readHistory());
  }, []);

  // local history is opt-in, small documents only, and never on its own for big data
  useEffect(() => {
    if (!historyOn || !s.parsed?.ok || !s.text.trim() || s.text.length > MAX_HISTORY_DOC) return;
    const t = setTimeout(() => {
      const prev = readHistory().filter((e) => e.text !== s.text);
      const next = [{ at: Date.now(), text: s.text, size: s.text.length }, ...prev].slice(0, 10);
      try {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
        setHistory(next);
      } catch {
        /* storage full: skip */
      }
    }, 3000);
    return () => clearTimeout(t);
  }, [historyOn, s.text, s.parsed?.ok]);

  const toggleHistory = (on: boolean) => {
    setHistoryOn(on);
    localStorage.setItem(HISTORY_ON, on ? '1' : '0');
    if (!on) {
      localStorage.removeItem(HISTORY_KEY);
      setHistory([]);
      toast.info('History turned off and cleared');
    }
  };

  const paste = async () => {
    try {
      const t = await navigator.clipboard.readText();
      if (!t) return toast.info('The clipboard is empty.');
      s.setText(t);
    } catch {
      toast.error('The browser blocked reading the clipboard. Click in the editor and press Ctrl+V.');
    }
  };

  const fetchUrl = async () => {
    setError('');
    let u: URL;
    try {
      u = new URL(url.trim());
      if (!/^https?:$/.test(u.protocol)) throw new Error();
    } catch {
      setError('Enter a full http(s) address.');
      return;
    }
    setLoading(true);
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 20_000);
      // no cookies or credentials are sent; the site must allow cross-origin reads (CORS)
      const res = await fetch(u.toString(), { signal: ctrl.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`The server answered ${res.status} ${res.statusText}.`);
      const len = Number(res.headers.get('content-length') || 0);
      if (len > 100 * 1024 * 1024) throw new Error('This file is larger than 100 MB.');
      s.setText(await res.text());
    } catch (e) {
      const m = errMsg(e);
      setError(m === 'Failed to fetch' || /NetworkError|Load failed/i.test(m) ? 'The site does not allow other pages to read it (CORS), or it is offline. Download the file and open it here instead.' : m.includes('abort') ? 'The download took too long.' : m);
    } finally {
      setLoading(false);
    }
  };

  const save = (kind: 'pretty' | 'min' | 'json5' | 'jsonl') =>
    s.job('Preparing download', async () => {
      if (!s.parsed?.ok || s.parsed.value === undefined) {
        download(s.text, 'document.txt');
        return;
      }
      const v = s.parsed.value;
      if (kind === 'jsonl') {
        if (!Array.isArray(v)) throw new Error('JSON Lines needs a list at the top.');
        return download(await run('toJsonl', [v]), 'document.jsonl', 'application/x-ndjson');
      }
      const out = await run('stringify', [v, kind === 'min' ? { indent: 0 } : kind === 'json5' ? { ...stringifyOptions(s.fmt), json5: true, indent: s.fmt.indent || 2 } : stringifyOptions(s.fmt.indent === 0 ? { ...s.fmt, indent: 2 } : s.fmt)]);
      download(out, kind === 'json5' ? 'document.json5' : kind === 'min' ? 'document.min.json' : 'document.json', 'application/json');
    });

  const print = () => {
    const w = window.open('', '_blank', 'noopener=no');
    if (!w) return toast.error('The browser blocked the print window.');
    const pre = w.document.createElement('pre');
    pre.textContent = s.text; // text, never HTML
    pre.style.cssText = 'font: 11px/1.45 ui-monospace, Menlo, monospace; white-space: pre-wrap; word-break: break-all;';
    w.document.title = 'JSON document';
    w.document.body.appendChild(pre);
    w.focus();
    w.print();
  };

  const sensitiveCount = () => {
    if (!s.parsed?.ok || s.parsed.value === undefined) return 0;
    return maskSensitive(s.parsed.value, SENSITIVE_KEYS, ['email', 'card', 'jwt'], 'full').count;
  };

  const share = async () => {
    setSharing('busy');
    setError('');
    try {
      const { uploadFileAndLog, getDeviceId } = await import('@/tools/file-share/schema');
      const file = new File([s.text], 'document.json', { type: 'application/json' });
      const r = await uploadFileAndLog(file, getDeviceId());
      setShared({ url: r.url, expiresAt: r.expiresAt });
      setSharing('idle');
    } catch (e) {
      setError(`Sharing failed: ${errMsg(e)}`);
      setSharing('idle');
    }
  };

  const send = async (t: (typeof SEND)[number]) => {
    try {
      if (s.text.length > HANDOFF_MAX_TEXT) throw new Error('This document is too large to send. Download it and open the file in the other tool.');
      router.push(await sendHandoff({ from: 'json-formatter', to: t.id, colors: [], text: s.text, textName: 'document.json' }));
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const nSensitive = sharing === 'confirm' ? sensitiveCount() : 0;

  return (
    <>
      <PanelSection title="Open">
        <Row>
          <button type="button" className={smallButton} onClick={onPickFile}>
            <Upload className="w-4 h-4" /> File
          </button>
          <button type="button" className={smallButton} onClick={() => void paste()}>
            <ClipboardPaste className="w-4 h-4" /> Paste
          </button>
        </Row>
        <p className="mt-2 text-[12.5px] text-gray-500 dark:text-gray-400">Or drop a file on the editor. JSON, JSON5, JSONC and JSON Lines open directly; YAML, XML, CSV, Excel and others are converted.</p>
        <div className="mt-3 flex gap-2">
          <TextField id="url-import" label="Address of a JSON file" value={url} onChange={setUrl} placeholder="https://…/data.json" onEnter={() => void fetchUrl()} />
          <button type="button" className={smallButton} disabled={!url.trim() || loading} onClick={() => void fetchUrl()} aria-label="Load from address">
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />}
          </button>
        </div>
        <p className="mt-1.5 text-[12px] text-gray-500 dark:text-gray-400">Loaded by your browser without cookies. Works for sites that allow it (CORS).</p>
      </PanelSection>

      <PanelSection title="Examples">
        <div className="flex flex-wrap gap-1.5">
          {SAMPLES.map((x) => (
            <button key={x.name} type="button" onClick={() => s.setText(x.text)} className="rounded-full border border-gray-200 dark:border-white/15 px-3 py-1 text-[12.5px] hover:border-gray-900 dark:hover:border-white">
              {x.name}
            </button>
          ))}
        </div>
      </PanelSection>

      <PanelSection title="Save">
        <Row>
          <button type="button" className={smallButton} disabled={!s.text} onClick={() => void save('pretty')}>
            <Download className="w-4 h-4" /> JSON
          </button>
          <button type="button" className={smallButton} disabled={!s.parsed?.ok} onClick={() => void save('min')}>
            Minified
          </button>
          <button type="button" className={smallButton} disabled={!s.parsed?.ok} onClick={() => void save('json5')}>
            JSON5
          </button>
          <button type="button" className={smallButton} disabled={!s.parsed?.ok || !Array.isArray(s.parsed?.value)} onClick={() => void save('jsonl')}>
            JSONL
          </button>
          <button type="button" className={smallButton} disabled={!s.text} onClick={() => void copyText(s.text)}>
            Copy
          </button>
          <button type="button" className={smallButton} disabled={!s.text} onClick={print}>
            <Printer className="w-4 h-4" /> Print
          </button>
        </Row>
      </PanelSection>

      <PanelSection title="Open in another tool" hint="Passed inside this browser; nothing is uploaded.">
        <div className="space-y-1.5">
          {SEND.map((t) => (
            <button key={t.id} type="button" disabled={!s.parsed?.ok} onClick={() => void send(t)} className="w-full flex items-center gap-3 rounded-xl border border-gray-200 dark:border-white/10 px-3 py-2.5 text-left transition-colors hover:border-gray-900 dark:hover:border-white disabled:opacity-50">
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-semibold text-ft-ink dark:text-white">{t.name}</span>
                <span className="block truncate text-[12.5px] text-gray-500 dark:text-gray-400">{t.what}</span>
              </span>
              <ArrowUpRight className="w-4 h-4 text-gray-400" />
            </button>
          ))}
        </div>
      </PanelSection>

      <PanelSection title="Share a link" hint="Optional. Uploads a copy to the Temporary File Share for 48 hours.">
        {sharing === 'confirm' ? (
          <div className="space-y-2">
            <Note tone="warn">
              Anyone with the link can download this document for 48 hours. Do not share passwords, tokens, personal or customer data.
              {nSensitive > 0 && ` This document seems to contain ${nSensitive} sensitive ${nSensitive === 1 ? 'value' : 'values'} (passwords, tokens, e-mails or card numbers): mask them first in Transform → Mask.`}
            </Note>
            <Row>
              <button type="button" className={cn(smallButton, 'border-red-300 text-red-700 dark:text-red-300')} onClick={() => void share()}>
                Upload and get link
              </button>
              <button type="button" className={smallButton} onClick={() => setSharing('idle')}>
                Cancel
              </button>
            </Row>
          </div>
        ) : (
          <button type="button" className={smallButton} disabled={!s.text.trim() || sharing === 'busy'} onClick={() => setSharing('confirm')}>
            {sharing === 'busy' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Share2 className="w-4 h-4" />} Share…
          </button>
        )}
        {shared && (
          <div className="mt-2 space-y-1.5">
            <p className="text-[12.5px] break-all font-mono">{shared.url}</p>
            <Row>
              <button type="button" className={smallButton} onClick={() => void copyText(shared.url, 'Link copied')}>
                Copy link
              </button>
              <span className="text-[12px] text-gray-500">until {new Date(shared.expiresAt).toLocaleString()}</span>
            </Row>
          </div>
        )}
      </PanelSection>

      <PanelSection title="Recent documents" hint="Off by default. When on, the last 10 small valid documents are kept in this browser only.">
        <Toggle label="Keep recent documents" checked={historyOn} onChange={toggleHistory} />
        {historyOn && history.length > 0 && (
          <ul className="mt-2 space-y-1">
            {history.map((h) => (
              <li key={h.at}>
                <button type="button" onClick={() => s.setText(h.text)} className="w-full text-left rounded-lg px-2 py-1.5 text-[12.5px] hover:bg-ft-mist dark:hover:bg-white/5">
                  <span className="block font-mono truncate">{h.text.replace(/\s+/g, ' ').slice(0, 60)}</span>
                  <span className="text-gray-400">{new Date(h.at).toLocaleString()}</span>
                </button>
              </li>
            ))}
            <li>
              <button
                type="button"
                className={cn(smallButton, 'mt-1')}
                onClick={() => {
                  localStorage.removeItem(HISTORY_KEY);
                  setHistory([]);
                }}
              >
                <Trash2 className="w-4 h-4" /> Clear
              </button>
            </li>
          </ul>
        )}
      </PanelSection>
      {error && (
        <div className="pb-4">
          <Note tone="error">{error}</Note>
        </div>
      )}
    </>
  );
};
