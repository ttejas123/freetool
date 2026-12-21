'use client';

/*
 * Diff Checker in the Canva-style editor:
 *   panels Compare / Clean up / Summary on the left,
 *   a page in the middle (the two texts side by side, then the changes),
 *   view switch, Swap and Sample in the top bar, Download patch and Copy on the right.
 */
import { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, BarChart3, GitCompareArrows, Sparkles, X } from 'lucide-react';
import { SEOHelmet } from '../../components/SEOHelmet';
import { Editor, PanelSection, ToolbarSegment, toolbarSecondary } from '@/components/tools/Editor';
import { Switch } from '@/components/tools/Studio';
import { CopyAction, DownloadAction, Page, PageSection, PageTextarea, StatTile, ToggleRow, saveText, usePageAspect, useWide } from '@/components/tools/TextKit';
import { cn } from '@/lib/utils';
import { SAMPLE_A, SAMPLE_B, diffStats, fold, inlineParts, lineRows, patch, prepare, type DiffOptions, type Granularity, type Row, type Shown } from './utils';

type Layout = 'split' | 'unified';

const ADD = 'bg-[#dcfce7] dark:bg-[#14532d]/50';
const DEL = 'bg-[#fee2e2] dark:bg-[#7f1d1d]/50';
const ADD_MARK = 'bg-[#86efac] dark:bg-[#16a34a]/60 rounded-[3px]';
const DEL_MARK = 'bg-[#fca5a5] dark:bg-[#dc2626]/60 rounded-[3px]';

/** One side of a changed line, with the words that differ marked. */
const Marked = ({ a, b, side, ignoreCase }: { a: string; b: string; side: 'left' | 'right'; ignoreCase: boolean }) => {
  const parts = useMemo(() => (a.length + b.length > 4000 ? null : inlineParts(a, b, 'words', { ignoreCase })), [a, b, ignoreCase]);
  if (!parts) return <>{side === 'left' ? a : b}</>;
  return (
    <>
      {parts.map((p, i) => {
        if (side === 'left' && p.added) return null;
        if (side === 'right' && p.removed) return null;
        return (
          <span key={i} className={p.removed ? DEL_MARK : p.added ? ADD_MARK : undefined}>
            {p.value}
          </span>
        );
      })}
    </>
  );
};

const Num = ({ n }: { n?: number }) => <span className="w-8 sm:w-10 shrink-0 select-none pr-2 text-right text-gray-400 tabular-nums">{n ?? ''}</span>;

const FoldRow = ({ count, onOpen }: { count: number; onOpen: () => void }) => (
  <button type="button" onClick={onOpen} className="w-full my-0.5 rounded-md bg-ft-lilac/60 dark:bg-white/5 py-1 text-center font-sans text-xs text-ft-purple dark:text-ft-violet hover:bg-ft-lilac">
    ⋯ {count} unchanged {count === 1 ? 'line' : 'lines'}. Show
  </button>
);

const SplitView = ({ rows, ignoreCase, onOpen }: { rows: Shown[]; ignoreCase: boolean; onOpen: () => void }) => (
  <div className="min-w-0">
    {rows.map((r, i) =>
      r.type === 'fold' ? (
        <FoldRow key={`f${i}`} count={r.count} onOpen={onOpen} />
      ) : (
        <div key={i} className="grid grid-cols-2 gap-1">
          {(['left', 'right'] as const).map((side) => {
            const s = r[side];
            const tone = !s ? 'bg-gray-50 dark:bg-white/[0.02]' : r.type === 'same' ? '' : side === 'left' ? DEL : ADD;
            return (
              <div key={side} className={cn('flex min-w-0 rounded-sm', tone)}>
                <Num n={s?.n} />
                <span className="min-w-0 flex-1 whitespace-pre-wrap break-words pr-2">{s ? r.type === 'change' ? <Marked a={r.left!.text} b={r.right!.text} side={side} ignoreCase={ignoreCase} /> : s.text || ' ' : ''}</span>
              </div>
            );
          })}
        </div>
      ),
    )}
  </div>
);

const UnifiedView = ({ rows, ignoreCase, onOpen }: { rows: Shown[]; ignoreCase: boolean; onOpen: () => void }) => (
  <div className="min-w-0">
    {rows.map((r, i) => {
      if (r.type === 'fold') return <FoldRow key={`f${i}`} count={r.count} onOpen={onOpen} />;
      const line = (sign: string, s: Row['left'], side: 'left' | 'right', tone: string, k: string) => (
        <div key={k} className={cn('flex min-w-0 rounded-sm', tone)}>
          <Num n={s?.n} />
          <span className="w-4 shrink-0 select-none text-gray-400">{sign}</span>
          <span className="min-w-0 flex-1 whitespace-pre-wrap break-words pr-2">{r.type === 'change' ? <Marked a={r.left!.text} b={r.right!.text} side={side} ignoreCase={ignoreCase} /> : s?.text || ' '}</span>
        </div>
      );
      if (r.type === 'same') return line(' ', r.right, 'right', '', `${i}`);
      if (r.type === 'del') return line('−', r.left, 'left', DEL, `${i}`);
      if (r.type === 'add') return line('+', r.right, 'right', ADD, `${i}`);
      return [line('−', r.left, 'left', DEL, `${i}a`), line('+', r.right, 'right', ADD, `${i}b`)];
    })}
  </div>
);

const InlineView = ({ a, b, g, ignoreCase }: { a: string; b: string; g: 'words' | 'chars'; ignoreCase: boolean }) => {
  const parts = useMemo(() => inlineParts(a, b, g, { ignoreCase }), [a, b, g, ignoreCase]);
  return (
    <p className="whitespace-pre-wrap break-words font-sans text-[15px] leading-relaxed text-ft-ink dark:text-white">
      {parts.map((p, i) =>
        p.added ? (
          <ins key={i} className={cn(ADD_MARK, 'no-underline ml-0.5 px-0.5')}>
            {p.value}
          </ins>
        ) : p.removed ? (
          <del key={i} className={cn(DEL_MARK, 'px-0.5 decoration-[#dc2626]/60')}>
            {p.value}
          </del>
        ) : (
          <span key={i}>{p.value}</span>
        ),
      )}
    </p>
  );
};

export default function DiffChecker() {
  const [left, setLeft] = useState('');
  const [right, setRight] = useState('');
  const [deb, setDeb] = useState({ left: '', right: '' });
  const [g, setG] = useState<Granularity>('lines');
  const [layout, setLayout] = useState<Layout>('split');
  const [onlyChanges, setOnlyChanges] = useState(true);
  const [opened, setOpened] = useState(false);
  const [o, setO] = useState<DiffOptions>({ ignoreSpace: false, ignoreCase: false, ignoreBlank: false, json: false, sortLines: false });
  const wide = useWide();
  const aspect = usePageAspect(1.2, 0.5);
  const set = (patchO: Partial<DiffOptions>) => setO((x) => ({ ...x, ...patchO }));

  useEffect(() => {
    const t = window.setTimeout(() => setDeb({ left, right }), left.length + right.length > 100_000 ? 350 : 120);
    return () => window.clearTimeout(t);
  }, [left, right]);

  const a = useMemo(() => prepare(deb.left, o), [deb.left, o]);
  const b = useMemo(() => prepare(deb.right, o), [deb.right, o]);
  const both = !!(a.trim() && b.trim());
  const rows = useMemo(() => (both ? lineRows(a, b, o) : []), [a, b, o, both]);
  const st = useMemo(() => diffStats(rows), [rows]);
  const shown = useMemo(() => (onlyChanges && !opened ? fold(rows, 2) : rows), [rows, onlyChanges, opened]);
  const capped = shown.length > 6000;
  const identical = both && st.added + st.removed + st.changed === 0;
  const patchText = useMemo(() => (both && !identical ? patch(a, b) : ''), [a, b, both, identical]);
  const looksJson = /^\s*[[{]/.test(left) && /^\s*[[{]/.test(right);

  /* ---------- panels ---------- */

  const comparePanel = (
    <>
      <PanelSection title="Compare by">
        <ToolbarSegment
          label="Compare by"
          value={g}
          onChange={setG}
          options={[
            { value: 'lines', label: 'Lines' },
            { value: 'words', label: 'Words' },
            { value: 'chars', label: 'Letters' },
          ]}
        />
      </PanelSection>
      {g === 'lines' && (
        <PanelSection title="Show">
          <ToolbarSegment
            label="Layout"
            value={layout}
            onChange={setLayout}
            options={[
              { value: 'split', label: 'Side by side' },
              { value: 'unified', label: 'One column' },
            ]}
          />
          <ToggleRow title="Only the changes" hint="Hide long runs of lines that are the same">
            <Switch
              checked={onlyChanges}
              onChange={() => {
                setOnlyChanges(!onlyChanges);
                setOpened(false);
              }}
              label="Only the changes"
            />
          </ToggleRow>
        </PanelSection>
      )}
      <PanelSection title="Ignore">
        <ToggleRow title="Spaces" hint="Indents and extra spaces">
          <Switch checked={o.ignoreSpace} onChange={() => set({ ignoreSpace: !o.ignoreSpace })} label="Ignore spaces" />
        </ToggleRow>
        <ToggleRow title="Capital letters" hint="“Hello” matches “hello”">
          <Switch checked={o.ignoreCase} onChange={() => set({ ignoreCase: !o.ignoreCase })} label="Ignore capital letters" />
        </ToggleRow>
        <ToggleRow title="Empty lines">
          <Switch checked={o.ignoreBlank} onChange={() => set({ ignoreBlank: !o.ignoreBlank })} label="Ignore empty lines" />
        </ToggleRow>
      </PanelSection>
    </>
  );

  const cleanPanel = (
    <>
      <PanelSection>
        <ToggleRow title="Compare as JSON" hint="Formats both and sorts keys, so only real changes show">
          <Switch checked={o.json} onChange={() => set({ json: !o.json })} label="Compare as JSON" />
        </ToggleRow>
        {looksJson && !o.json && (
          <button type="button" onClick={() => set({ json: true })} className="mb-2 inline-flex items-center gap-1.5 text-[13px] font-medium text-ft-purple hover:underline">
            <Sparkles className="w-3.5 h-3.5" /> These look like JSON. Turn it on
          </button>
        )}
        <ToggleRow title="Sort lines A–Z" hint="For lists where order doesn’t matter">
          <Switch checked={o.sortLines} onChange={() => set({ sortLines: !o.sortLines })} label="Sort lines" />
        </ToggleRow>
      </PanelSection>
      <PanelSection title="Texts">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            className={cn(toolbarSecondary, 'w-full')}
            disabled={!both}
            onClick={() => {
              setLeft(a);
              setRight(b);
              setO((x) => ({ ...x, json: false, sortLines: false, ignoreBlank: false }));
            }}
            title="Put the cleaned-up versions in the boxes"
          >
            Keep cleaned
          </button>
          <button
            type="button"
            className={cn(toolbarSecondary, 'w-full')}
            onClick={() => {
              setLeft('');
              setRight('');
            }}
          >
            <X className="w-4 h-4" /> Clear both
          </button>
        </div>
      </PanelSection>
    </>
  );

  const summaryPanel = both ? (
    <PanelSection>
      <div className="grid grid-cols-2 gap-2">
        <StatTile label="Same" value={`${st.similarity}%`} />
        <StatTile label="Lines changed" value={st.changed} />
        <StatTile label="Lines added" value={<span className="text-[#15803d]">+{st.added}</span>} />
        <StatTile label="Lines removed" value={<span className="text-[#b91c1c]">−{st.removed}</span>} />
        <StatTile label="Original lines" value={a.split('\n').length} />
        <StatTile label="Changed lines" value={b.split('\n').length} />
      </div>
    </PanelSection>
  ) : (
    <p className="text-sm text-gray-500 dark:text-gray-400">Add both texts to see a summary.</p>
  );

  /* ---------- page ---------- */

  const editors = (
    <div className={cn('flex shrink-0', wide ? 'flex-row h-[38%]' : 'flex-col h-[44%]')}>
      <PageSection label="Original" htmlFor="diff-a" className={wide ? 'basis-1/2' : 'basis-1/2'}>
        <PageTextarea id="diff-a" value={left} onChange={setLeft} mono placeholder="Paste the first version" />
      </PageSection>
      <PageSection label="Changed" htmlFor="diff-b" divider={!wide} className={cn('basis-1/2', wide && 'border-l border-dashed border-gray-200 dark:border-white/10')}>
        <PageTextarea id="diff-b" value={right} onChange={setRight} mono placeholder="Paste the new version" />
      </PageSection>
    </div>
  );

  const result = !both ? (
    <p className="text-[15px] text-gray-300 dark:text-gray-600">Changes show here once both boxes have text.</p>
  ) : identical ? (
    <p className="text-[15px] font-medium text-[#15803d]">No differences. The two texts match{o.ignoreSpace || o.ignoreCase || o.ignoreBlank || o.json || o.sortLines ? ' with the options you chose' : ''}.</p>
  ) : g === 'lines' ? (
    <div className="font-mono text-[12.5px] sm:text-[13px] leading-[1.6] text-ft-ink dark:text-white">
      {layout === 'split' && wide ? (
        <SplitView rows={capped ? shown.slice(0, 6000) : shown} ignoreCase={o.ignoreCase} onOpen={() => setOpened(true)} />
      ) : (
        <UnifiedView rows={capped ? shown.slice(0, 6000) : shown} ignoreCase={o.ignoreCase} onOpen={() => setOpened(true)} />
      )}
      {capped && <p className="mt-2 font-sans text-sm text-gray-500">Showing the first 6,000 lines. Download the patch for all of it.</p>}
    </div>
  ) : (
    <InlineView a={a} b={b} g={g} ignoreCase={o.ignoreCase} />
  );

  const page = (
    <Page>
      {editors}
      <PageSection
        label={both && !identical ? `${st.changed + st.added + st.removed} ${st.changed + st.added + st.removed === 1 ? 'difference' : 'differences'}` : 'Differences'}
        accent
        tint
        divider
        action={
          both && !identical ? (
            <span className="text-xs tabular-nums">
              <span className="text-[#15803d]">+{st.added + st.changed}</span> <span className="text-[#b91c1c]">−{st.removed + st.changed}</span>
            </span>
          ) : null
        }
      >
        <div className="flex-1 min-h-0 overflow-auto">{result}</div>
      </PageSection>
    </Page>
  );

  return (
    <div className="w-full">
      <SEOHelmet title="Diff Checker — Compare Two Texts or JSON and See Every Change" description="Paste two versions and see what changed, line by line or word by word. Ignore spaces or capitals, compare JSON with sorted keys, hide unchanged lines and download a patch." />
      <Editor
        hints="info"
        tabs={[
          { id: 'compare', label: 'Compare', icon: GitCompareArrows, content: comparePanel },
          { id: 'clean', label: 'Clean up', icon: Sparkles, content: cleanPanel },
          { id: 'summary', label: 'Summary', icon: BarChart3, content: summaryPanel },
        ]}
        aspect={aspect}
        toolbar={
          <>
            <ToolbarSegment
              label="Compare by"
              value={g}
              onChange={setG}
              options={[
                { value: 'lines', label: 'Lines' },
                { value: 'words', label: 'Words' },
                { value: 'chars', label: 'Letters' },
              ]}
            />
            <button
              type="button"
              className={toolbarSecondary}
              onClick={() => {
                setLeft(right);
                setRight(left);
              }}
              disabled={!left && !right}
              aria-label="Swap the two texts"
            >
              <ArrowLeftRight className="w-4 h-4" />
              <span className="hidden sm:inline">Swap</span>
            </button>
            {!left && !right && (
              <button
                type="button"
                className={toolbarSecondary}
                onClick={() => {
                  setLeft(SAMPLE_A);
                  setRight(SAMPLE_B);
                }}
              >
                Sample
              </button>
            )}
          </>
        }
        actions={
          <>
            <DownloadAction onClick={() => saveText(patchText, 'changes.diff', 'text/x-diff')} disabled={!patchText} label="Patch" />
            <CopyAction text={patchText} label="Copy" />
          </>
        }
        canvas={page}
        footer={both ? (identical ? 'The texts match' : `${st.similarity}% the same · ${st.changed} changed, ${st.added} added, ${st.removed} removed lines`) : 'Compared on your device. Nothing is uploaded.'}
      />
    </div>
  );
}
