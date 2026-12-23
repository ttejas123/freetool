'use client';

/*
 * Shell for the text tools (XML, YAML, code formatter, escape, encode): input editor on the
 * left, output on the right, panels in the site's editor frame. Fills the stage like the
 * JSON studio, so long documents get the whole screen.
 */
import React, { useRef, useState } from 'react';
import { ArrowLeftRight, Columns2, Copy, Download, PanelLeft, PanelRight, Upload, WrapText } from 'lucide-react';
import { Editor, toolbarSecondary, type EditorTab } from '@/components/tools/Editor';
import { cn } from '@/lib/utils';
import { CodeEditor, type EditorHandle, type Marker } from './CodeEditor';
import { copyText, download } from './bits';

export interface PaneOutput {
  title: string;
  text?: string;
  language?: string;
  node?: React.ReactNode;
  filename?: string;
  error?: string | null;
  notes?: string[];
}

export const TwoPane = ({
  tabs,
  defaultTab,
  input,
  onInput,
  inLang,
  markers,
  output,
  toolbar,
  footer,
  accept,
  editorRef,
  placeholder,
  onRun,
  canSwap = true,
}: {
  tabs: EditorTab[];
  defaultTab?: string;
  input: string;
  onInput: (t: string) => void;
  inLang: string;
  markers?: Marker[];
  output: PaneOutput;
  toolbar?: React.ReactNode;
  footer?: React.ReactNode;
  accept?: string;
  editorRef?: React.RefObject<EditorHandle | null>;
  placeholder?: string;
  onRun?: () => void;
  canSwap?: boolean;
}) => {
  const [layout, setLayout] = useState<'split' | 'editor' | 'view'>('split');
  const [wrap, setWrap] = useState(false);
  const [drag, setDrag] = useState(false);
  const own = useRef<EditorHandle>(null);
  const ref = editorRef ?? own;
  const file = useRef<HTMLInputElement>(null);
  const tb = cn(toolbarSecondary, 'h-9 px-2.5');

  const setText = (t: string) => (ref.current ? ref.current.setText(t) : onInput(t));

  return (
    <Editor
      rail="top"
      fill
      hints="info"
      aspect={1}
      tabs={tabs}
      defaultTab={defaultTab}
      toolbar={
        <>
          {toolbar}
          <button type="button" className={tb} onClick={() => file.current?.click()} aria-label="Open a file" title="Open a file">
            <Upload className="w-4 h-4" />
          </button>
          <button type="button" className={cn(tb, wrap && 'border-ft-purple text-ft-purple')} aria-pressed={wrap} onClick={() => setWrap(!wrap)} aria-label="Wrap long lines" title="Wrap long lines">
            <WrapText className="w-4 h-4" />
          </button>
          <span className="hidden md:inline-flex rounded-xl bg-ft-mist dark:bg-white/5 p-1" role="group" aria-label="Layout">
            {(
              [
                ['editor', PanelLeft, 'Input only'],
                ['split', Columns2, 'Input and output'],
                ['view', PanelRight, 'Output only'],
              ] as const
            ).map(([id, I, label]) => (
              <button key={id} type="button" aria-pressed={layout === id} aria-label={label} title={label} onClick={() => setLayout(id)} className={cn('h-8 w-9 grid place-items-center rounded-lg', layout === id ? 'bg-white dark:bg-white/15 ring-1 ring-gray-200 dark:ring-white/10' : 'text-gray-500')}>
                <I className="w-4 h-4" />
              </button>
            ))}
          </span>
        </>
      }
      actions={
        <>
          {canSwap && (
            <button type="button" className={tb} disabled={output.text === undefined || !!output.error} onClick={() => output.text !== undefined && setText(output.text)} title="Use the output as the input">
              <ArrowLeftRight className="w-4 h-4" />
              <span className="hidden xl:inline">Use as input</span>
            </button>
          )}
          <button type="button" className={tb} disabled={!output.text || !!output.error} onClick={() => void copyText(output.text ?? '')}>
            <Copy className="w-4 h-4" />
            <span className="hidden sm:inline">Copy</span>
          </button>
          <button type="button" className={tb} disabled={!output.text || !!output.error} onClick={() => download(output.text ?? '', output.filename ?? 'output.txt')} aria-label="Download">
            <Download className="w-4 h-4" />
          </button>
        </>
      }
      footer={footer}
      canvas={
        <div
          className="absolute inset-0 flex flex-col md:flex-row"
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('Files')) {
              e.preventDefault();
              setDrag(true);
            }
          }}
          onDragLeave={(e) => e.currentTarget === e.target && setDrag(false)}
          onDrop={(e) => {
            setDrag(false);
            const f = e.dataTransfer.files[0];
            if (f) {
              e.preventDefault();
              void f.text().then(setText);
            }
          }}
        >
          <input
            ref={file}
            type="file"
            accept={accept}
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void f.text().then(setText);
              e.target.value = '';
            }}
          />
          {layout !== 'view' && (
            <section aria-label="Input" className="relative flex-1 min-h-[45%] md:min-h-0 min-w-0 border-b md:border-b-0 md:border-r border-gray-100 dark:border-white/10">
              <CodeEditor ref={ref} value={input} onChange={onInput} language={inLang} markers={markers} wrap={wrap} ariaLabel="Input" placeholder={placeholder} onRun={onRun} />
            </section>
          )}
          {layout !== 'editor' && (
            <section aria-label="Output" className="relative flex-1 min-h-[50%] md:min-h-0 min-w-0 flex flex-col">
              <div className="px-3 py-2 border-b border-gray-100 dark:border-white/10 text-[13px] font-semibold text-ft-ink dark:text-white truncate">{output.title}</div>
              {output.error && <p className="px-3 py-2 text-[13px] bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300" role="alert">{output.error}</p>}
              {output.notes && output.notes.length > 0 && (
                <ul className="px-3 py-2 border-b border-gray-100 dark:border-white/10 bg-amber-50/60 dark:bg-amber-500/5 text-[12.5px] text-gray-700 dark:text-gray-300 space-y-0.5">
                  {output.notes.map((n, i) => (
                    <li key={i}>• {n}</li>
                  ))}
                </ul>
              )}
              <div className="relative flex-1 min-h-0">{output.node ?? <CodeEditor value={output.text ?? ''} language={output.language ?? 'plaintext'} readOnly wrap={wrap} ariaLabel={output.title} />}</div>
            </section>
          )}
          {drag && <div className="pointer-events-none absolute inset-2 z-20 grid place-items-center rounded-xl border-2 border-dashed border-ft-purple bg-ft-lilac/70 dark:bg-ft-purple/20 text-[15px] font-semibold text-ft-purple">Drop to open</div>}
        </div>
      }
    />
  );
};
