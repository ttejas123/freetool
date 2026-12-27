'use client';

/*
 * Graph view: every object and list is a card with its plain fields inside; lines lead to the
 * nested ones. Laid out left to right as a tree. Drag to pan, wheel or buttons to zoom, click a
 * card's ± to fold it, click a card to open it in the tree. Exports the picture as SVG or PNG.
 * Large documents are cut at a card limit (shown), never silently.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Maximize2, Minus, Plus } from 'lucide-react';
import { isStruct, kindOf, preview, type Value } from '@/lib/devdata/value';
import { pointerAppend } from '@/lib/devdata/json/pointer';
import { download } from './bits';

const CARD_W = 240;
const LINE_H = 18;
const HEAD_H = 26;
const GAP_X = 70;
const GAP_Y = 16;
const MAX_FIELDS = 10;

interface Card {
  ptr: string;
  label: string;
  kind: 'object' | 'array';
  fields: { key: string; text: string; color: string }[];
  more: number;
  children: Card[];
  childCount: number;
  x: number;
  y: number;
  h: number;
  hidden: number;
}

const PALETTE = {
  light: { bg: '#ffffff', card: '#ffffff', border: '#d9d9e3', head: '#f2efff', text: '#1d1d1f', key: '#9f1239', str: '#047857', num: '#0369a1', bool: '#6d28d9', nul: '#9ca3af', edge: '#b8b5c9', muted: '#6b7280' },
  dark: { bg: '#0b0b0b', card: '#161616', border: '#333333', head: '#231d3a', text: '#f5f5f5', key: '#fda4af', str: '#6ee7b7', num: '#7dd3fc', bool: '#c4b5fd', nul: '#6b7280', edge: '#4b4760', muted: '#9ca3af' },
};

export const GraphView = ({ doc, onSelect, maxCards = 600 }: { doc: Value; onSelect?: (ptr: string) => void; maxCards?: number }) => {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [depth, setDepth] = useState(8);
  const [view, setView] = useState({ x: 20, y: 20, k: 1 });
  const svgRef = useRef<SVGSVGElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);
  const [dark, setDark] = useState(false);

  useEffect(() => {
    const el = document.documentElement;
    const read = () => setDark(el.classList.contains('dark'));
    read();
    const mo = new MutationObserver(read);
    mo.observe(el, { attributes: true, attributeFilter: ['class'] });
    return () => mo.disconnect();
  }, []);
  const c = dark ? PALETTE.dark : PALETTE.light;

  const { root, cards, cut, width, height } = useMemo(() => {
    let count = 0;
    let cut = 0;
    const colorOf = (v: Value) => {
      const k = kindOf(v);
      return k === 'string' ? 'str' : k === 'number' || k === 'integer' ? 'num' : k === 'boolean' ? 'bool' : k === 'null' ? 'nul' : 'muted';
    };
    const build = (v: Value, ptr: string, label: string, d: number): Card | null => {
      if (!(Array.isArray(v) || isStruct(v))) return null;
      if (count >= maxCards) {
        cut++;
        return null;
      }
      count++;
      const entries: [string, Value][] = Array.isArray(v) ? v.map((x, i) => [String(i), x]) : Object.keys(v).map((k) => [k, v[k]]);
      const fields: Card['fields'] = [];
      let more = 0;
      const kids: [string, Value][] = [];
      for (const [k, x] of entries) {
        if (Array.isArray(x) || isStruct(x)) kids.push([k, x]);
        else if (fields.length < MAX_FIELDS) fields.push({ key: k, text: preview(x, 28), color: colorOf(x) });
        else more++;
      }
      const card: Card = { ptr, label, kind: Array.isArray(v) ? 'array' : 'object', fields, more, children: [], childCount: kids.length, x: 0, y: 0, h: 0, hidden: 0 };
      card.h = HEAD_H + Math.max(1, fields.length + (more ? 1 : 0)) * LINE_H + 8;
      if (collapsed.has(ptr) || d >= depth) card.hidden = kids.length;
      else
        for (const [k, x] of kids) {
          const ch = build(x, pointerAppend(ptr, Array.isArray(v) ? Number(k) : k), Array.isArray(v) ? `[${k}]` : k, d + 1);
          if (ch) card.children.push(ch);
          else card.hidden++;
        }
      return card;
    };
    const root = build(doc, '', Array.isArray(doc) ? 'root [ ]' : 'root', 0);
    // layout: leaves stacked, parents centred on their children
    let nextY = 0;
    let maxX = 0;
    const bottom: number[] = []; // lowest edge used so far in each column
    const all: Card[] = [];
    const place = (card: Card, d: number) => {
      card.x = d * (CARD_W + GAP_X);
      maxX = Math.max(maxX, card.x + CARD_W);
      all.push(card);
      if (!card.children.length) {
        card.y = Math.max(nextY, bottom[d] ?? 0);
      } else {
        for (const ch of card.children) place(ch, d + 1);
        const first = card.children[0];
        const last = card.children[card.children.length - 1];
        card.y = Math.max(bottom[d] ?? 0, (first.y + last.y + last.h) / 2 - card.h / 2);
      }
      bottom[d] = card.y + card.h + GAP_Y;
      nextY = Math.max(nextY, card.children.length ? nextY : bottom[d]);
    };
    if (root) place(root, 0);
    const height = Math.max(0, ...bottom);
    return { root, cards: all, cut, width: maxX + 40, height: height + 40 };
  }, [doc, collapsed, depth, maxCards]);

  const fit = () => {
    const el = box.current;
    if (!el) return;
    const k = Math.min(1.2, Math.max(0.1, Math.min((el.clientWidth - 40) / width, (el.clientHeight - 40) / height)));
    setView({ x: 20, y: 20, k });
  };

  useEffect(() => {
    fit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root?.ptr, cards.length]);

  // wheel zoom around the pointer (non-passive so the page does not scroll)
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const mx = e.clientX - r.left;
      const my = e.clientY - r.top;
      setView((v) => {
        const k = Math.min(3, Math.max(0.05, v.k * (e.deltaY < 0 ? 1.12 : 1 / 1.12)));
        return { k, x: mx - ((mx - v.x) * k) / v.k, y: my - ((my - v.y) * k) / v.k };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const exportSvg = (): string => {
    const svg = svgRef.current;
    if (!svg) return '';
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', String(width));
    clone.setAttribute('height', String(height));
    clone.setAttribute('viewBox', `0 0 ${width} ${height}`);
    clone.querySelector('[data-viewport]')?.setAttribute('transform', '');
    clone.insertBefore(Object.assign(document.createElementNS('http://www.w3.org/2000/svg', 'rect'), {}), clone.firstChild);
    const bg = clone.firstChild as SVGRectElement;
    bg.setAttribute('width', '100%');
    bg.setAttribute('height', '100%');
    bg.setAttribute('fill', c.bg);
    return new XMLSerializer().serializeToString(clone);
  };

  const exportPng = async () => {
    const text = exportSvg();
    const scale = Math.min(2, 16000 / Math.max(width, height));
    const img = new Image();
    const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
    try {
      await new Promise<void>((res, rej) => {
        img.onload = () => res();
        img.onerror = () => rej(new Error('The picture could not be drawn'));
        img.src = url;
      });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(width * scale);
      canvas.height = Math.ceil(height * scale);
      const ctx = canvas.getContext('2d')!;
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0);
      const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
      if (blob) download(new Uint8Array(await blob.arrayBuffer()), 'json-graph.png', 'image/png');
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  const toggle = (ptr: string) =>
    setCollapsed((s) => {
      const n = new Set(s);
      if (n.has(ptr)) n.delete(ptr);
      else n.add(ptr);
      return n;
    });

  const btn = 'h-8 w-8 grid place-items-center rounded-lg border border-gray-200 dark:border-white/15 bg-white dark:bg-[#161616] hover:border-gray-900 dark:hover:border-white';

  if (!root) return <div className="absolute inset-0 grid place-items-center text-sm text-gray-500 dark:text-gray-400 p-6 text-center">A single value has no graph. Objects and lists are drawn as cards.</div>;

  return (
    <div className="absolute inset-0 flex flex-col">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-gray-100 dark:border-white/10 text-[13px]">
        <button type="button" aria-label="Zoom out" className={btn} onClick={() => setView((v) => ({ ...v, k: Math.max(0.05, v.k / 1.25) }))}>
          <Minus className="w-4 h-4" />
        </button>
        <span className="w-12 text-center tabular-nums text-gray-500">{Math.round(view.k * 100)}%</span>
        <button type="button" aria-label="Zoom in" className={btn} onClick={() => setView((v) => ({ ...v, k: Math.min(3, v.k * 1.25) }))}>
          <Plus className="w-4 h-4" />
        </button>
        <button type="button" aria-label="Fit to view" className={btn} onClick={fit}>
          <Maximize2 className="w-4 h-4" />
        </button>
        <label className="flex items-center gap-1.5 text-gray-600 dark:text-gray-300">
          Depth
          <select value={depth} onChange={(e) => setDepth(Number(e.target.value))} className="h-8 rounded-lg border border-gray-200 dark:border-white/15 bg-white dark:bg-white/5 px-1.5">
            {[2, 3, 4, 6, 8, 12, 20, 50].map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </label>
        <span className="text-gray-500 dark:text-gray-400">
          {cards.length} cards{cut ? ` · ${cut} more not drawn (limit ${maxCards}); fold branches or lower the depth` : ''}
        </span>
        <span className="ml-auto flex gap-2">
          <button type="button" className="h-8 rounded-lg px-2.5 text-[12px] font-semibold border border-gray-200 dark:border-white/15 hover:border-gray-900 dark:hover:border-white inline-flex items-center gap-1.5" onClick={() => download(exportSvg(), 'json-graph.svg', 'image/svg+xml')}>
            <Download className="w-3.5 h-3.5" /> SVG
          </button>
          <button type="button" className="h-8 rounded-lg px-2.5 text-[12px] font-semibold border border-gray-200 dark:border-white/15 hover:border-gray-900 dark:hover:border-white inline-flex items-center gap-1.5" onClick={() => void exportPng()}>
            <Download className="w-3.5 h-3.5" /> PNG
          </button>
        </span>
      </div>
      <div
        ref={box}
        className="relative flex-1 min-h-0 overflow-hidden cursor-grab active:cursor-grabbing touch-none"
        style={{ background: c.bg }}
        onPointerDown={(e) => {
          if ((e.target as Element).closest('[data-card-action]')) return;
          drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y };
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (d) setView((v) => ({ ...v, x: d.vx + e.clientX - d.x, y: d.vy + e.clientY - d.y }));
        }}
        onPointerUp={() => (drag.current = null)}
      >
        <svg ref={svgRef} width="100%" height="100%" role="img" aria-label="Graph of the document" fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace" fontSize={12}>
          <g data-viewport transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
            {cards.map((card) =>
              card.children.map((ch) => {
                const x1 = card.x + CARD_W;
                const y1 = card.y + HEAD_H / 2;
                const x2 = ch.x;
                const y2 = ch.y + HEAD_H / 2;
                const mx = (x1 + x2) / 2;
                return <path key={`${card.ptr}>${ch.ptr}`} d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`} fill="none" stroke={c.edge} strokeWidth={1.5} />;
              }),
            )}
            {cards.map((card) => (
              <g key={card.ptr || '$'} transform={`translate(${card.x},${card.y})`}>
                <rect width={CARD_W} height={card.h} rx={10} fill={c.card} stroke={c.border} />
                <path d={`M0,10 a10,10 0 0 1 10,-10 h${CARD_W - 20} a10,10 0 0 1 10,10 v${HEAD_H - 10} h-${CARD_W} z`} fill={c.head} />
                <text x={10} y={17} fill={c.text} fontWeight={600} style={{ cursor: 'pointer' }} onClick={() => onSelect?.(card.ptr)}>
                  {(card.label.length > 22 ? card.label.slice(0, 21) + '…' : card.label) + (card.kind === 'array' ? ' [ ]' : ' { }')}
                </text>
                {card.childCount > 0 && (
                  <g data-card-action style={{ cursor: 'pointer' }} onClick={() => toggle(card.ptr)}>
                    <rect x={CARD_W - 46} y={5} width={38} height={16} rx={8} fill={c.card} stroke={c.border} />
                    <text x={CARD_W - 27} y={17} textAnchor="middle" fill={c.muted} fontSize={10}>
                      {collapsed.has(card.ptr) || card.hidden ? `+${card.hidden}` : `−${card.childCount}`}
                    </text>
                  </g>
                )}
                {card.fields.map((f, i) => (
                  <text key={f.key} x={10} y={HEAD_H + 14 + i * LINE_H}>
                    <tspan fill={c.key}>{f.key.length > 14 ? f.key.slice(0, 13) + '…' : f.key}</tspan>
                    <tspan fill={c.muted}>: </tspan>
                    <tspan fill={c[f.color as keyof typeof c]}>{f.text}</tspan>
                  </text>
                ))}
                {card.more > 0 && (
                  <text x={10} y={HEAD_H + 14 + card.fields.length * LINE_H} fill={c.muted} fontStyle="italic">
                    +{card.more} more fields
                  </text>
                )}
                {!card.fields.length && !card.more && (
                  <text x={10} y={HEAD_H + 14} fill={c.muted} fontStyle="italic">
                    {card.childCount ? `${card.childCount} nested` : 'empty'}
                  </text>
                )}
              </g>
            ))}
          </g>
        </svg>
      </div>
    </div>
  );
};
