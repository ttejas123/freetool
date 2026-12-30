'use client';

import React from 'react';
import type { RegistryTool } from '@/tools/toolRegistry';
import { JsonArt, PasswordArt, QrArt, PaletteArt, PdfArt, PipelineArt, PixelIcon, PixelatedIcon } from './StudioSections';

/*
 * Mini illustrations for tool cards, in the same language as the bento cards:
 * white UI fragments (fields, tiles, pages, chips) on the card's pastel.
 * Every element sets its own ink colour so the art also works on the dark card.
 */

/* ─── Primitives ─────────────────────────────────────────────────────────── */

const Field = ({ children, mono = true, className = '' }: { children: React.ReactNode; mono?: boolean; className?: string }) => (
  <div className={`bg-white text-ft-ink rounded-lg px-4 py-2 shadow-sm whitespace-nowrap ${mono ? 'font-mono text-sm tracking-tight' : 'text-sm'} ${className}`}>
    {children}
  </div>
);

const Bar = ({ value, className = '' }: { value: number; className?: string }) => (
  <div className={`h-1 rounded-full bg-white/70 overflow-hidden ${className}`}>
    <div className="h-full bg-ft-ink rounded-full transition-all duration-700 group-hover:w-full" style={{ width: `${value}%` }} />
  </div>
);

const Chip = ({ children, dark = false }: { children: React.ReactNode; dark?: boolean }) => (
  <span className={`px-3 py-1.5 rounded-full text-[10px] font-medium uppercase tracking-wider whitespace-nowrap ${dark ? 'bg-ft-ink text-white' : 'bg-white text-ft-ink'}`}>
    {children}
  </span>
);

const Arrow = () => <span className="text-current opacity-60 text-sm">→</span>;

/** "input → output" pair of fields, stacked. */
const Transform = ({ from, to }: { from: React.ReactNode; to: React.ReactNode }) => (
  <div className="flex flex-col items-center gap-2">
    <Field className="opacity-70 text-[13px]">{from}</Field>
    <span className="text-current opacity-60 text-xs leading-none">↓</span>
    <Field className="transition-transform duration-300 group-hover:scale-105">{to}</Field>
  </div>
);

const Tile = ({ children, className = '', rotate = 0 }: { children?: React.ReactNode; className?: string; rotate?: number }) => (
  <div
    className={`bg-white text-ft-ink rounded-xl shadow-md overflow-hidden transition-transform duration-500 group-hover:rotate-0 ${className}`}
    style={{ transform: `rotate(${rotate}deg)` }}
  >
    {children}
  </div>
);

/** Tiny landscape "photo": sky, sun and hills. */
const Photo = ({ className = 'w-24 h-20', style }: { className?: string; style?: React.CSSProperties }) => (
  <div className={`relative rounded-lg overflow-hidden bg-[#bcd7f5] ${className}`} style={style}>
    <span className="absolute top-[18%] right-[18%] w-[22%] aspect-square rounded-full bg-[#ffd25e]" />
    <span className="absolute -bottom-[30%] -left-[10%] w-[75%] aspect-square rounded-full bg-[#7fc97f]" />
    <span className="absolute -bottom-[45%] right-[-20%] w-[80%] aspect-square rounded-full bg-[#4fa565]" />
  </div>
);

const Page = ({ label, rotate = 0, className = '' }: { label?: string; rotate?: number; className?: string }) => (
  <div
    className={`w-14 h-[72px] bg-white text-ft-ink rounded-md shadow-md border border-black/5 p-2 flex flex-col gap-1 ${className}`}
    style={{ transform: `rotate(${rotate}deg)` }}
  >
    <span className="h-0.5 w-3/4 bg-ft-ink/20 rounded" />
    <span className="h-0.5 w-full bg-ft-ink/20 rounded" />
    <span className="h-0.5 w-2/3 bg-ft-ink/20 rounded" />
    {label && <span className="mt-auto text-[8px] italic text-gray-500 self-end">{label}</span>}
  </div>
);

const CodeCard = ({ title, children, className = '' }: { title: string; children: React.ReactNode; className?: string }) => (
  <div className={`w-full max-w-[250px] bg-white text-ft-ink rounded-lg shadow-xl overflow-hidden -rotate-2 group-hover:rotate-0 transition-transform duration-500 ${className}`}>
    <div className="flex items-center justify-between px-3 py-1.5 border-b border-black/5">
      <span className="flex gap-1">
        <span className="w-1.5 h-1.5 rounded-full bg-ft-pink" />
        <span className="w-1.5 h-1.5 rounded-full bg-ft-yellow" />
        <span className="w-1.5 h-1.5 rounded-full bg-ft-lime" />
      </span>
      <span className="text-[8px] tracking-wider text-gray-500 uppercase">{title}</span>
    </div>
    <div className="font-mono text-[10px] leading-[1.7] px-3 py-2">{children}</div>
  </div>
);

/* ─── Per-tool art ───────────────────────────────────────────────────────── */

const ART: Record<string, () => React.ReactNode> = {
  'color-palette': () => <PaletteArt />,
  'pipeline-builder': () => <PipelineArt />,
  'json-formatter': () => (
    <div className="scale-[0.8] origin-center">
      <JsonArt />
    </div>
  ),
  'password-generator': () => <PasswordArt />,
  'qr-generator': () => <QrArt />,
  'merge-pdf': () => <PdfArt />,

  'text-to-slug': () => <Transform from="Hello World, Again!" to="hello-world-again" />,
  'base64-encoder': () => <Transform from="hi there" to="aGkgdGhlcmU=" />,
  'timestamp-converter': () => <Transform from="1796342400" to="Dec 11, 2026 · 09:00" />,
  'unit-converter': () => (
    <div className="flex items-center gap-2">
      <Field>5 km</Field>
      <Arrow />
      <Field>3.11 mi</Field>
    </div>
  ),
  'curl-converter': () => <Transform from="curl -X GET api.dev/users" to="await fetch(url)" />,
  'tinyurl-generator': () => <Transform from="freetool.shop/blogs/a-very-long…" to="tinyurl.com/ft9x2" />,

  'bmi-calculator': () => (
    <div className="flex flex-col items-center gap-3">
      <Field mono={false} className="text-base">
        <span className="font-medium">22.4</span> <span className="text-gray-500 text-xs">BMI · Healthy</span>
      </Field>
      <div className="relative flex w-40 h-2 rounded-full bg-white p-0.5 gap-0.5 shadow-sm">
        <span className="flex-1 rounded-full bg-sky-400" />
        <span className="flex-1 rounded-full bg-emerald-400" />
        <span className="flex-1 rounded-full bg-amber-400" />
        <span className="flex-1 rounded-full bg-rose-400" />
        <span className="absolute -top-1.5 left-[40%] w-1 h-5 rounded-full bg-ft-ink ring-2 ring-white transition-all duration-500 group-hover:left-[46%]" />
      </div>
    </div>
  ),

  'random-data': () => (
    <CodeCard title="mock.json">
      {'{ '}&quot;name&quot;: <span className="text-blue-600">&quot;Ava Patel&quot;</span>,<br />
      {'  '}&quot;email&quot;: <span className="text-blue-600">&quot;ava@mail.io&quot;</span>,<br />
      {'  '}&quot;age&quot;: <span className="text-rose-500">29</span>
      {' }'}
    </CodeCard>
  ),

  'hash-generator': () => (
    <div className="flex flex-col items-center gap-2.5">
      <div className="flex gap-1.5">
        <Chip>MD5</Chip>
        <Chip dark>SHA-256</Chip>
      </div>
      <Field>9f86d081…b0f00a08</Field>
    </div>
  ),

  'text-case-converter': () => (
    <div className="flex flex-col items-center gap-1.5">
      <Field className="-rotate-2 text-[13px]">camelCaseText</Field>
      <Field className="rotate-1 text-[13px]">snake_case_text</Field>
      <Field className="-rotate-1 text-[13px]">UPPER CASE TEXT</Field>
    </div>
  ),

  'word-counter': () => (
    <div className="flex flex-col items-center gap-2.5">
      <Field mono={false} className="text-[13px]">
        The quick brown fox jumps<span className="animate-pulse">|</span>
      </Field>
      <div className="flex gap-1.5">
        <Chip dark>5 words</Chip>
        <Chip>24 chars</Chip>
      </div>
    </div>
  ),

  'image-to-gif': () => (
    <div className="relative flex items-center">
      {[-8, 0, 8].map((r, i) => (
        <Tile key={r} rotate={r} className={`p-1.5 ${i ? '-ml-6' : ''}`}>
          <Photo className="w-16 h-14" style={{ filter: `hue-rotate(${i * 40}deg)` }} />
        </Tile>
      ))}
      <span className="absolute -top-2 -right-3">
        <Chip dark>GIF</Chip>
      </span>
    </div>
  ),

  'word-to-pdf': () => (
    <div className="flex items-center gap-3">
      <Page label="DOC" rotate={-6} />
      <Arrow />
      <Page label="PDF" rotate={4} />
    </div>
  ),

  'diff-checker': () => (
    <CodeCard title="diff">
      <div className="bg-rose-100 text-rose-700 -mx-3 px-3">- const total = 10;</div>
      <div className="bg-emerald-100 text-emerald-700 -mx-3 px-3">+ const total = 12;</div>
      <div className="text-gray-500">{'  '}return total;</div>
    </CodeCard>
  ),

  'compression-tool': () => (
    <div className="flex flex-col items-center gap-2.5">
      <Field>data.json · 2.4 MB → 380 KB</Field>
      <Bar value={16} className="w-40" />
    </div>
  ),

  'data-visualizer': () => (
    <Tile rotate={-3} className="w-36 h-24 p-3 flex items-end gap-2">
      {[45, 70, 35, 90, 60].map((h, i) => (
        <span
          key={i}
          className={`flex-1 rounded-t-sm transition-all duration-500 ${i === 3 ? 'bg-ft-ink' : 'bg-ft-ink/25'}`}
          style={{ height: `${h}%` }}
        />
      ))}
    </Tile>
  ),

  'svg-tracer': () => (
    <div className="flex items-center gap-3">
      <Tile rotate={-5} className="p-1.5">
        <Photo className="w-16 h-14" />
      </Tile>
      <Arrow />
      <Tile rotate={4} className="p-1.5">
        <svg viewBox="0 0 64 56" className="w-16 h-14" fill="none" stroke="currentColor" strokeWidth="1.5">
          <circle cx="46" cy="14" r="7" />
          <path d="M-2 56 C 10 30, 30 30, 40 56 M 22 56 C 34 34, 56 30, 70 56" />
        </svg>
      </Tile>
    </div>
  ),

  'image-filter': () => (
    <div className="flex items-center">
      {['grayscale(1)', 'sepia(1)', 'saturate(2.2)'].map((f, i) => (
        <Tile key={f} rotate={(i - 1) * 6} className={`p-1.5 ${i ? '-ml-4' : ''}`}>
          <Photo className="w-16 h-14" style={{ filter: f }} />
        </Tile>
      ))}
    </div>
  ),

  'pixel-art': () => (
    <Tile rotate={3} className="p-3">
      <PixelIcon pattern={['.#.#.', '#####', '#####', '.###.', '..#..']} className="w-14 h-14 text-rose-500" />
    </Tile>
  ),

  'pattern-generator': () => (
    <Tile
      rotate={-3}
      className="w-32 h-24"
    >
      <div
        className="w-full h-full transition-[background-size] duration-500 [background-size:14px_14px] group-hover:[background-size:10px_10px]"
        style={{ backgroundImage: 'radial-gradient(#141414 2px, transparent 2.5px), linear-gradient(45deg, #e6dff8 25%, transparent 25%, transparent 75%, #e6dff8 75%)' }}
      />
    </Tile>
  ),

  'text-particle': () => (
    <Tile rotate={-3} className="px-5 py-3">
      <span
        className="block text-6xl font-black tracking-tight leading-none text-transparent bg-clip-text transition-[background-size] duration-500 [background-size:6px_6px] group-hover:[background-size:5px_5px]"
        style={{ backgroundImage: 'radial-gradient(circle, #141414 2.1px, transparent 2.4px)', WebkitBackgroundClip: 'text' }}
      >
        FREE
      </span>
    </Tile>
  ),

  'geo-art': () => (
    <Tile rotate={-3} className="relative w-32 h-24">
      <span className="absolute left-3 top-3 w-12 h-12 rounded-full bg-ft-pink transition-transform duration-500 group-hover:translate-x-2" />
      <span className="absolute right-4 top-4 w-10 h-10 bg-ft-sky rotate-12" />
      <span
        className="absolute left-12 bottom-2 w-0 h-0 border-l-[18px] border-r-[18px] border-b-[30px] border-l-transparent border-r-transparent border-b-ft-ink"
      />
    </Tile>
  ),

  'text-background': () => (
    <Tile rotate={2} className="relative w-36 h-24 flex items-center justify-center">
      <div className="absolute inset-0 text-[7px] leading-[9px] text-ft-ink/15 font-mono break-all p-1 overflow-hidden select-none" aria-hidden="true">
        {'type type type type type type type '.repeat(12)}
      </div>
      <span className="relative text-2xl font-black tracking-tight">Hello</span>
    </Tile>
  ),

  'live-particles': () => (
    <div className="relative w-36 h-24 rounded-xl bg-ft-ink overflow-hidden shadow-md">
      {[
        [12, 20, 'bg-ft-pink'], [30, 60, 'bg-ft-lime'], [55, 25, 'bg-ft-sky'], [70, 70, 'bg-ft-yellow'],
        [85, 35, 'bg-ft-lavender'], [42, 82, 'bg-white'], [20, 75, 'bg-ft-sky'], [62, 48, 'bg-ft-pink'],
      ].map(([x, y, c], i) => (
        <span
          key={i}
          className={`absolute w-2 h-2 rounded-full ${c} animate-float`}
          style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${i * 0.4}s` }}
        />
      ))}
    </div>
  ),

  'remove-background': () => (
    <Tile rotate={-3} className="relative w-32 h-24 overflow-hidden">
      <div
        className="absolute inset-0"
        style={{ backgroundImage: 'conic-gradient(#e5e7eb 25%, #fff 0 50%, #e5e7eb 0 75%, #fff 0)', backgroundSize: '12px 12px' }}
      />
      <div className="absolute inset-y-0 left-0 w-1/2 bg-[#bcd7f5] transition-all duration-700 group-hover:w-0" />
      <span className="absolute left-1/2 -translate-x-1/2 top-4 w-8 h-8 rounded-full bg-ft-ink" />
      <span className="absolute left-1/2 -translate-x-1/2 -bottom-6 w-20 h-14 rounded-t-full bg-ft-ink" />
    </Tile>
  ),

  'file-share': () => (
    <div className="flex flex-col items-center gap-2.5">
      <Field mono={false}>
        report.pdf <span className="text-gray-500 text-xs">· 4.2 MB</span>
      </Field>
      <div className="flex gap-1.5">
        <Chip dark>Link copied</Chip>
        <Chip>Expires 24h</Chip>
      </div>
    </div>
  ),

  'image-compressor': () => (
    <div className="relative">
      <Tile rotate={-4} className="p-1.5">
        <Photo className="w-28 h-20" />
      </Tile>
      <span className="absolute -top-2 -right-4">
        <Chip dark>−72%</Chip>
      </span>
    </div>
  ),

  'parquet-converter': () => (
    <div className="flex items-center gap-2">
      <Field>.parquet</Field>
      <Arrow />
      <div className="flex flex-col gap-1.5">
        <Chip dark>CSV</Chip>
        <Chip>JSON</Chip>
      </div>
    </div>
  ),

  'js-compiler': () => (
    <CodeCard title="index.js">
      <span className="text-purple-600">const</span> greet = <span className="text-blue-600">(n)</span> =&gt; `Hi ${'{'}n{'}'}`;<br />
      console.<span className="text-blue-600">log</span>(greet(<span className="text-emerald-600">&quot;dev&quot;</span>));
      <div className="mt-1 pt-1 border-t border-black/5 text-gray-500">&gt; Hi dev</div>
    </CodeCard>
  ),

  'sql-playground': () => (
    <CodeCard title="query.sql">
      <span className="text-purple-600">SELECT</span> name, plan <span className="text-purple-600">FROM</span> users;
      <div className="mt-1.5 grid grid-cols-2 border border-black/10 rounded text-[9px]">
        <span className="px-1.5 bg-gray-50 font-semibold">name</span>
        <span className="px-1.5 bg-gray-50 font-semibold">plan</span>
        <span className="px-1.5">Ava</span>
        <span className="px-1.5">free</span>
      </div>
    </CodeCard>
  ),

  'notes-app': () => (
    <Tile rotate={-3} className="w-36 p-3 flex flex-col gap-1.5">
      <span className="text-[11px] font-semibold">Ideas ✦</span>
      <span className="h-1 w-full bg-ft-ink/15 rounded" />
      <span className="h-1 w-5/6 bg-ft-ink/15 rounded" />
      <span className="flex items-center gap-1.5 text-[9px]">
        <span className="w-2.5 h-2.5 rounded-sm bg-ft-ink" /> ship the redesign
      </span>
    </Tile>
  ),

  'ocr-tool': () => (
    <div className="flex items-center gap-3">
      <div className="relative">
        <Page rotate={-4} />
        <span className="absolute left-0 right-0 top-1/2 h-0.5 bg-ft-purple shadow-[0_0_8px_#5b2be0] animate-pulse" />
      </div>
      <Arrow />
      <Field className="text-[12px]">&quot;Invoice #2048&quot;</Field>
    </div>
  ),

  'speech-to-text': () => (
    <div className="flex flex-col items-center gap-3">
      <div className="flex items-center gap-[3px] h-8">
        {[30, 60, 90, 45, 75, 100, 55, 80, 40, 65, 30].map((h, i) => (
          <span key={i} className="w-1 rounded-full bg-current animate-pulse" style={{ height: `${h}%`, animationDelay: `${i * 0.1}s` }} />
        ))}
      </div>
      <Field mono={false} className="text-[13px]">&ldquo;Schedule the demo for Friday&rdquo;</Field>
    </div>
  ),

  'mp4-to-hls': () => (
    <div className="flex items-center gap-2">
      <Field>video.mp4</Field>
      <Arrow />
      <div className="flex flex-col gap-1">
        <Chip dark>1080p</Chip>
        <Chip>720p</Chip>
        <Chip>480p</Chip>
      </div>
    </div>
  ),

  'json-viewer': () => (
    <CodeCard title="tree">
      <div>▾ shop <span className="text-gray-500">3</span></div>
      <div className="ml-1 border-l border-black/15 pl-3">
        name <span className="text-emerald-700">&quot;FreeTool&quot;</span>
        <br />
        open <span className="text-purple-600">true</span>
        <br />▸ tools <span className="text-gray-500">52</span>
      </div>
    </CodeCard>
  ),

  'json-compare': () => (
    <div className="flex items-center gap-1.5 font-mono text-[11px] leading-[1.9]">
      <Tile rotate={-4} className="w-24 px-3 py-2">
        id: 7
        <span className="-mx-3 block bg-rose-100 px-3 text-rose-700">price: 9</span>
        free: true
      </Tile>
      <Tile rotate={4} className="w-24 px-3 py-2">
        id: 7
        <span className="-mx-3 block bg-emerald-100 px-3 text-emerald-700">price: 0</span>
        free: true
      </Tile>
    </div>
  ),

  'json-schema': () => (
    <Tile rotate={-2} className="w-48 px-4 py-2 font-mono text-[11px] leading-[2.1]">
      {[
        ['name', 'text', true],
        ['age', 'number', true],
        ['email', 'missing', false],
      ].map(([key, type, ok]) => (
        <span key={String(key)} className="flex items-center justify-between gap-3">
          <span>{key}</span>
          <span className={ok ? 'text-gray-500' : 'text-rose-700'}>
            {type} {ok ? '✓' : '✕'}
          </span>
        </span>
      ))}
    </Tile>
  ),

  'json-query': () => (
    <div className="flex flex-col items-center gap-2.5">
      <Field>$.tools[?(@.free)]</Field>
      <div className="flex gap-1.5">
        <Chip dark>QR</Chip>
        <Chip dark>JSON</Chip>
        <span className="opacity-50"><Chip>PRO</Chip></span>
      </div>
    </div>
  ),

  'json-to-code': () => (
    <CodeCard title="user.ts">
      <span className="text-purple-600">interface</span> User {'{'}
      <div className="pl-3">
        name: <span className="text-blue-600">string</span>;
        <br />
        age: <span className="text-blue-600">number</span>;
      </div>
      {'}'}
    </CodeCard>
  ),

  'json-transform': () => (
    <div className="flex items-center gap-2">
      <div className="flex flex-col gap-1.5">
        <Chip>first</Chip>
        <Chip>last</Chip>
      </div>
      <Arrow />
      <Field>fullName</Field>
    </div>
  ),

  'json-converter': () => (
    <div className="flex items-center gap-2">
      <Field>{'{ }'}</Field>
      <Arrow />
      <div className="flex flex-col gap-1.5">
        <Chip dark>YAML</Chip>
        <Chip>CSV</Chip>
        <Chip>XML</Chip>
      </div>
    </div>
  ),

  'xml-formatter': () => (
    <CodeCard title="feed.xml">
      <span className="text-blue-600">&lt;tool&gt;</span>
      <div className="pl-3">
        <span className="text-blue-600">&lt;name&gt;</span>QR<span className="text-blue-600">&lt;/name&gt;</span>
      </div>
      <span className="text-blue-600">&lt;/tool&gt;</span>
    </CodeCard>
  ),

  'yaml-formatter': () => (
    <CodeCard title="site.yml">
      <span className="text-purple-600">site:</span>
      <div className="pl-3">
        <span className="text-purple-600">name:</span> FreeTool
        <br />
        <span className="text-purple-600">tools:</span> 52
      </div>
    </CodeCard>
  ),

  'code-formatter': () => (
    <Tile rotate={-2} className="flex w-44 flex-col gap-2 p-4">
      {[
        ['ml-0 w-20', 'bg-ft-purple'],
        ['ml-4 w-24', 'bg-ft-ink'],
        ['ml-8 w-16', 'bg-ft-orange'],
        ['ml-4 w-12', 'bg-ft-ink'],
        ['ml-0 w-6', 'bg-ft-purple'],
      ].map(([place, tone]) => (
        <span key={place} className={`h-1.5 rounded-full transition-[margin] duration-500 ${place} ${tone}`} />
      ))}
    </Tile>
  ),

  'escape-unescape': () => <Transform from={'Say "hi"'} to={'Say \\"hi\\"'} />,
  'encoder-decoder': () => <Transform from="a b&c" to="a%20b%26c" />,
};

/** The illustration for a tool card; tools without custom art get their icon on a white tile. */
export const ToolArt = ({ tool }: { tool: RegistryTool }) => {
  const art = ART[tool.id];
  if (art) return <>{art()}</>;
  return (
    <Tile rotate={3} className="p-4">
      <PixelatedIcon icon={tool.icon} className="w-12 h-12" />
    </Tile>
  );
};
