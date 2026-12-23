'use client';

/* Encode and decode: Base64, URL, Unicode, hex, binary, UTF-8 inspection, JWT (not verified), compression. */
import React, { useEffect, useRef, useState } from 'react';
import { Binary } from 'lucide-react';
import { PanelSection } from '@/components/tools/Editor';
import { Choice, Note } from '@/components/tools/PanelControls';
import { CODECS, inspectUtf8, type Codec } from '@/lib/devdata/text/encode';
import { TwoPane, type PaneOutput } from '../ui/TwoPane';
import { Select, errMsg } from '../ui/bits';

export default function EncodeTool() {
  const [input, setInput] = useState('');
  const [codec, setCodec] = useState<Codec>('base64');
  const [dir, setDir] = useState<'encode' | 'decode'>('encode');
  const [out, setOut] = useState<PaneOutput>({ title: 'Encoded' });
  const info = CODECS.find((c) => c.id === codec)!;
  const direction = info.decodeOnly ? 'decode' : dir;
  const seq = useRef(0);

  useEffect(() => {
    const n = ++seq.current;
    if (!input) {
      setOut({ title: direction === 'encode' ? 'Encoded' : 'Decoded', text: '' });
      return;
    }
    const t = setTimeout(async () => {
      try {
        const { encodeWith, decodeWith } = await import('@/lib/devdata/text/encode');
        if (codec === 'utf8') {
          const rows = inspectUtf8(input);
          if (n !== seq.current) return;
          setOut({
            title: `${[...input].length.toLocaleString()} characters · ${new TextEncoder().encode(input).length.toLocaleString()} UTF-8 bytes`,
            text: await decodeWith(input, 'utf8'),
            node: (
              <div className="absolute inset-0 overflow-auto">
                <table className="w-full text-[13px]">
                  <thead className="sticky top-0 bg-white dark:bg-[#0b0b0b] text-left text-gray-500">
                    <tr>
                      <th className="px-3 py-1.5">Char</th>
                      <th className="px-3 py-1.5">Code point</th>
                      <th className="px-3 py-1.5">UTF-8 bytes</th>
                      <th className="px-3 py-1.5">Kind</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, i) => (
                      <tr key={i} className={r.name || /format|control/.test(r.category) ? 'bg-amber-50 dark:bg-amber-500/10' : 'border-t border-gray-100 dark:border-white/5'}>
                        <td className="px-3 py-1 font-mono text-[15px]">{r.char}</td>
                        <td className="px-3 py-1 font-mono">U+{r.codePoint}</td>
                        <td className="px-3 py-1 font-mono">{r.bytes}</td>
                        <td className="px-3 py-1">
                          {r.category}
                          {r.name ? ` · ${r.name}` : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {rows.length >= 5000 && <p className="p-3 text-[12.5px] text-gray-500">First 5,000 characters shown.</p>}
              </div>
            ),
          });
          return;
        }
        const text = direction === 'encode' ? await encodeWith(input, codec) : await decodeWith(input, codec);
        if (n === seq.current) setOut({ title: `${direction === 'encode' ? 'Encoded' : 'Decoded'} · ${info.name}`, text, language: codec === 'jwt' ? 'javascript' : 'plaintext', filename: codec === 'jwt' ? 'jwt.txt' : 'output.txt' });
      } catch (e) {
        if (n === seq.current) setOut({ title: info.name, error: errMsg(e), text: '' });
      }
    }, 120);
    return () => clearTimeout(t);
  }, [input, codec, direction, info.name]);

  const tabs = [
    {
      id: 'encode',
      label: 'Encode',
      icon: Binary,
      content: (
        <>
          <PanelSection>
            <Select id="enc-codec" label="Encoding" value={codec} onChange={setCodec} options={CODECS.map((c) => ({ value: c.id, label: c.name }))} />
            <p className="mt-2 text-[13px] text-gray-600 dark:text-gray-300">{info.hint}</p>
            {!info.decodeOnly && (
              <Choice
                value={dir}
                onChange={(v) => setDir(v as typeof dir)}
                options={[
                  { value: 'encode', label: 'Encode' },
                  { value: 'decode', label: 'Decode' },
                ]}
              />
            )}
          </PanelSection>
          {codec === 'jwt' && (
            <PanelSection>
              <Note tone="warn">Decoding shows what a token claims; it does not check the signature. Never trust a decoded token without verifying it on your server.</Note>
            </PanelSection>
          )}
          <PanelSection>
            <Note>
              Text is treated as UTF-8. For files and images, use the{' '}
              <a className="text-ft-purple dark:text-ft-violet hover:underline" href="/base64-encoder/">
                Base64 tool
              </a>
              ; for compression levels and file sizes, the{' '}
              <a className="text-ft-purple dark:text-ft-violet hover:underline" href="/compression-tool/">
                Compression tool
              </a>
              .
            </Note>
          </PanelSection>
        </>
      ),
    },
  ];

  return <TwoPane tabs={tabs} input={input} onInput={setInput} inLang="plaintext" output={out} placeholder={direction === 'encode' ? 'Type or paste text to encode…' : 'Paste encoded text…'} footer={`${input.length.toLocaleString()} characters in`} />;
}
