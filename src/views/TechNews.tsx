'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, RotateCw, Search, X } from 'lucide-react';
import { SEOHelmet } from '../components/SEOHelmet';
import { fetchAll, SOURCES, timeAgo, type NewsItem, type NewsResult, type SourceId } from '@/lib/news';

/*
 * /tech-news as a newspaper front page, "The Daily Brief":
 *   masthead with today's date, section tabs and search under a heavy rule;
 *   front page: a lead story with a large picture, three secondary stories, and the
 *   Hacker News front page as a numbered column, split by thin column rules;
 *   then a "Developers" section (Dev.to), an "Industry" section (TechCrunch) and
 *   more from Hacker News. A tab shows one source on its own; search lists matches.
 * Ink on the plain page: no colour except the pictures, few small notes, full width. On phones the
 * section cards become short rows.
 * Headlines use Newsreader (--font-news, loaded in app/tech-news/page.tsx), everything else the site's sans.
 * Every headline opens the original article in a new tab.
 */

const serif = '[font-family:var(--font-news),Georgia,serif]';
const ink = 'text-gray-900 dark:text-white';
const muted = 'text-gray-500 dark:text-gray-400';
const rule = 'border-gray-200 dark:border-white/10';
const heavy = 'border-gray-900 dark:border-white';
const kicker = 'text-[11px] font-medium uppercase tracking-[0.12em]';
const headlineHover = 'group-hover:underline decoration-1 underline-offset-[5px]';

type Tab = 'all' | SourceId;
const TABS: { id: Tab; label: string }[] = [
  { id: 'all', label: 'Front page' },
  { id: 'tc', label: 'Industry' },
  { id: 'devto', label: 'Developers' },
  { id: 'hn', label: 'Hacker News' },
];
const SECTION: Record<SourceId, string> = { tc: 'Industry', devto: 'Developers', hn: 'Hacker News' };

const ext = { target: '_blank', rel: 'noopener noreferrer' } as const;
/** A picture's file name, without folder, size or query. */
const file = (url?: string | null) => (url ?? '').split('?')[0].split('/').pop()?.replace(/-\d+x\d+(?=\.)/, '');
const fmtNum = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k` : String(n));

/** "By Jane Doe · 3 h ago · 6 min read · 120 points · 45 comments", whatever the source has. */
const byline = (it: NewsItem, now: number, opts: { author?: boolean } = {}) =>
  [
    opts.author !== false && it.author ? `By ${it.author}` : '',
    timeAgo(it.time, now),
    it.readMinutes ? `${it.readMinutes} min read` : '',
    it.score != null ? `${fmtNum(it.score)} ${it.source.id === 'hn' ? 'points' : 'reactions'}` : '',
    it.comments != null ? `${fmtNum(it.comments)} comments` : '',
  ]
    .filter(Boolean)
    .join(' · ');

const Kicker = ({ item, label }: { item: NewsItem; label?: string }) => (
  <p className={`${kicker} ${muted}`}>
    {label ?? (item.tags[0] ? `${item.source.name} · ${item.tags[0]}` : item.source.name)}
  </p>
);

/** Article picture; falls back to a quiet tile with the source name if missing or broken. */
const Picture = ({ item, className = 'aspect-[16/9]', eager = false }: { item: NewsItem; className?: string; eager?: boolean }) => {
  const [broken, setBroken] = useState(false);
  return (
    <div className={`relative overflow-hidden bg-gray-100 dark:bg-white/[0.06] ${className}`}>
      {item.image && !broken ? (
        <img
          src={item.image}
          alt=""
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setBroken(true)}
          className="absolute inset-0 w-full h-full object-cover transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.03]"
        />
      ) : (
        <span className={`absolute inset-0 flex items-center justify-center ${serif} italic text-2xl ${muted}`}>
          {item.source.name}
        </span>
      )}
    </div>
  );
};

const Discussion = ({ item }: { item: NewsItem }) =>
  item.discussion && item.discussion !== item.link ? (
    <a href={item.discussion} {...ext} className={`text-[12px] ${muted} hover:text-gray-900 dark:hover:text-white underline-offset-2 hover:underline`}>
      Discussion
    </a>
  ) : null;

/* ─── Story blocks ───────────────────────────────────────────────────────── */

const LeadStory = ({ item, now }: { item: NewsItem; now: number }) => (
  <article>
    <a href={item.link} {...ext} className="group block">
      <Picture item={item} eager />
      <div className="mt-5">
        <Kicker item={item} />
        <h2 className={`mt-3 ${serif} text-[clamp(2.1rem,3.9vw,4.75rem)] font-normal leading-[1.02] tracking-[-0.035em] text-pretty ${ink} ${headlineHover}`}>
          {item.title}
        </h2>
        {item.excerpt && <p className={`mt-4 ${serif} text-lg md:text-xl leading-[1.5] text-gray-700 dark:text-gray-300`}>{item.excerpt}</p>}
      </div>
    </a>
    <p className={`mt-4 text-[13px] ${muted}`}>{byline(item, now)}</p>
  </article>
);

/** Secondary story: optional picture, headline, short excerpt. */
const Story = ({ item, now, picture = false, size = 'md' }: { item: NewsItem; now: number; picture?: boolean; size?: 'md' | 'lg' }) => (
  <article>
    <a href={item.link} {...ext} className="group block">
      {picture && <Picture item={item} className="aspect-[16/9] mb-4" />}
      <Kicker item={item} />
      <h3
        className={`mt-2 ${serif} font-medium tracking-[-0.01em] ${ink} ${headlineHover} ${
          size === 'lg' ? 'text-[26px] leading-[1.12]' : 'text-[21px] leading-[1.18]'
        }`}
      >
        {item.title}
      </h3>
      {item.excerpt && <p className={`mt-2 text-[14px] leading-relaxed line-clamp-2 ${muted}`}>{item.excerpt}</p>}
    </a>
    <p className={`mt-3 text-[12px] ${muted}`}>{byline(item, now, { author: size === 'lg' })}</p>
  </article>
);

/** Numbered Hacker News line. */
const Ranked = ({ item, n, now, compact = false }: { item: NewsItem; n: number; now: number; compact?: boolean }) => (
  <li className={`flex gap-4 py-4 border-t ${rule} first:border-t-0 first:pt-0`}>
    <span className={`${serif} text-[28px] leading-none w-8 shrink-0 tabular-nums font-normal ${muted}`}>{n}</span>
    <div className="min-w-0">
      <a href={item.link} {...ext} className="group block">
        <span className={`${serif} text-[18px] leading-[1.25] font-medium ${ink} ${headlineHover}`}>{item.title}</span>
      </a>
      <p className={`mt-1.5 text-[12px] ${muted} flex flex-wrap gap-x-2`}>
        <span className="truncate max-w-[12rem]">{item.domain}</span>
        {compact ? (
          <span>
            {item.score != null && `${fmtNum(item.score)} pts`}
            {item.comments != null && ` · ${fmtNum(item.comments)} comments`}
          </span>
        ) : (
          <>
            <span>{byline(item, now, { author: false })}</span>
            <Discussion item={item} />
          </>
        )}
      </p>
    </div>
  </li>
);

/** Section opener: heavy rule, serif title, note and a link to the full section. */
const SectionHead = ({ id, onOpen }: { id: SourceId; onOpen?: () => void }) => (
  <div className={`flex items-end justify-between gap-6 border-t ${heavy} pt-5 mb-8`}>
    <h2 className={`${serif} text-4xl md:text-6xl font-normal tracking-[-0.035em] leading-[1] ${ink}`}>{SECTION[id]}</h2>
    {onOpen && (
      <button type="button" onClick={onOpen} className={`group inline-flex items-center gap-1.5 text-[13px] font-medium ${ink} shrink-0`}>
        See all <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
      </button>
    )}
  </div>
);

/** A story in a section: picture, headline and time. A short row with a small picture on phones. */
const Card = ({ item, now }: { item: NewsItem; now: number }) => (
  <article>
    <a href={item.link} {...ext} className="group flex flex-row-reverse sm:block justify-between gap-5">
      <Picture item={item} className="w-28 h-20 sm:w-full sm:h-auto sm:aspect-[3/2] shrink-0 sm:mb-5" />
      <div className="min-w-0">
        <h3 className={`${serif} font-medium text-[20px] sm:text-[24px] leading-[1.15] tracking-[-0.015em] text-pretty ${ink} ${headlineHover}`}>{item.title}</h3>
        <p className={`mt-2 sm:mt-3 text-[13px] ${muted}`}>
          {[timeAgo(item.time, now), item.readMinutes ? `${item.readMinutes} min read` : ''].filter(Boolean).join(' · ')}
        </p>
      </div>
    </a>
  </article>
);

const CardGrid = ({ items, now }: { items: NewsItem[]; now: number }) => (
  <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-7 sm:gap-y-14">
    {items.map((it) => (
      <Card key={it.id} item={it} now={now} />
    ))}
  </div>
);

const RankedColumns = ({ items, start, now }: { items: NewsItem[]; start: number; now: number }) => (
  <ol className="grid md:grid-cols-2 gap-x-12 [&>li:nth-child(2)]:md:border-t-0 [&>li:nth-child(2)]:md:pt-0">
    {items.map((it, i) => (
      <Ranked key={it.id} item={it} n={start + i} now={now} />
    ))}
  </ol>
);

/* ─── Views ──────────────────────────────────────────────────────────────── */

const FrontPage = ({ data, now, open }: { data: NewsResult; now: number; open: (t: Tab) => void }) => {
  const { tc, devto, hn } = data.bySource;
  const withPic = (l: NewsItem[]) => l.filter((x) => x.image);
  const lead = withPic(tc)[0] ?? withPic(devto)[0] ?? data.items[0];
  const used = new Set([lead?.id]);
  const take = (list: NewsItem[], n: number) => {
    const out = list.filter((x) => !used.has(x.id)).slice(0, n);
    out.forEach((x) => used.add(x.id));
    return out;
  };
  const second = [...take(tc, 2), ...take(devto, 1)];
  // one picture in this column, and never the lead's again (sources reuse pictures across a series)
  const pictured = second.find((x) => x.image && file(x.image) !== file(lead?.image));
  const hnTop = take(hn, 6);
  const developers = take(devto, 4);
  const industry = take(tc, 4);
  const hnMore = take(hn, 8);

  return (
    <>
      <section className="grid lg:grid-cols-12 gap-y-10">
        <div className="lg:col-span-6 lg:pr-8">{lead && <LeadStory item={lead} now={now} />}</div>
        <div className={`lg:col-span-3 lg:px-8 lg:border-l ${rule} space-y-7 [&>*+*]:pt-7 [&>*+*]:border-t [&>*+*]:border-gray-200 dark:[&>*+*]:border-white/10`}>
          {second.map((it) => (
            <Story key={it.id} item={it} now={now} picture={it === pictured} />
          ))}
        </div>
        {hnTop.length > 0 && (
          <aside className={`lg:col-span-3 lg:pl-8 lg:border-l ${rule}`} aria-labelledby="hn-top">
            <div className={`border-t ${heavy} lg:border-t-0 pt-4 lg:pt-0 mb-5 flex items-baseline justify-between`}>
              <h2 id="hn-top" className={`${serif} text-2xl font-medium ${ink}`}>
                Hacker News
              </h2>
              <button type="button" onClick={() => open('hn')} className={`text-[12px] ${muted} hover:text-gray-900 dark:hover:text-white`}>
                All 30
              </button>
            </div>
            <ol>
              {hnTop.map((it, i) => (
                <Ranked key={it.id} item={it} n={i + 1} now={now} compact />
              ))}
            </ol>
          </aside>
        )}
      </section>

      {developers.length > 0 && (
        <section className="mt-16 md:mt-24">
          <SectionHead id="devto" onOpen={() => open('devto')} />
          <CardGrid items={developers} now={now} />
        </section>
      )}
      {industry.length > 0 && (
        <section className="mt-16 md:mt-24">
          <SectionHead id="tc" onOpen={() => open('tc')} />
          <CardGrid items={industry} now={now} />
        </section>
      )}
      {hnMore.length > 0 && (
        <section className="mt-16 md:mt-24">
          <SectionHead id="hn" onOpen={() => open('hn')} />
          <RankedColumns items={hnMore} start={hnTop.length + 1} now={now} />
        </section>
      )}
    </>
  );
};

const SourcePage = ({ id, items, now }: { id: SourceId; items: NewsItem[]; now: number }) => {
  if (id === 'hn')
    return (
      <section>
        <SectionHead id="hn" />
        <RankedColumns items={items} start={1} now={now} />
      </section>
    );
  const [first, ...rest] = items;
  return (
    <section>
      <SectionHead id={id} />
      {first && (
        <div className={`grid lg:grid-cols-12 gap-8 pb-12 mb-12 border-b ${rule}`}>
          <div className="lg:col-span-7">
            <a href={first.link} {...ext} className="group block">
              <Picture item={first} eager />
            </a>
          </div>
          <div className="lg:col-span-5 flex flex-col justify-center">
            <Story item={first} now={now} size="lg" />
          </div>
        </div>
      )}
      <CardGrid items={rest} now={now} />
    </section>
  );
};

/** Search results: one line per story with a small picture. */
const Results = ({ items, query, now }: { items: NewsItem[]; query: string; now: number }) => (
  <section>
    <p className={`${serif} text-3xl ${ink}`}>
      {items.length} {items.length === 1 ? 'story' : 'stories'} for &ldquo;{query}&rdquo;
    </p>
    <ul className="mt-8">
      {items.map((it) => (
        <li key={it.id} className={`py-5 border-t ${rule}`}>
          <a href={it.link} {...ext} className="group flex gap-5">
            {it.image && <Picture item={it} className="hidden sm:block w-40 aspect-[16/10] shrink-0" />}
            <span className="min-w-0">
              <Kicker item={it} />
              <span className={`mt-1.5 block ${serif} text-[22px] leading-[1.2] font-medium ${ink} ${headlineHover}`}>{it.title}</span>
              <span className={`mt-1.5 block text-[12px] ${muted}`}>{byline(it, now)}</span>
            </span>
          </a>
        </li>
      ))}
    </ul>
  </section>
);

const Skeleton = () => (
  <div className="grid lg:grid-cols-12 gap-8" aria-hidden="true">
    <div className="lg:col-span-6 space-y-4">
      <div className="aspect-[16/9] bg-gray-100 dark:bg-white/[0.06] animate-pulse" />
      <div className="h-8 w-5/6 rounded bg-gray-100 dark:bg-white/[0.06] animate-pulse" />
      <div className="h-8 w-2/3 rounded bg-gray-100 dark:bg-white/[0.06] animate-pulse" />
    </div>
    {[0, 1].map((c) => (
      <div key={c} className="lg:col-span-3 space-y-6">
        {[0, 1, 2].map((r) => (
          <div key={r} className="space-y-2">
            <div className="h-3 w-24 rounded bg-gray-100 dark:bg-white/[0.06] animate-pulse" />
            <div className="h-5 w-full rounded bg-gray-100 dark:bg-white/[0.06] animate-pulse" />
            <div className="h-5 w-3/4 rounded bg-gray-100 dark:bg-white/[0.06] animate-pulse" />
          </div>
        ))}
      </div>
    ))}
  </div>
);

/* ─── Page ───────────────────────────────────────────────────────────────── */

export const TechNews = () => {
  const [data, setData] = useState<NewsResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>('all');
  const [query, setQuery] = useState('');
  const [now, setNow] = useState(0); // set in the browser: the published HTML would keep the build's date

  const load = useCallback(async (fresh = false) => {
    setLoading(true);
    try {
      setData(await fetchAll(fresh));
    } finally {
      setNow(Date.now());
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const first = setTimeout(() => setNow(Date.now()), 0);
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [load]);

  const open = (t: Tab) => {
    setTab(t);
    setQuery('');
    document.getElementById('news-top')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const q = query.trim().toLowerCase();
  const results = useMemo(
    () =>
      !data || !q
        ? []
        : data.items.filter((it) => [it.title, it.author, it.domain, it.excerpt, ...it.tags].some((f) => f.toLowerCase().includes(q))),
    [data, q]
  );

  const today = now && new Date(now).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const allFailed = !loading && data && data.items.length === 0;

  return (
    <div className="pt-10 md:pt-12 pb-20 md:pb-28">
      <SEOHelmet title="Tech News: The Daily Brief" description="Today’s tech news from TechCrunch, Dev.to and Hacker News on one front page." />
      <div className="mx-auto max-w-[1920px] px-4 md:px-6">
        {/* Masthead */}
        <header className={`border-b ${heavy}`}>
          <div className={`flex flex-wrap items-center justify-between gap-x-6 gap-y-2 pb-3 border-b ${rule} text-[12px] ${muted}`}>
            <span>{today || '\u00a0'}</span>
            <span className="inline-flex items-center gap-3">
              <span aria-live="polite">{loading ? 'Updating…' : data?.at ? `Updated ${timeAgo(data.at, now)}` : ''}</span>
              <button
                type="button"
                onClick={() => load(true)}
                disabled={loading}
                className="inline-flex items-center gap-1 hover:text-gray-900 dark:hover:text-white disabled:opacity-50"
              >
                <RotateCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
                Refresh
              </button>
            </span>
          </div>
          <h1 className={`pt-5 pb-7 md:pt-6 md:pb-10 text-center ${serif} text-[clamp(3.2rem,14.2vw,17.5rem)] font-normal leading-[0.86] tracking-[-0.045em] whitespace-nowrap ${ink}`}>
            The Daily Brief
          </h1>
        </header>

        {/* Sections and search */}
        <nav id="news-top" className={`scroll-mt-24 flex flex-col md:flex-row md:items-center justify-between gap-4 py-3 border-b ${rule} mb-10`} aria-label="News sections">
          <div className="flex gap-6 overflow-x-auto no-scrollbar -mx-1 px-1">
            {TABS.map((t) => {
              const on = tab === t.id && !q;
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => open(t.id)}
                  className={`relative whitespace-nowrap py-1.5 text-[14px] font-medium transition-colors ${
                    on ? ink : `${muted} hover:text-gray-900 dark:hover:text-white`
                  } after:absolute after:left-0 after:right-0 after:-bottom-[13px] after:h-[2px] ${on ? 'after:bg-gray-900 dark:after:bg-white' : 'after:bg-transparent'}`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
          <div className="relative md:w-72">
            <label htmlFor="news-search" className="sr-only">
              Search the news
            </label>
            <Search className={`absolute left-0 top-1/2 -translate-y-1/2 w-4 h-4 ${muted}`} aria-hidden="true" />
            <input
              id="news-search"
              type="text"
              inputMode="search"
              placeholder="Search the news"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className={`w-full bg-transparent border-0 rounded-none pl-6 pr-7 py-1.5 text-[14px] ${ink} placeholder:text-gray-400 dark:placeholder:text-gray-500 outline-none`}
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className={`absolute right-0 top-1/2 -translate-y-1/2 p-1 ${muted} hover:text-gray-900 dark:hover:text-white`}
                aria-label="Clear search"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </nav>

        {data && data.failed.length > 0 && !allFailed && (
          <p className={`-mt-4 mb-8 text-[13px] ${muted}`}>{data.failed.join(' and ')} could not be loaded right now.</p>
        )}

        {!data ? (
          <Skeleton />
        ) : allFailed ? (
          <div className="py-24 text-center">
            <p className={`${serif} text-4xl ${ink}`}>The presses are quiet.</p>
            <p className={`mt-3 ${muted}`}>The news sources didn&rsquo;t respond. You may be offline.</p>
            <button type="button" onClick={() => load(true)} className={`mt-8 text-[14px] font-medium underline underline-offset-4 ${ink}`}>
              Try again
            </button>
          </div>
        ) : q ? (
          results.length ? (
            <Results items={results} query={query.trim()} now={now} />
          ) : (
            <div className="py-24 text-center">
              <p className={`${serif} text-4xl ${ink}`}>Nothing on &ldquo;{query.trim()}&rdquo; today.</p>
              <button type="button" onClick={() => setQuery('')} className={`mt-8 text-[14px] font-medium underline underline-offset-4 ${ink}`}>
                Back to the front page
              </button>
            </div>
          )
        ) : tab === 'all' ? (
          <FrontPage data={data} now={now} open={open} />
        ) : (
          <SourcePage id={tab} items={data.bySource[tab]} now={now} />
        )}

        <p className={`mt-24 pt-5 border-t ${rule} text-[12px] ${muted}`}>
          Stories come from the public APIs of {SOURCES.map((s) => s.name).join(', ')} and link to the original articles. FreeTool doesn&rsquo;t host them.
        </p>
      </div>
    </div>
  );
};
