'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, FileText, KeyRound, ListChecks, ShieldCheck, X } from 'lucide-react';
import { SEOHelmet } from '../../components/SEOHelmet';
import { Editor, PanelSection, ToolbarSegment } from '@/components/tools/Editor';
import { Switch, fieldClass } from '@/components/tools/Studio';
import { ChoiceTile, CopyAction, DownloadAction, Page, PageSection, PageTextarea, TextInputButtons, ToggleRow, saveText, usePageAspect } from '@/components/tools/TextKit';
import { useFilePaste } from '@/hooks/useFilePaste';
import { cn } from '@/lib/utils';
import { digest, formatDigest, hmac, type Algo, type Format, type HmacAlgo } from './utils';

/*
 * Hashes in the Canva-style editor:
 *   panels Hashes / Secret key / Verify on the left,
 *   a page in the middle (text or file on top, every hash under it with its own Copy),
 *   hex / HEX / Base64 and Paste / Upload / Clear in the top bar, Download checksums and Copy all on the right.
 */

const ALGOS: { id: Algo; name: string; hint: string }[] = [
  { id: 'md5', name: 'MD5', hint: 'Quick checks, not safe' },
  { id: 'sha1', name: 'SHA-1', hint: 'Old, not safe' },
  { id: 'sha256', name: 'SHA-256', hint: 'The usual choice' },
  { id: 'sha384', name: 'SHA-384', hint: 'Stronger' },
  { id: 'sha512', name: 'SHA-512', hint: 'Strongest' },
  { id: 'crc32', name: 'CRC-32', hint: 'Zip and file checks' },
];
const NAME = Object.fromEntries(ALGOS.map((a) => [a.id, a.name])) as Record<Algo, string>;
const HMACS: HmacAlgo[] = ['sha1', 'sha256', 'sha384', 'sha512'];

type FileIn = { name: string; size: number; bytes: Uint8Array };
type Row = { id: string; name: string; value: string };

const fmtSize = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(2)} MB`);

const RowCopy = ({ value }: { value: string }) => {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setDone(true);
          setTimeout(() => setDone(false), 1400);
        } catch {
          /* blocked */
        }
      }}
      disabled={!value}
      aria-label="Copy"
      className="shrink-0 w-8 h-8 rounded-lg grid place-items-center text-gray-400 hover:text-ft-ink hover:bg-white dark:hover:bg-white/10 dark:hover:text-white disabled:opacity-30"
    >
      {done ? <Check className="w-4 h-4 text-ft-purple" /> : <Copy className="w-4 h-4" />}
    </button>
  );
};

export default function HashGenerator() {
  const [input, setInput] = useState('');
  const [file, setFile] = useState<FileIn | null>(null);
  const [show, setShow] = useState<Algo[]>(['md5', 'sha1', 'sha256', 'sha512']);
  const [format, setFormat] = useState<Format>('hex');
  const [useKey, setUseKey] = useState(false);
  const [secret, setSecret] = useState('');
  const [hmacAlgo, setHmacAlgo] = useState<HmacAlgo>('sha256');
  const [expected, setExpected] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const aspect = usePageAspect();

  const readFile = async (f: File) => {
    setFile({ name: f.name, size: f.size, bytes: new Uint8Array(await f.arrayBuffer()) });
  };
  useFilePaste((files) => files[0] && readFile(files[0]));

  const bytes = useMemo(() => (file ? file.bytes : new TextEncoder().encode(input)), [file, input]);
  const hasInput = !!file || input.length > 0;

  // hashes are worked out a moment after you stop typing
  useEffect(() => {
    let live = true;
    const t = setTimeout(async () => {
      if (!hasInput) {
        setRows([]);
        return;
      }
      setBusy(true);
      const list: Row[] = [];
      if (useKey && secret) list.push({ id: 'hmac', name: `HMAC-${NAME[hmacAlgo]}`, value: formatDigest(await hmac(hmacAlgo, bytes, secret), format) });
      for (const a of ALGOS) if (show.includes(a.id)) list.push({ id: a.id, name: a.name, value: formatDigest(await digest(a.id, bytes), format) });
      if (live) {
        setRows(list);
        setBusy(false);
      }
    }, 150);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [bytes, hasInput, show, format, useKey, secret, hmacAlgo]);

  // which hash matches the one you pasted (letter case and spaces do not matter)
  const exp = expected.trim().replace(/\s+/g, '');
  const match = exp ? rows.find((r) => r.value.toLowerCase() === exp.toLowerCase() || r.value === exp) : undefined;

  const all = rows.map((r) => `${r.name}: ${r.value}`).join('\n');
  const checksums = () => {
    const name = file?.name ?? 'text.txt';
    saveText(rows.map((r) => `${r.value}  ${name}  (${r.name})`).join('\n') + '\n', `${name}.checksums.txt`);
  };

  /* ---------- panels ---------- */

  const hashesPanel = (
    <PanelSection title="Show these" hint="SHA-256 is the safe, common choice.">
      <div className="grid grid-cols-2 gap-2">
        {ALGOS.map((a) => (
          <ChoiceTile
            key={a.id}
            selected={show.includes(a.id)}
            onClick={() => setShow((s) => (s.includes(a.id) ? (s.length > 1 ? s.filter((x) => x !== a.id) : s) : [...s, a.id]))}
            title={a.name}
            hint={a.hint}
          />
        ))}
      </div>
    </PanelSection>
  );

  const keyPanel = (
    <>
      <PanelSection>
        <ToggleRow title="Sign with a secret key" hint="HMAC, used to check webhooks and API calls">
          <Switch checked={useKey} onChange={() => setUseKey(!useKey)} label="Sign with a secret key" />
        </ToggleRow>
      </PanelSection>
      {useKey && (
        <>
          <PanelSection title="Secret key">
            <input value={secret} onChange={(e) => setSecret(e.target.value)} placeholder="Your secret" aria-label="Secret key" className={cn(fieldClass, 'font-mono')} autoComplete="off" spellCheck={false} />
          </PanelSection>
          <PanelSection title="Hash">
            <div className="grid grid-cols-2 gap-2">
              {HMACS.map((h) => (
                <ChoiceTile key={h} selected={hmacAlgo === h} onClick={() => setHmacAlgo(h)} title={NAME[h]} />
              ))}
            </div>
          </PanelSection>
        </>
      )}
    </>
  );

  const verifyPanel = (
    <PanelSection title="Paste the hash you expect" hint="From a download page or a teammate">
      <textarea
        value={expected}
        onChange={(e) => setExpected(e.target.value)}
        rows={3}
        placeholder="e.g. 9f86d081884c7d65…"
        aria-label="Expected hash"
        spellCheck={false}
        className={cn(fieldClass, 'h-auto py-3 font-mono text-sm resize-none')}
      />
      {exp && (
        <div className={cn('mt-3 rounded-xl px-4 py-3 text-sm font-medium', match ? 'bg-ft-lime text-[#2f5d12]' : 'bg-ft-pink text-[#9d174d]')}>
          {match ? `It matches ${match.name}. The file is the same.` : hasInput ? 'No match. The text or file is different, or try another hash type.' : 'Add the text or file to check.'}
        </div>
      )}
    </PanelSection>
  );

  /* ---------- page ---------- */

  const page = (
    <Page onFile={readFile}>
      <PageSection label={file ? 'File' : 'Your text'} htmlFor="hash-input" className="flex-[0.8]">
        {file ? (
          <div className="flex items-center gap-3 rounded-xl bg-ft-mist dark:bg-white/5 p-3">
            <span className="w-10 h-10 rounded-lg bg-[#232323] text-ft-lime grid place-items-center">
              <FileText className="w-5 h-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-ft-ink dark:text-white">{file.name}</span>
              <span className="block text-xs text-gray-500">{fmtSize(file.size)}</span>
            </span>
            <button type="button" onClick={() => setFile(null)} aria-label="Remove file" className="w-8 h-8 rounded-full grid place-items-center text-gray-500 hover:bg-white dark:hover:bg-white/10">
              <X className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <PageTextarea id="hash-input" ref={boxRef} value={input} onChange={setInput} placeholder="Type or paste text, or drop a file to hash it" />
        )}
        {note && <p className="pt-1 text-sm text-gray-500">{note}</p>}
      </PageSection>
      <PageSection label={busy ? 'Working…' : 'Hashes'} accent tint divider className="flex-[1.2]">
        <ul className="flex-1 min-h-0 overflow-auto space-y-1.5" aria-live="polite">
          {(rows.length ? rows : ALGOS.filter((a) => show.includes(a.id)).map((a) => ({ id: a.id, name: a.name, value: '' }))).map((r) => (
            <li
              key={r.id}
              className={cn(
                'flex items-center gap-3 rounded-xl px-3 py-2 transition-colors',
                match?.id === r.id ? 'bg-ft-lime/70 ring-2 ring-[#4caf50]/40' : 'bg-white/70 dark:bg-white/5',
              )}
            >
              <span className={cn('w-24 shrink-0 text-xs font-semibold', r.id === 'hmac' ? 'text-ft-purple dark:text-ft-violet' : 'text-gray-500 dark:text-gray-400')}>{r.name}</span>
              <span className={cn('flex-1 min-w-0 font-mono text-[12px] sm:text-[13px] break-all leading-snug', r.value ? 'text-ft-ink dark:text-white' : 'text-gray-300 dark:text-gray-600')}>
                {r.value || '—'}
              </span>
              <RowCopy value={r.value} />
            </li>
          ))}
        </ul>
      </PageSection>
    </Page>
  );

  return (
    <div className="w-full">
      <SEOHelmet
        title="Hash Generator — MD5, SHA-256, SHA-512, CRC-32 and HMAC"
        description="Hash text or files with MD5, SHA-1, SHA-256, SHA-384, SHA-512 and CRC-32, sign with HMAC, and check a download against its hash. Hex or Base64. Runs in your browser."
      />
      <Editor
        tabs={[
          { id: 'hashes', label: 'Hashes', icon: ListChecks, content: hashesPanel },
          { id: 'key', label: 'Secret key', icon: KeyRound, content: keyPanel },
          { id: 'verify', label: 'Verify', icon: ShieldCheck, content: verifyPanel },
        ]}
        aspect={aspect}
        toolbar={
          <>
            <ToolbarSegment
              label="Format"
              value={format}
              onChange={setFormat}
              options={[
                { value: 'hex', label: 'hex' },
                { value: 'HEX', label: 'HEX' },
                { value: 'base64', label: 'Base64' },
              ]}
            />
            <TextInputButtons
              value={input || (file ? file.name : '')}
              onChange={(v) => {
                setFile(null);
                setInput(v);
              }}
              sample="hello world"
              accept="*/*"
              onFile={readFile}
              focusRef={boxRef}
              onNote={(m) => {
                setNote(m);
                setTimeout(() => setNote(null), 2200);
              }}
            />
          </>
        }
        actions={
          <>
            <DownloadAction onClick={checksums} disabled={!rows.length} label="Checksums" />
            <CopyAction text={all} label="Copy all" />
          </>
        }
        canvas={page}
        footer={match ? `Matches ${match.name}` : file ? `${file.name} · ${fmtSize(file.size)}` : `${bytes.length.toLocaleString()} bytes · hashed on your device`}
      />
    </div>
  );
}
