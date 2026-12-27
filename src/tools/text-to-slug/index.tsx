'use client';

import { useMemo, useRef, useState } from 'react';
import { CheckCircle2, Link2, ListChecks, SlidersHorizontal } from 'lucide-react';
import { SEOHelmet } from '../../components/SEOHelmet';
import { Editor, PanelSection } from '@/components/tools/Editor';
import { SliderRow, Switch, fieldClass } from '@/components/tools/Studio';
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
import { cn } from '@/lib/utils';

/*
 * Slugs in the Canva-style editor:
 *   panels Style / List / Check on the left,
 *   a page in the middle (titles on top, slugs under them),
 *   Paste / Upload / Clear in the top bar, CSV and Copy on the right.
 * Each line becomes one slug, so a single title and a list of titles work the same way.
 */

type Opts = {
  sep: string;
  lower: boolean;
  max: number;
  stop: boolean;
  and: boolean;
  unique: boolean;
  prefix: string;
};

const SEPARATORS = [
  { value: '-', title: 'Hyphen', hint: 'my-blog-post' },
  { value: '_', title: 'Underscore', hint: 'my_blog_post' },
  { value: '.', title: 'Dot', hint: 'my.blog.post' },
  { value: '', title: 'None', hint: 'myblogpost' },
];

const STOP = new Set('a an and are as at be but by for from how in into is it its of on or so than that the this to was what when where which who why will with your you'.split(' '));

/** Letters that do not split into a base letter + accent. */
const SPECIAL: Record<string, string> = { ß: 'ss', æ: 'ae', Æ: 'AE', œ: 'oe', Œ: 'OE', ø: 'o', Ø: 'O', ł: 'l', Ł: 'L', đ: 'd', Đ: 'D', þ: 'th', Þ: 'Th', ð: 'd' };

const slugify = (text: string, o: Opts) => {
  let t = text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  t = t.replace(/[ßæÆœŒøØłŁđĐþÞð]/g, (c) => SPECIAL[c] ?? c);
  if (o.and) t = t.replace(/&/g, ' and ').replace(/@/g, ' at ').replace(/\+/g, ' plus ').replace(/%/g, ' percent ');
  t = t.replace(/['’]/g, '');
  if (o.lower) t = t.toLowerCase();
  let words = t.split(/[^A-Za-z0-9]+/).filter(Boolean);
  if (o.stop && words.length > 2) {
    const kept = words.filter((w) => !STOP.has(w.toLowerCase()));
    if (kept.length) words = kept;
  }
  let out = words.join(o.sep);
  // trim at a word boundary so no word is cut in half
  if (o.max > 0 && out.length > o.max) {
    let cut = '';
    for (const w of words) {
      const next = cut ? cut + o.sep + w : w;
      if (next.length > o.max) break;
      cut = next;
    }
    out = cut || out.slice(0, o.max);
  }
  return out;
};

const SAMPLE = `10 Tips for Better Sleep & More Energy
Café Crème: The Ultimate Guide to French Coffee
How to Learn JavaScript in 2026 — A Beginner's Plan
Why Straße Becomes "strasse" in URLs`;

export default function TextToSlug() {
  const [input, setInput] = useState('');
  const [o, setO] = useState<Opts>({ sep: '-', lower: true, max: 60, stop: false, and: true, unique: true, prefix: '' });
  const [note, setNote] = useState<string | null>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const aspect = usePageAspect();
  const set = <K extends keyof Opts>(k: K, v: Opts[K]) => setO((p) => ({ ...p, [k]: v }));

  const rows = useMemo(() => {
    const lines = input.split('\n').map((l) => l.trim()).filter(Boolean);
    const seen = new Map<string, number>();
    return lines.map((title) => {
      let slug = slugify(title, o);
      // repeated slugs get -2, -3 … so every URL is different
      if (o.unique && slug) {
        const n = (seen.get(slug) ?? 0) + 1;
        seen.set(slug, n);
        if (n > 1) slug = `${slug}${o.sep || '-'}${n}`;
      }
      return { title, slug };
    });
  }, [input, o]);

  const output = rows.map((r) => o.prefix + r.slug).join('\n');
  const first = rows[0]?.slug ?? '';
  const longest = rows.reduce((m, r) => Math.max(m, r.slug.length), 0);
  const tooLong = rows.filter((r) => r.slug.length > 60).length;
  const stopFound = rows.reduce((n, r) => n + r.title.toLowerCase().split(/[^a-z]+/).filter((w) => STOP.has(w)).length, 0);
  const dupes = rows.length - new Set(rows.map((r) => slugify(r.title, o))).size;

  const csv = () => {
    const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
    saveText(['title,slug', ...rows.map((r) => `${q(r.title)},${q(o.prefix + r.slug)}`)].join('\n'), 'slugs.csv', 'text/csv;charset=utf-8');
  };

  /* ---------- panels ---------- */

  const stylePanel = (
    <>
      <PanelSection title="Join words with">
        <div className="grid grid-cols-2 gap-2">
          {SEPARATORS.map((s) => (
            <ChoiceTile key={s.title} selected={o.sep === s.value} onClick={() => set('sep', s.value)} title={s.title} hint={s.hint} />
          ))}
        </div>
      </PanelSection>
      <PanelSection>
        <ul className="divide-y divide-gray-100 dark:divide-white/10 -my-3.5">
          <li>
            <ToggleRow title="Small letters" hint="Best for URLs">
              <Switch checked={o.lower} onChange={() => set('lower', !o.lower)} label="Small letters" />
            </ToggleRow>
          </li>
          <li>
            <ToggleRow title="Drop little words" hint="Like a, the, of, and">
              <Switch checked={o.stop} onChange={() => set('stop', !o.stop)} label="Drop little words" />
            </ToggleRow>
          </li>
          <li>
            <ToggleRow title="Spell out symbols" hint="& → and, @ → at, % → percent">
              <Switch checked={o.and} onChange={() => set('and', !o.and)} label="Spell out symbols" />
            </ToggleRow>
          </li>
        </ul>
      </PanelSection>
      <SliderRow
        id="slug-max"
        title="Longest slug"
        value={o.max}
        display={o.max ? `${o.max} characters` : 'No limit'}
        min={0}
        max={120}
        onChange={(v) => set('max', v)}
        minLabel="No limit"
        maxLabel="120"
      />
      <p className="-mt-2 text-sm text-gray-500 dark:text-gray-400">Cuts between words, never in the middle of one. 60 or less is best for search.</p>
    </>
  );

  const listPanel = (
    <>
      <PanelSection title="Add before each slug" hint="Your site address, to get full links">
        <input value={o.prefix} onChange={(e) => set('prefix', e.target.value)} placeholder="https://yoursite.com/blog/" aria-label="Add before each slug" className={fieldClass} />
        <div className="mt-2 flex flex-wrap gap-2">
          {['/blog/', '/products/', 'https://example.com/'].map((p) => (
            <button key={p} type="button" onClick={() => set('prefix', o.prefix === p ? '' : p)} className={cn(pageAction, 'rounded-lg border border-gray-200 dark:border-white/10 px-2.5 py-1.5', o.prefix === p && 'text-ft-purple border-ft-purple')}>
              {p}
            </button>
          ))}
        </div>
      </PanelSection>
      <PanelSection>
        <ToggleRow title="Make every slug different" hint="Repeats get -2, -3 at the end">
          <Switch checked={o.unique} onChange={() => set('unique', !o.unique)} label="Make every slug different" />
        </ToggleRow>
      </PanelSection>
      <PanelSection title="Titles and slugs">
        {rows.length ? (
          <ul className="space-y-2 max-h-[320px] overflow-auto">
            {rows.map((r, i) => (
              <li key={i} className="rounded-xl bg-ft-mist dark:bg-white/5 px-3 py-2">
                <span className="block truncate text-xs text-gray-500 dark:text-gray-400">{r.title}</span>
                <span className="block truncate font-mono text-[13px] text-ft-ink dark:text-white">{r.slug || '—'}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-gray-500 dark:text-gray-400">Put one title on each line to make many slugs at once.</p>
        )}
      </PanelSection>
    </>
  );

  const check = (ok: boolean, good: string, bad: string) => (
    <li className="flex items-start gap-2.5 py-2 text-sm">
      <span className={cn('mt-1 w-2 h-2 rounded-full shrink-0', ok ? 'bg-[#4caf50]' : 'bg-ft-orange')} />
      <span className="text-gray-700 dark:text-gray-300">{ok ? good : bad}</span>
    </li>
  );
  const checkPanel = (
    <>
      <PanelSection>
        <div className="grid grid-cols-2 gap-2">
          <StatTile label="Slugs" value={rows.length} />
          <StatTile label="Longest" value={`${longest} chars`} />
        </div>
      </PanelSection>
      <PanelSection title="Search friendly?">
        {rows.length ? (
          <ul className="divide-y divide-gray-100 dark:divide-white/10">
            {check(tooLong === 0, 'All slugs are 60 characters or less', `${tooLong} slug${tooLong > 1 ? 's are' : ' is'} over 60 characters`)}
            {check(o.lower, 'Small letters only', 'Capital letters can make two URLs for one page')}
            {check(o.sep === '-', 'Hyphens between words, the way Google reads them', 'Google reads hyphens as spaces; others may join words')}
            {check(o.stop || stopFound === 0, 'No filler words', `${stopFound} little word${stopFound > 1 ? 's' : ''} like "the" could go`)}
            {check(dupes === 0 || o.unique, 'Every slug is different', `${dupes} title${dupes > 1 ? 's give' : ' gives'} the same slug`)}
          </ul>
        ) : (
          <p className="text-sm text-gray-500 dark:text-gray-400">Add a title to check it.</p>
        )}
      </PanelSection>
    </>
  );

  /* ---------- page ---------- */

  const page = (
    <Page onFile={(f) => f.text().then(setInput)}>
      <PageSection label="Titles" htmlFor="slug-input">
        <PageTextarea id="slug-input" ref={boxRef} value={input} onChange={setInput} placeholder="Type a title, or paste a list with one title on each line" />
        {note && <p className="pt-1 text-sm text-gray-500">{note}</p>}
      </PageSection>
      <PageSection
        label={rows.length > 1 ? `${rows.length} slugs` : 'Slug'}
        accent
        tint
        divider
        action={
          o.prefix ? (
            <button type="button" className={pageAction} onClick={() => set('prefix', '')}>
              Hide address
            </button>
          ) : undefined
        }
      >
        <PageOutput value={output} mono placeholder="your-slug-shows-here" />
      </PageSection>
    </Page>
  );

  return (
    <div className="w-full">
      <SEOHelmet
        title="Text to Slug — SEO-Friendly URL Slug Generator"
        description="Turn titles into clean URL slugs. Handles accents and special letters, drops filler words, cuts between words, makes many slugs at once and checks them for search."
      />
      <Editor
        tabs={[
          { id: 'style', label: 'Style', icon: SlidersHorizontal, content: stylePanel },
          { id: 'list', label: 'List', icon: ListChecks, content: listPanel },
          { id: 'check', label: 'Check', icon: CheckCircle2, content: checkPanel },
        ]}
        aspect={aspect}
        toolbar={
          <TextInputButtons
            value={input}
            onChange={setInput}
            sample={SAMPLE}
            focusRef={boxRef}
            onNote={(m) => {
              setNote(m);
              setTimeout(() => setNote(null), 2200);
            }}
          />
        }
        actions={
          <>
            {rows.length > 1 && <DownloadAction onClick={csv} label="CSV" />}
            <CopyAction text={output} />
          </>
        }
        canvas={page}
        footer={
          first ? (
            <span className="inline-flex items-center gap-1.5 font-mono">
              <Link2 className="w-3.5 h-3.5" />
              {(o.prefix || 'yoursite.com/') + first}
            </span>
          ) : (
            'One title per line makes one slug per line'
          )
        }
      />
    </div>
  );
}
