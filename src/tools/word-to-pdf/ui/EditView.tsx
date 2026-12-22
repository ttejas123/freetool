'use client';

/*
 * Edit view: each section of the document as an editable sheet (contentEditable). Changes are read
 * back into the document model a moment after typing stops (see engine/edit). Pasted HTML is
 * cleaned first, and pictures from the web are never loaded. Bundled fonts with the same widths
 * stand in for Calibri, Cambria, Arial, Times New Roman and Courier New when this device has none.
 */
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { htmlToBlocks, sectionToHtml, textWidth, type EditSession } from '../engine/edit';
import type { Doc } from '../engine/model';
import { sniffImage, imageSize } from '../engine/xml';

export interface EditCommands {
  exec: (cmd: string, value?: string) => void;
  block: (tag: 'p' | 'h1' | 'h2' | 'h3') => void;
  insertPicture: (file: File) => Promise<void>;
  insertTable: (rows: number, cols: number) => void;
  insertBreak: () => void;
  table: (op: 'row' | 'col' | 'delRow' | 'delCol') => void;
  inTable: () => boolean;
}

const SHOWABLE = /png|jpeg|gif|webp|bmp|svg/;

const FONT_FACES = [
  ['Carlito', 'Carlito'],
  ['Caladea', 'Caladea'],
  ['Liberation Sans', 'LiberationSans'],
  ['Liberation Serif', 'LiberationSerif'],
  ['Liberation Mono', 'LiberationMono'],
]
  .flatMap(([family, file]) =>
    [
      ['Regular', 400, 'normal'],
      ['Bold', 700, 'normal'],
      ['Italic', 400, 'italic'],
      ['BoldItalic', 700, 'italic'],
    ].map(([style, weight, slant]) => `@font-face{font-family:"${family}";src:url(/fonts/doc/${file}-${style}.ttf) format("truetype");font-weight:${weight};font-style:${slant};font-display:swap}`),
  )
  .join('');

const SHEET_CSS = `${FONT_FACES}
.ft-sheet{white-space:pre-wrap;word-wrap:break-word;outline:none;color:#111;caret-color:#5b2be0}
.ft-sheet p,.ft-sheet h1,.ft-sheet h2,.ft-sheet h3,.ft-sheet h4,.ft-sheet h5,.ft-sheet h6{margin:0;font-size:inherit;font-weight:inherit}
.ft-sheet table{border-collapse:collapse;margin:0}
.ft-sheet td,.ft-sheet th{min-width:24px}
.ft-sheet img{display:inline-block;vertical-align:bottom;max-width:100%;height:auto}
.ft-sheet a{color:inherit}
.ft-sheet [data-field],.ft-sheet [data-note]{background:#efe9ff;border-radius:3px;cursor:default}
.ft-sheet .ft-break,.ft-sheet [data-break]{display:block;height:0;border-top:1.5px dashed #a78bfa;margin:14px 0;position:relative;user-select:none}
.ft-sheet .ft-break::after,.ft-sheet [data-break]::after{content:"Page break";position:absolute;left:50%;top:-9px;transform:translateX(-50%);background:#fff;padding:0 8px;font:500 11px system-ui,sans-serif;color:#7c3aed}
.ft-sheet ul,.ft-sheet ol{margin:0 0 6pt;padding-left:22pt}
.ft-sheet [data-marker]{user-select:none;cursor:text}
`;

/** A click on a list number, tab, field or note mark puts the cursor inside a part that cannot be typed in: move it just after. */
const leaveLocked = (sheet: HTMLElement) => {
  const sel = window.getSelection();
  if (!sel || !sel.isCollapsed || !sel.anchorNode) return;
  const start = sel.anchorNode.nodeType === 1 ? (sel.anchorNode as Element) : sel.anchorNode.parentElement;
  const locked = start?.closest('[contenteditable="false"]');
  if (!locked || locked === sheet || !sheet.contains(locked)) return;
  const r = document.createRange();
  r.setStartAfter(locked);
  r.collapse(true);
  sel.removeAllRanges();
  sel.addRange(r);
};

/** Cleans pasted HTML: no scripts, styles sheets, frames, event handlers, classes or web pictures. */
const cleanPaste = (html: string): string => {
  const d = new DOMParser().parseFromString(html, 'text/html');
  d.querySelectorAll('script,style,meta,link,iframe,object,embed,svg,math,template,noscript,form,input,button,select,textarea,title,head').forEach((e) => e.remove());
  d.querySelectorAll('img').forEach((img) => {
    if (!(img.getAttribute('src') ?? '').startsWith('data:image/')) img.remove();
  });
  d.querySelectorAll('*').forEach((el) => {
    for (const a of [...el.attributes]) {
      const n = a.name.toLowerCase();
      if (n.startsWith('on') || n === 'class' || n === 'id' || n.startsWith('data-') || n === 'contenteditable' || (n === 'href' && /^\s*javascript:/i.test(a.value))) el.removeAttribute(a.name);
    }
  });
  return d.body.innerHTML;
};

const Sheet = ({ doc, index, session, onInput, zoom }: { doc: Doc; index: number; session: EditSession; onInput: (i: number, el: HTMLDivElement) => void; zoom: number }) => {
  const ref = useRef<HTMLDivElement>(null);
  const page = doc.sections[index].page;
  // the HTML is set when the session changes (a new document or a change from outside), never while typing
  useEffect(() => {
    if (ref.current) ref.current.innerHTML = session.html;
  }, [session]);
  const px = 96 / 72;
  return (
    <div className="mx-auto bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.08)] dark:shadow-[0_0_0_1px_rgba(255,255,255,0.12)]" style={{ width: page.w * px * zoom, minHeight: Math.min(page.h, 400) * px * zoom, borderRadius: 6 }}>
      <div style={{ zoom, padding: `${page.top * px}px ${page.right * px}px ${page.bottom * px}px ${page.left * px}px` }}>
        <div
          ref={ref}
          className="ft-sheet"
          contentEditable
          suppressContentEditableWarning
          spellCheck
          role="textbox"
          aria-multiline="true"
          aria-label={doc.sections.length > 1 ? `Section ${index + 1} text` : 'Document text'}
          data-section={index}
          onInput={(e) => onInput(index, e.currentTarget)}
          onMouseUp={(e) => leaveLocked(e.currentTarget)}
          onKeyUp={(e) => leaveLocked(e.currentTarget)}
          style={{ minHeight: 120, fontFamily: '"Calibri","Carlito",sans-serif', fontSize: '11pt', lineHeight: 1.15 }}
        />
      </div>
    </div>
  );
};

export const EditView = ({ doc, onChange, commands }: { doc: Doc; onChange: (next: Doc) => void; commands: Ref<EditCommands | null> }) => {
  const box = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const urls = useRef(new Map<string, string>());
  const imageCount = useRef(0);
  const urlFor = useCallback(
    (id: string) => {
      const im = doc.images[id];
      if (!im || !SHOWABLE.test(im.mime)) return null;
      let u = urls.current.get(id);
      if (!u) {
        u = URL.createObjectURL(new Blob([new Uint8Array(im.bytes)], { type: im.mime }));
        urls.current.set(id, u);
      }
      return u;
    },
    [doc.images],
  );

  // sessions are made again only for documents that did not come from typing here
  const own = useRef<Doc | null>(null);
  const [sessions, setSessions] = useState<EditSession[]>([]);
  const latest = useRef({ doc, sessions });
  useEffect(() => {
    latest.current = { doc, sessions };
  });
  useEffect(() => {
    if (own.current === doc) return;
    const t = setTimeout(() => setSessions(doc.sections.map((_, i) => sectionToHtml(doc, i, urlFor))), 0);
    return () => clearTimeout(t);
  }, [doc, urlFor]);

  useEffect(() => {
    const map = urls.current;
    return () => {
      for (const u of map.values()) URL.revokeObjectURL(u);
      map.clear();
    };
  }, []);

  // fit the widest page to the space
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => {
      const widest = Math.max(...latest.current.doc.sections.map((s) => s.page.w)) * (96 / 72);
      setZoom(Math.min(1, (el.clientWidth - 32) / widest));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const dirty = useRef(new Set<number>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const extraImages = useRef<Doc['images']>({});

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const { doc: d, sessions: ss } = latest.current;
    if (!dirty.current.size || !box.current) return;
    let images = { ...d.images, ...extraImages.current };
    const sections = d.sections.map((s, i) => {
      if (!dirty.current.has(i)) return s;
      const el = box.current!.querySelector<HTMLDivElement>(`[data-section="${i}"]`);
      if (!el || !ss[i]) return s;
      const r = htmlToBlocks(el.innerHTML, { ...d, images }, ss[i]);
      images = r.images;
      return { ...s, blocks: r.blocks.length ? r.blocks : [{ t: 'p' as const, pp: { align: 'left' as const, left: 0, right: 0, first: 0, before: 0, after: 8, line: 1.08, lineRule: 'auto' as const }, runs: [], mark: { font: 'Calibri', size: 11 } }] };
    });
    dirty.current.clear();
    extraImages.current = {};
    const next: Doc = { ...d, sections, images };
    own.current = next;
    onChange(next);
  }, [onChange]);

  const onInput = useCallback(
    (i: number) => {
      dirty.current.add(i);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, 450);
    },
    [flush],
  );
  // a change still waiting is saved when the view closes
  useEffect(() => () => flush(), [flush]);

  const focused = () => {
    const sel = window.getSelection();
    const node = sel?.anchorNode ?? null;
    const el = node ? ((node.nodeType === 1 ? node : node.parentElement) as HTMLElement | null) : null;
    const sheet = el?.closest<HTMLDivElement>('[data-section]') ?? null;
    return { sel, el, sheet };
  };
  const changed = (sheet: HTMLDivElement | null) => {
    const i = Number(sheet?.dataset.section ?? 0);
    onInput(i);
  };
  const ensureFocus = () => {
    const f = focused();
    if (f.sheet) return f;
    const first = box.current?.querySelector<HTMLDivElement>('[data-section]');
    if (first) {
      first.focus();
      const r = document.createRange();
      r.selectNodeContents(first);
      r.collapse(false);
      f.sel?.removeAllRanges();
      f.sel?.addRange(r);
    }
    return focused();
  };

  useImperativeHandle(commands, () => ({
    exec: (cmd, value) => {
      const f = ensureFocus();
      document.execCommand(cmd, false, value);
      changed(f.sheet);
    },
    block: (tag) => {
      const f = ensureFocus();
      document.execCommand('formatBlock', false, tag);
      changed(f.sheet);
    },
    insertPicture: async (file) => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const mime = sniffImage(bytes);
      if (!SHOWABLE.test(mime)) throw new Error('Use a PNG, JPG, GIF or WebP picture.');
      const id = `edit-img-${Date.now()}-${++imageCount.current}`;
      extraImages.current[id] = { bytes, mime };
      const u = URL.createObjectURL(new Blob([bytes], { type: mime }));
      urls.current.set(id, u);
      const nat = imageSize({ bytes }) ?? { w: 300, h: 200 };
      const max = textWidth(latest.current.doc);
      const w = Math.min(max, nat.w * 0.75);
      const h = (w * nat.h) / nat.w;
      const f = ensureFocus();
      document.execCommand('insertHTML', false, `<img data-id="${id}" src="${u}" alt="" style="width: ${w.toFixed(1)}pt; height: ${h.toFixed(1)}pt">`);
      changed(f.sheet);
    },
    insertTable: (rows, cols) => {
      const cell = '<td style="border: 0.75pt solid #9ca3af; padding: 3pt 5pt; vertical-align: top"><br></td>';
      const row = `<tr>${cell.repeat(cols)}</tr>`;
      const f = ensureFocus();
      document.execCommand('insertHTML', false, `<table style="border-collapse: collapse; width: 100%"><tbody>${row.repeat(rows)}</tbody></table><p><br></p>`);
      changed(f.sheet);
    },
    insertBreak: () => {
      const f = ensureFocus();
      document.execCommand('insertHTML', false, '<div data-break="" contenteditable="false" class="ft-break"></div><p><br></p>');
      changed(f.sheet);
    },
    inTable: () => !!focused().el?.closest('td,th'),
    table: (op) => {
      const f = focused();
      const td = f.el?.closest<HTMLTableCellElement>('td,th');
      const tr = td?.parentElement as HTMLTableRowElement | null;
      const table = td?.closest('table');
      if (!td || !tr || !table) return;
      const col = td.cellIndex;
      if (op === 'row') {
        const copy = tr.cloneNode(true) as HTMLTableRowElement;
        copy.querySelectorAll('td,th').forEach((c) => {
          c.innerHTML = '<br>';
          c.removeAttribute('rowspan');
        });
        tr.after(copy);
      } else if (op === 'delRow') {
        if (table.rows.length > 1) tr.remove();
        else table.remove();
      } else
        for (const r of [...table.rows]) {
          const c = r.cells[Math.min(col, r.cells.length - 1)];
          if (!c) continue;
          if (op === 'col') {
            const n = c.cloneNode(false) as HTMLTableCellElement;
            n.innerHTML = '<br>';
            n.removeAttribute('colspan');
            n.removeAttribute('data-k');
            c.after(n);
          } else if (r.cells.length > 1) c.remove();
        }
      if (op === 'delCol' && !table.querySelector('td,th')) table.remove();
      changed(f.sheet);
    },
  }));

  const onPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const target = (e.target as HTMLElement).closest<HTMLDivElement>('[data-section]');
    if (!target) return;
    const files = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'));
    if (files.length) {
      e.preventDefault();
      const cmds = (commands as { current: EditCommands | null }).current;
      for (const f of files) void cmds?.insertPicture(f);
      return;
    }
    const html = e.clipboardData.getData('text/html');
    e.preventDefault();
    if (html) document.execCommand('insertHTML', false, cleanPaste(html));
    else document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
    changed(target);
  };

  return (
    <div ref={box} className="absolute inset-0 overflow-auto overscroll-contain bg-ft-mist/60 px-4 py-6 dark:bg-white/[0.03]" onPaste={onPaste}>
      <style>{SHEET_CSS}</style>
      <div className="grid gap-6">
        {sessions.map((s, i) => (
          <div key={i}>
            {doc.sections.length > 1 && <p className="mx-auto mb-1.5 text-[12px] text-gray-500 dark:text-gray-400" style={{ width: (doc.sections[i]?.page.w ?? 595) * (96 / 72) * zoom }}>Section {i + 1}</p>}
            {doc.sections[i] && <Sheet doc={doc} index={i} session={s} onInput={onInput} zoom={zoom} />}
          </div>
        ))}
      </div>
    </div>
  );
};
