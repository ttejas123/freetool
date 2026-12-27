'use client';

/*
 * The studio's code editor: Monaco (syntax colours, folding, find and replace, bracket matching,
 * multi-cursor, undo/redo, schema-driven autocomplete for JSON) with a plain textarea fallback
 * when Monaco cannot load (offline, blocked CDN) or the text is too large for it.
 * Changes made by tools (format, repair, tree edits) go through Monaco's edit stack, so Ctrl+Z
 * undoes them like typing.
 */
import React, { Suspense, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

const Monaco = React.lazy(() => import('@monaco-editor/react'));

export interface Marker {
  line: number;
  column: number;
  /** Characters to underline (default 1). */
  length?: number;
  message: string;
  severity: 'error' | 'warning' | 'info';
}

export interface EditorHandle {
  /** Replaces the text as one undoable step. */
  setText: (text: string) => void;
  undo: () => void;
  redo: () => void;
  focus: () => void;
  /** Selects a range and scrolls to it. */
  reveal: (offset: number, length?: number) => void;
  revealLine: (line: number, column?: number) => void;
  find: () => void;
  replace: () => void;
  foldAll: () => void;
  unfoldAll: () => void;
  /** Character offset of the cursor. */
  cursorOffset: () => number;
  isFallback: () => boolean;
}

/* Small structural types for the bits of Monaco we use (its types are not loaded until it is). */
type MModel = {
  getFullModelRange: () => unknown;
  pushEditOperations: (sel: unknown[], ops: { range: unknown; text: string }[], cb: () => null) => void;
  pushStackElement: () => void;
  getPositionAt: (o: number) => { lineNumber: number; column: number };
  getOffsetAt: (p: { lineNumber: number; column: number }) => number;
  getValue: () => string;
};
type MEditor = {
  getModel: () => MModel | null;
  trigger: (src: string, id: string, payload?: unknown) => void;
  focus: () => void;
  setSelection: (r: unknown) => void;
  revealRangeInCenter: (r: unknown) => void;
  revealLineInCenter: (l: number) => void;
  setPosition: (p: { lineNumber: number; column: number }) => void;
  getPosition: () => { lineNumber: number; column: number } | null;
  onDidChangeCursorPosition: (f: (e: { position: { lineNumber: number; column: number } }) => void) => { dispose: () => void };
  addCommand: (k: number, f: () => void) => void;
  getAction: (id: string) => { run: () => void } | null;
};
type MApi = {
  Range: new (a: number, b: number, c: number, d: number) => unknown;
  editor: { setModelMarkers: (m: MModel, owner: string, markers: unknown[]) => void };
  MarkerSeverity: { Error: number; Warning: number; Info: number };
  KeyMod: { CtrlCmd: number; Shift: number; Alt: number };
  KeyCode: { Enter: number; KeyF: number };
  languages: { json?: { jsonDefaults: { setDiagnosticsOptions: (o: unknown) => void } } };
};

const useDark = () => {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const el = document.documentElement;
    const read = () => setDark(el.classList.contains('dark'));
    read();
    const mo = new MutationObserver(read);
    mo.observe(el, { attributes: true, attributeFilter: ['class'] });
    return () => mo.disconnect();
  }, []);
  return dark;
};

class Boundary extends React.Component<{ onError: () => void; children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onError();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Monaco above this size gets slow to type in; the plain editor stays responsive. */
const MONACO_LIMIT = 30 * 1024 * 1024;

export const CodeEditor = React.forwardRef<
  EditorHandle,
  {
    value: string;
    onChange?: (v: string) => void;
    language?: string;
    readOnly?: boolean;
    markers?: Marker[];
    /** JSON Schema for autocomplete and hover in JSON documents. */
    schema?: unknown;
    wrap?: boolean;
    ariaLabel: string;
    placeholder?: string;
    onCursor?: (offset: number) => void;
    /** Ctrl/⌘+Enter. */
    onRun?: () => void;
    className?: string;
    fontSize?: number;
  }
>(({ value, onChange, language = 'json', readOnly, markers, schema, wrap, ariaLabel, placeholder, onCursor, onRun, className, fontSize = 13.5 }, ref) => {
  const dark = useDark();
  const [failed, setFailed] = useState(false);
  const [mounted, setMounted] = useState(false);
  const ed = useRef<MEditor | null>(null);
  const api = useRef<MApi | null>(null);
  const ta = useRef<HTMLTextAreaElement>(null);
  // fallback undo stack
  const hist = useRef<{ past: string[]; future: string[] }>({ past: [], future: [] });
  const runRef = useRef(onRun);
  const cursorRef = useRef(onCursor);
  useEffect(() => {
    runRef.current = onRun;
    cursorRef.current = onCursor;
  });
  const fallback = failed || value.length > MONACO_LIMIT;

  // Monaco loads from a CDN; give up on it after a while so the page always has an editor
  useEffect(() => {
    if (mounted || fallback) return;
    const t = setTimeout(() => !ed.current && setFailed(true), 15000);
    return () => clearTimeout(t);
  }, [mounted, fallback]);

  useImperativeHandle(ref, () => ({
    setText: (text) => {
      const m = ed.current?.getModel();
      if (m && !fallback) {
        if (m.getValue() === text) return;
        m.pushStackElement();
        m.pushEditOperations([], [{ range: m.getFullModelRange(), text }], () => null);
        m.pushStackElement();
        return;
      }
      hist.current.past.push(value);
      if (hist.current.past.length > 100) hist.current.past.shift();
      hist.current.future = [];
      onChange?.(text);
    },
    undo: () => {
      if (ed.current && !fallback) return ed.current.trigger('toolbar', 'undo');
      const prev = hist.current.past.pop();
      if (prev === undefined) return;
      hist.current.future.push(value);
      onChange?.(prev);
    },
    redo: () => {
      if (ed.current && !fallback) return ed.current.trigger('toolbar', 'redo');
      const next = hist.current.future.pop();
      if (next === undefined) return;
      hist.current.past.push(value);
      onChange?.(next);
    },
    focus: () => (ed.current && !fallback ? ed.current.focus() : ta.current?.focus()),
    reveal: (offset, length = 0) => {
      const m = ed.current?.getModel();
      if (m && api.current && !fallback) {
        const a = m.getPositionAt(offset);
        const b = m.getPositionAt(offset + length);
        const r = new api.current.Range(a.lineNumber, a.column, b.lineNumber, b.column);
        ed.current!.setSelection(r);
        ed.current!.revealRangeInCenter(r);
        ed.current!.focus();
      } else if (ta.current) {
        ta.current.focus();
        ta.current.setSelectionRange(offset, offset + length);
      }
    },
    revealLine: (line, column = 1) => {
      if (ed.current && !fallback) {
        ed.current.setPosition({ lineNumber: line, column });
        ed.current.revealLineInCenter(line);
        ed.current.focus();
      } else if (ta.current) {
        const lines = value.split('\n');
        const off = lines.slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0) + column - 1;
        ta.current.focus();
        ta.current.setSelectionRange(off, off);
      }
    },
    find: () => (ed.current && !fallback ? ed.current.getAction('actions.find')?.run() : ta.current?.focus()),
    replace: () => ed.current && !fallback && ed.current.getAction('editor.action.startFindReplaceAction')?.run(),
    foldAll: () => ed.current && !fallback && ed.current.trigger('toolbar', 'editor.foldAll'),
    unfoldAll: () => ed.current && !fallback && ed.current.trigger('toolbar', 'editor.unfoldAll'),
    cursorOffset: () => {
      const m = ed.current?.getModel();
      const p = ed.current?.getPosition();
      if (m && p && !fallback) return m.getOffsetAt(p);
      return ta.current?.selectionStart ?? 0;
    },
    isFallback: () => fallback,
  }));

  // problems → squiggles
  useEffect(() => {
    const m = ed.current?.getModel();
    const a = api.current;
    if (!m || !a) return;
    a.editor.setModelMarkers(
      m,
      'studio',
      (markers ?? []).map((k) => ({
        startLineNumber: k.line,
        startColumn: k.column,
        endLineNumber: k.line,
        endColumn: k.column + Math.max(1, k.length ?? 1),
        message: k.message,
        severity: k.severity === 'error' ? a.MarkerSeverity.Error : k.severity === 'warning' ? a.MarkerSeverity.Warning : a.MarkerSeverity.Info,
      })),
    );
  }, [markers, mounted, value]);

  // schema → autocomplete (never fetched from the network)
  useEffect(() => {
    const j = api.current?.languages.json;
    if (!j || language !== 'json') return;
    j.jsonDefaults.setDiagnosticsOptions({
      validate: false,
      allowComments: true,
      enableSchemaRequest: false,
      schemas: schema ? [{ uri: 'inmemory://studio/schema.json', fileMatch: ['*'], schema }] : [],
    });
  }, [schema, mounted, language]);

  if (fallback) {
    return (
      <div className={cn('relative h-full w-full', className)}>
        <textarea
          ref={ta}
          value={value}
          readOnly={readOnly}
          aria-label={ariaLabel}
          placeholder={placeholder}
          spellCheck={false}
          wrap={wrap ? 'soft' : 'off'}
          onChange={(e) => {
            hist.current.past.push(value);
            if (hist.current.past.length > 100) hist.current.past.shift();
            hist.current.future = [];
            onChange?.(e.target.value);
          }}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
              e.preventDefault();
              runRef.current?.();
            }
            if (e.key === 'Tab' && !readOnly) {
              e.preventDefault();
              const t = e.currentTarget;
              const s = t.selectionStart;
              const v = t.value.slice(0, s) + '  ' + t.value.slice(t.selectionEnd);
              onChange?.(v);
              requestAnimationFrame(() => t.setSelectionRange(s + 2, s + 2));
            }
          }}
          onSelect={(e) => cursorRef.current?.(e.currentTarget.selectionStart)}
          className="absolute inset-0 h-full w-full resize-none bg-transparent p-4 font-mono text-[13px] leading-relaxed text-ft-ink dark:text-gray-100 outline-none"
        />
        {failed && value.length <= MONACO_LIMIT && <span className="pointer-events-none absolute right-3 bottom-2 text-[11px] text-gray-400">Plain editor (the code editor could not load)</span>}
      </div>
    );
  }

  return (
    <div className={cn('relative h-full w-full', className)}>
      {!value && placeholder && !readOnly && (
        <span className="pointer-events-none absolute left-[62px] top-3 z-[1] text-[13px] font-mono text-gray-400">{placeholder}</span>
      )}
      <Boundary onError={() => setFailed(true)}>
        <Suspense fallback={<p className="p-4 text-sm text-gray-500">Loading the editor…</p>}>
          <Monaco
            height="100%"
            language={language}
            theme={dark ? 'vs-dark' : 'light'}
            value={value}
            onChange={(v) => onChange?.(v ?? '')}
            onMount={(e, m) => {
              ed.current = e as unknown as MEditor;
              api.current = m as unknown as MApi;
              const k = api.current.KeyMod.CtrlCmd | api.current.KeyCode.Enter;
              ed.current.addCommand(k, () => runRef.current?.());
              ed.current.onDidChangeCursorPosition((ev) => {
                const model = ed.current?.getModel();
                if (model) cursorRef.current?.(model.getOffsetAt(ev.position));
              });
              setMounted(true);
            }}
            options={{
              readOnly,
              ariaLabel,
              minimap: { enabled: false },
              fontSize,
              automaticLayout: true,
              scrollBeyondLastLine: false,
              padding: { top: 12, bottom: 12 },
              wordWrap: wrap ? 'on' : 'off',
              folding: true,
              foldingStrategy: 'auto',
              showFoldingControls: 'always',
              bracketPairColorization: { enabled: true },
              renderValidationDecorations: 'on',
              tabSize: 2,
              quickSuggestions: language === 'json' ? { strings: true, other: true } : true,
              fixedOverflowWidgets: true,
              stickyScroll: { enabled: true },
            }}
          />
        </Suspense>
      </Boundary>
    </div>
  );
});
CodeEditor.displayName = 'CodeEditor';
