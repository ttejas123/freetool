'use client';

import { useMemo, useRef, useState } from 'react';
import { ArrowDownUp, FileText, KeyRound, Settings2, X } from 'lucide-react';
import { SEOHelmet } from '../../components/SEOHelmet';
import { Editor, PanelSection, ToolbarSegment } from '@/components/tools/Editor';
import { Switch } from '@/components/tools/Studio';
import {
  ChoiceTile,
  CopyAction,
  DownloadAction,
  Page,
  PageOutput,
  PageSection,
  PageTextarea,
  StatTile,
  TextInputButtons,
  ToggleRow,
  pageAction,
  saveText,
  usePageAspect,
} from '@/components/tools/TextKit';
import { useFilePaste } from '@/hooks/useFilePaste';
import { cn } from '@/lib/utils';
import { asText, base64ToBytes, bytesToBase64, formatBytes, looksLikeBase64, parseJwt, prettyJson, sniff, textToBase64, type Variant } from './utils';

/*
 * Base64 in the Canva-style editor:
 *   panels Options / Details / JWT on the left,
 *   a page in the middle (your text or file on top, the result under it, with a preview for images),
 *   Auto / Encode / Decode and Paste / Upload / Clear in the top bar, Download and Copy on the right.
 */

type Mode = 'auto' | 'encode' | 'decode';
type FileIn = { name: string; type: string; bytes: Uint8Array };

const VARIANTS: { id: Variant; title: string; hint: string }[] = [
  { id: 'standard', title: 'Standard', hint: 'A–Z a–z 0–9 + /' },
  { id: 'url', title: 'URL-safe', hint: '- and _ , no =' },
  { id: 'mime', title: 'Email (MIME)', hint: 'Lines of 76' },
];

const SAMPLE = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkZyZWVUb29sIiwiaWF0IjoxNzAwMDAwMDAwLCJleHAiOjE5MDAwMDAwMDB9.c2lnbmF0dXJl';

const toDataUrl = (b64: string, mime: string) => `data:${mime};base64,${b64.replace(/\s+/g, '')}`;

export default function Base64Encoder() {
  const [input, setInput] = useState('');
  const [file, setFile] = useState<FileIn | null>(null);
  const [mode, setMode] = useState<Mode>('auto');
  const [variant, setVariant] = useState<Variant>('standard');
  const [dataUrl, setDataUrl] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const aspect = usePageAspect();

  const readFile = async (f: File) => {
    setFile({ name: f.name, type: f.type || 'application/octet-stream', bytes: new Uint8Array(await f.arrayBuffer()) });
    setInput('');
    if (mode === 'decode') setMode('auto');
  };
  useFilePaste((files) => files[0] && readFile(files[0]));

  const jwt = useMemo(() => (file ? null : parseJwt(input)), [input, file]);

  const result = useMemo(() => {
    if (file) {
      const b64 = bytesToBase64(file.bytes, variant);
      return { dir: 'encode' as const, text: dataUrl ? toDataUrl(b64, file.type) : b64, inBytes: file.bytes.length };
    }
    if (!input) return null;
    const decode = mode === 'decode' || (mode === 'auto' && (!!jwt || looksLikeBase64(input)));
    if (!decode) {
      const b64 = textToBase64(input, variant);
      return { dir: 'encode' as const, text: dataUrl ? toDataUrl(b64, 'text/plain;charset=utf-8') : b64, inBytes: new TextEncoder().encode(input).length };
    }
    try {
      if (jwt) {
        const text = JSON.stringify(jwt.payload, null, 2);
        return { dir: 'decode' as const, text, inBytes: input.length, jwt: true };
      }
      const bytes = base64ToBytes(input);
      const kind = sniff(bytes);
      const text = kind && kind.mime !== 'image/svg+xml' ? null : asText(bytes);
      return {
        dir: 'decode' as const,
        bytes,
        kind,
        text: text != null ? (prettyJson(text) ?? text) : '',
        binary: text == null,
        inBytes: input.length,
      };
    } catch {
      return { dir: 'decode' as const, text: '', error: 'This is not valid Base64. Check for missing or extra characters.', inBytes: input.length };
    }
  }, [input, file, mode, variant, dataUrl, jwt]);

  const outBytes = result ? (result.dir === 'decode' && 'bytes' in result && result.bytes ? result.bytes.length : result.text.length) : 0;
  const preview =
    result && result.dir === 'decode' && 'kind' in result && result.kind && result.bytes && result.kind.mime.startsWith('image/')
      ? toDataUrl(bytesToBase64(result.bytes), result.kind.mime)
      : file && file.type.startsWith('image/')
        ? toDataUrl(bytesToBase64(file.bytes), file.type)
        : null;

  const download = () => {
    if (!result) return;
    if (result.dir === 'decode' && 'bytes' in result && result.bytes && result.binary) {
      const kind = result.kind;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([result.bytes.slice().buffer], { type: kind?.mime ?? 'application/octet-stream' }));
      a.download = `decoded.${kind?.ext ?? 'bin'}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      return;
    }
    saveText(result.text, result.dir === 'encode' ? `${file?.name ?? 'text'}.b64.txt` : 'decoded.txt');
  };

  const swap = () => {
    if (!result || result.error || !result.text) return;
    setFile(null);
    setInput(result.text);
    setMode('auto');
  };

  /* ---------- panels ---------- */

  const optionsPanel = (
    <>
      <PanelSection title="Base64 style" hint="Used when encoding">
        <div className="grid grid-cols-1 gap-2">
          {VARIANTS.map((v) => (
            <ChoiceTile key={v.id} selected={variant === v.id} onClick={() => setVariant(v.id)} title={v.title} hint={v.hint} />
          ))}
        </div>
      </PanelSection>
      <PanelSection>
        <ToggleRow title="Make a data URL" hint="data:…;base64, ready for HTML and CSS">
          <Switch checked={dataUrl} onChange={() => setDataUrl(!dataUrl)} label="Make a data URL" />
        </ToggleRow>
      </PanelSection>
    </>
  );

  const kindLabel = file
    ? (sniff(file.bytes)?.label ?? file.type)
    : result?.dir === 'decode'
      ? jwt
        ? 'JSON Web Token'
        : 'kind' in result && result.kind
          ? result.kind.label
          : 'binary' in result && result.binary
            ? 'Binary file'
            : 'Text'
      : 'Text';

  const detailsPanel = (
    <PanelSection>
      <div className="grid grid-cols-2 gap-2">
        <StatTile label="Doing" value={result ? (result.dir === 'encode' ? 'Encode' : 'Decode') : '—'} />
        <StatTile label="Found" value={result ? kindLabel : '—'} />
        <StatTile label="In" value={result ? formatBytes(result.inBytes) : '—'} />
        <StatTile label="Out" value={result ? formatBytes(outBytes) : '—'} />
      </div>
      {result && result.dir === 'encode' && result.inBytes > 0 && (
        <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">Base64 is about a third bigger than the original ({Math.round((outBytes / result.inBytes - 1) * 100)}% here).</p>
      )}
    </PanelSection>
  );

  const fmtDate = (d?: Date) => (d ? d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—');
  const jwtPanel = jwt ? (
    <>
      <PanelSection>
        <div className={cn('rounded-xl px-4 py-3 text-sm font-medium', jwt.expired ? 'bg-ft-pink text-[#9d174d]' : 'bg-ft-lime text-[#2f5d12]')}>
          {jwt.expires ? (jwt.expired ? `Expired on ${fmtDate(jwt.expires)}` : `Valid until ${fmtDate(jwt.expires)}`) : 'No expiry date'}
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <StatTile label="Signed with" value={String(jwt.header.alg)} />
          <StatTile label="Issued" value={jwt.issued ? jwt.issued.toLocaleDateString() : '—'} />
        </div>
      </PanelSection>
      <PanelSection title="Header">
        <pre className="rounded-xl bg-[#23222a] p-4 text-[12px] leading-relaxed text-white/90 overflow-auto">{JSON.stringify(jwt.header, null, 2)}</pre>
      </PanelSection>
      <PanelSection title="Payload">
        <pre className="rounded-xl bg-[#23222a] p-4 text-[12px] leading-relaxed text-white/90 overflow-auto max-h-64">{JSON.stringify(jwt.payload, null, 2)}</pre>
        <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">The signature is not checked. Never paste live tokens you do not trust this page with; nothing is sent anywhere.</p>
      </PanelSection>
    </>
  ) : (
    <PanelSection>
      <p className="text-sm text-gray-500 dark:text-gray-400">Paste a token like eyJhbGci… to see who it is for and when it expires.</p>
    </PanelSection>
  );

  /* ---------- page ---------- */

  const outLabel = !result ? 'Result' : result.dir === 'encode' ? (dataUrl ? 'Data URL' : 'Base64') : jwt ? 'Token payload' : 'Decoded';

  const page = (
    <Page onFile={readFile}>
      <PageSection
        label={file ? 'File' : 'Your text or Base64'}
        htmlFor="b64-input"
        action={
          result && !result.error && result.text ? (
            <button type="button" className={pageAction} onClick={swap}>
              Use result here
            </button>
          ) : undefined
        }
      >
        {file ? (
          <div className="flex items-center gap-3 rounded-xl bg-ft-mist dark:bg-white/5 p-3">
            <span className="w-10 h-10 rounded-lg bg-[#232323] text-ft-lime grid place-items-center">
              <FileText className="w-5 h-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-ft-ink dark:text-white">{file.name}</span>
              <span className="block text-xs text-gray-500">{formatBytes(file.bytes.length)}</span>
            </span>
            <button type="button" onClick={() => setFile(null)} aria-label="Remove file" className="w-8 h-8 rounded-full grid place-items-center text-gray-500 hover:bg-white dark:hover:bg-white/10">
              <X className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <PageTextarea id="b64-input" ref={boxRef} value={input} onChange={setInput} mono={looksLikeBase64(input)} placeholder="Type text to encode, or paste Base64 or a token to decode. You can also drop any file here." />
        )}
        {note && <p className="pt-1 text-sm text-gray-500">{note}</p>}
      </PageSection>
      <PageSection label={outLabel} accent tint divider>
        {preview ? (
          <div className="flex-1 min-h-0 flex gap-4">
            <img src={preview} alt="Preview" className="max-h-full max-w-[45%] object-contain rounded-lg ring-1 ring-black/5 bg-[conic-gradient(#eee_25%,#fff_0_50%,#eee_0_75%,#fff_0)] bg-[length:16px_16px]" />
            {result?.dir === 'encode' && <PageOutput value={result.text} mono />}
          </div>
        ) : result && 'binary' in result && result.binary ? (
          <p className="text-[15px] text-gray-600 dark:text-gray-300">{kindLabel} · {formatBytes(outBytes)}. Press Download to save it.</p>
        ) : (
          <PageOutput value={result?.text ?? ''} error={result && 'error' in result ? result.error : null} mono={result?.dir === 'encode' || !!jwt} placeholder="The result shows here as you type." />
        )}
      </PageSection>
    </Page>
  );

  return (
    <div className="w-full">
      <SEOHelmet
        title="Base64 Encode and Decode — Text, Files, Images and JWT"
        description="Encode text or any file to Base64 or a data URL, decode Base64 back to text, images and files, and read JWT tokens. Standard, URL-safe and MIME. Runs in your browser."
      />
      <Editor
        tabs={[
          { id: 'options', label: 'Options', icon: Settings2, content: optionsPanel },
          { id: 'details', label: 'Details', icon: ArrowDownUp, content: detailsPanel },
          { id: 'jwt', label: 'JWT', icon: KeyRound, content: jwtPanel },
        ]}
        defaultTab={jwt ? 'jwt' : undefined}
        aspect={aspect}
        toolbar={
          <>
            <ToolbarSegment
              label="Mode"
              value={mode}
              onChange={setMode}
              options={[
                { value: 'auto', label: 'Auto' },
                { value: 'encode', label: 'Encode' },
                { value: 'decode', label: 'Decode' },
              ]}
            />
            <TextInputButtons
              value={input || (file ? file.name : '')}
              onChange={(v) => {
                setFile(null);
                setInput(v);
              }}
              sample={SAMPLE}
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
            <DownloadAction onClick={download} disabled={!result || !!(result && 'error' in result && result.error)} />
            <CopyAction text={result && !('binary' in result && result.binary) ? result.text : ''} />
          </>
        }
        canvas={page}
        footer={result ? `${kindLabel} · ${formatBytes(result.inBytes)} in · ${formatBytes(outBytes)} out` : 'Auto mode encodes plain text and decodes Base64 for you'}
      />
    </div>
  );
}
