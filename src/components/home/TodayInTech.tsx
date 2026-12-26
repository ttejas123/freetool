'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { fetchAll, timeAgo, SOURCES, type NewsItem, type NewsResult, type SourceId } from '@/lib/news';
import { ArrowLeft, ArrowRight, ArrowUpRight, Newspaper, Pause, Play } from 'lucide-react';
import { Eyebrow, PASTELS, PixelatedIcon, Reveal, SectionTitle } from './StudioSections';

/*
 * "Today in tech." on the home page, in the same tiles as "Popular Tools." above it.
 *   Picture tile (left): five stories rotate with a cross-fade. Hovering it slides up a short
 *   summary, reading time or points, and a "Read story" button. Prev / pause / next buttons,
 *   swipe on phones, and ← → keys while the section has focus.
 *   Story tiles (right): source tabs (All / TechCrunch / Dev.to / Hacker News) pick which five
 *   rotate; the active tile turns pastel and fills a progress bar (.news-progress in index.css).
 *   When the bar fills the next story shows, so pausing the bar pauses the rotation (hover,
 *   pause button, section off screen). With reduced motion nothing rotates by itself.
 *   Ticker (below): more headlines drifting sideways, like the Services rows; pauses on hover.
 * Feeds load once the section nears the screen and refresh every 10 minutes; the section hides
 * itself if they cannot be loaded.
 */

const COUNT = 5;
const REFRESH_MS = 10 * 60 * 1000;

type Filter = 'all' | SourceId;
const FILTERS: { id: Filter; label: string }[] = [{ id: 'all', label: 'All' }, ...SOURCES.map((s) => ({ id: s.id, label: s.name }))];

/** Five stories for a filter: pictures first, mixing sources for "All" (with one Hacker News headline). */
const pick = (r: NewsResult, filter: Filter): NewsItem[] => {
  if (filter !== 'all') {
    const l = r.bySource[filter];
    return [...l.filter((x) => x.image), ...l.filter((x) => !x.image)].slice(0, COUNT);
  }
  const pools = [r.bySource.tc, r.bySource.devto].map((l) => l.filter((x) => x.image));
  const out: NewsItem[] = [];
  for (let i = 0; out.length < COUNT && i < 20; i++) {
    for (const p of pools) if (p[i] && out.length < COUNT) out.push(p[i]);
  }
  const hn = r.bySource.hn[0];
  if (hn && out.length >= COUNT) out[2] = hn;
  for (const it of r.items) {
    if (out.length >= COUNT) break;
    if (!out.some((x) => x.id === it.id)) out.push(it);
  }
  return out;
};

const fmt = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k` : String(n));
/** "6 min read · 43 reactions" or "1.9k points · 659 comments". */
const stats = (it: NewsItem) =>
  [
    it.readMinutes ? `${it.readMinutes} min read` : '',
    it.score != null ? `${fmt(it.score)} ${it.source.id === 'hn' ? 'points' : 'reactions'}` : '',
    it.comments != null ? `${fmt(it.comments)} comments` : '',
    !it.readMinutes && it.score == null && it.author ? `By ${it.author}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

const Placeholder = ({ className }: { className: string }) => (
  <div className={`rounded-full bg-gray-200/70 dark:bg-white/[0.06] animate-pulse ${className}`} />
);

const ctrl =
  'w-10 h-10 rounded-full grid place-items-center bg-white/15 text-white backdrop-blur-md hover:bg-white/30 focus-visible:bg-white/30 outline-none transition-colors';

/** One ticker entry. The second (looping) copy is hidden from screen readers and the tab order. */
const TickerItem = ({ item, copy }: { item: NewsItem; copy: boolean }) => (
  <a
    href={item.link}
    target="_blank"
    rel="noopener noreferrer"
    tabIndex={copy ? -1 : undefined}
    aria-hidden={copy || undefined}
    className="group shrink-0 inline-flex items-center gap-3 rounded-full bg-white dark:bg-white/[0.06] pl-3 pr-4 py-2 text-[13px] text-gray-900 dark:text-white hover:bg-ft-lavender hover:text-ft-ink transition-colors"
  >
    <span className={`w-1.5 h-1.5 rounded-full ${item.source.dot}`} aria-hidden="true" />
    <Eyebrow className="opacity-60">{item.source.name}</Eyebrow>
    <span className="max-w-[420px] truncate">{item.title}</span>
    <ArrowUpRight className="w-3.5 h-3.5 opacity-50 transition-transform group-hover:rotate-45" aria-hidden="true" />
  </a>
);

export const TodayInTech = () => {
  const ref = useRef<HTMLElement>(null);
  const touchX = useRef<number | null>(null);
  const [data, setData] = useState<NewsResult | null>(null);
  const [hidden, setHidden] = useState(false);
  const [now, setNow] = useState(0);
  const [filter, setFilter] = useState<Filter>('all');
  const [active, setActive] = useState(0);
  const [hovering, setHovering] = useState(false);
  const [stopped, setStopped] = useState(false);
  const [onScreen, setOnScreen] = useState(false);

  // load when near the screen, then refresh every 10 minutes
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const load = (fresh = false) =>
      fetchAll(fresh)
        .then((r) => {
          setNow(Date.now());
          if (r.items.length < 3) return setHidden(true);
          setData(r);
        })
        .catch(() => setHidden(true));
    const near = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        near.disconnect();
        load();
        timer = setInterval(() => load(true), REFRESH_MS);
      },
      { rootMargin: '600px 0px' }
    );
    near.observe(el);
    const seen = new IntersectionObserver(([e]) => setOnScreen(e.isIntersecting), { threshold: 0.2 });
    seen.observe(el);
    return () => {
      near.disconnect();
      seen.disconnect();
      clearInterval(timer);
    };
  }, []);

  const list = useMemo(() => (data ? pick(data, filter) : []), [data, filter]);
  const ticker = useMemo(() => {
    if (!data) return [];
    const shown = new Set(list.map((x) => x.id));
    return data.items.filter((x) => !shown.has(x.id)).slice(0, 14);
  }, [data, list]);

  if (hidden) return null;
  const n = Math.max(list.length, 1);
  const idx = Math.min(active, list.length - 1);
  const current = list[idx];
  const paused = hovering || stopped || !onScreen;
  const go = (d: number) => setActive((i) => (i + d + n) % n);
  const choose = (f: Filter) => {
    setFilter(f);
    setActive(0);
  };

  return (
    <section ref={ref} className="mx-auto max-w-[1920px] px-3 md:px-4 mb-28 md:mb-36" aria-labelledby="today-in-tech">
      <Reveal className="mb-8 px-1 md:px-2 flex flex-col md:flex-row md:items-end md:justify-between gap-6">
        <SectionTitle>
          <span id="today-in-tech">
            Today
            <br />
            in tech.
          </span>
        </SectionTitle>
        <div className="flex flex-col md:items-end gap-4 max-w-sm">
          <p className="text-xs text-gray-500 dark:text-gray-400 md:text-right">
            <span className="inline-flex items-center gap-1.5 mr-1.5 align-middle">
              <span className="relative flex w-1.5 h-1.5" aria-hidden="true">
                <span className="absolute inset-0 rounded-full bg-ft-orange opacity-70 animate-ping motion-reduce:hidden" />
                <span className="relative w-1.5 h-1.5 rounded-full bg-ft-orange" />
              </span>
              <Eyebrow className="text-gray-900 dark:text-white">Live</Eyebrow>
            </span>
            Fresh from TechCrunch, Dev.to and Hacker News.
          </p>
          <a
            href="/tech-news"
            className="group inline-flex items-center gap-2 text-xs text-gray-900 dark:text-white pb-1 border-b border-gray-900/40 dark:border-white/40 hover:border-gray-900 dark:hover:border-white transition-colors w-fit"
          >
            All news <ArrowUpRight className="w-3.5 h-3.5 transition-transform group-hover:rotate-45" />
          </a>
        </div>
      </Reveal>

      <div
        className={`grid grid-cols-1 md:grid-cols-[minmax(0,8fr)_minmax(0,4fr)] gap-3 ${paused ? 'news-paused' : ''}`}
        onMouseEnter={() => setHovering(true)}
        onMouseLeave={() => setHovering(false)}
        onFocus={() => setHovering(true)}
        onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setHovering(false)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') go(1);
          else if (e.key === 'ArrowLeft') go(-1);
        }}
        role="region"
        aria-roledescription="carousel"
        aria-label="Today's tech stories"
      >
        {/* Picture tile */}
        {current ? (
          <div
            className="group relative h-[440px] md:h-[580px] rounded-[18px] overflow-hidden bg-ft-ink text-white dark:ring-1 dark:ring-white/10"
            onTouchStart={(e) => (touchX.current = e.touches[0].clientX)}
            onTouchEnd={(e) => {
              if (touchX.current == null) return;
              const dx = e.changedTouches[0].clientX - touchX.current;
              touchX.current = null;
              if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1);
            }}
          >
            {list.map((it, i) =>
              it.image ? (
                <img
                  key={it.id}
                  src={it.image}
                  alt=""
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  onError={(e) => (e.currentTarget.style.display = 'none')}
                  className={`absolute inset-0 w-full h-full object-cover transition-[opacity,transform] ease-[cubic-bezier(0.22,1,0.36,1)] [transition-duration:1.2s,6s] motion-reduce:transition-none ${
                    i === idx ? 'opacity-100 scale-100' : 'opacity-0 scale-[1.06]'
                  }`}
                />
              ) : null
            )}
            {!current.image && (
              <span className="absolute inset-0 grid place-items-center text-ft-orange/25" aria-hidden="true">
                <PixelatedIcon icon={Newspaper} className="w-56 h-56" grid={16} />
              </span>
            )}
            <span
              className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent transition-colors duration-500 md:group-hover:via-black/45"
              aria-hidden="true"
            />

            {/* The whole tile opens the story; on hover a summary, stats and a button slide up under the title */}
            <a
              href={current.link}
              target="_blank"
              rel="noopener noreferrer"
              className="absolute inset-0 z-10 p-6 md:p-8 flex flex-col justify-end outline-none"
            >
              <span key={current.id} className="block max-w-3xl anim-fade-up">
                <span className="block text-3xl md:text-5xl font-medium tracking-[-0.045em] leading-[1.02] line-clamp-3">
                  {current.title}
                </span>
                <span className="hidden md:grid grid-rows-[0fr] opacity-0 transition-[grid-template-rows,opacity] duration-500 ease-out group-hover:grid-rows-[1fr] group-hover:opacity-100 group-focus-within:grid-rows-[1fr] group-focus-within:opacity-100">
                  <span className="overflow-hidden">
                    {current.excerpt && <span className="block pt-4 max-w-2xl text-[15px] leading-relaxed text-white/80 line-clamp-2">{current.excerpt}</span>}
                    <span className="pt-5 flex items-center gap-4">
                      <span className="inline-flex items-center gap-2 rounded-full bg-ft-purple text-white px-5 py-2.5 text-sm font-medium">
                        Read story <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
                      </span>
                      <span className="text-[13px] text-white/70">
                        {[current.source.name, timeAgo(current.time, now), stats(current)].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                  </span>
                </span>
              </span>
            </a>

            {/* Prev / pause / next: on hover with a mouse, always on touch screens */}
            <div className="absolute top-4 right-4 md:top-6 md:right-6 z-20 flex items-center gap-2 transition-opacity duration-300 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 [@media(hover:none)]:opacity-100">
              <button type="button" onClick={() => go(-1)} className={ctrl} aria-label="Previous story">
                <ArrowLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setStopped((s) => !s)}
                className={ctrl}
                aria-pressed={stopped}
                aria-label={stopped ? 'Play the stories' : 'Pause the stories'}
              >
                {stopped ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
              </button>
              <button type="button" onClick={() => go(1)} className={ctrl} aria-label="Next story">
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        ) : (
          <div className="h-[440px] md:h-[580px] rounded-[18px] bg-ft-ink dark:ring-1 dark:ring-white/10 p-6 md:p-8 flex flex-col justify-end gap-3" aria-hidden="true">
            <div className="h-8 w-4/5 rounded-full bg-white/10 animate-pulse" />
            <div className="h-8 w-3/5 rounded-full bg-white/10 animate-pulse" />
          </div>
        )}

        {/* Source tabs and story tiles */}
        <div className="flex flex-col gap-3 md:h-[580px] min-w-0">
          <div className="flex gap-1.5 overflow-x-auto hide-scrollbar -mx-3 px-3 md:mx-0 md:px-0" role="tablist" aria-label="News source">
            {FILTERS.map((f) => {
              const on = filter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => choose(f.id)}
                  className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                    on
                      ? 'bg-ft-ink text-white dark:bg-white dark:text-ft-ink'
                      : 'bg-gray-50 dark:bg-white/[0.04] text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/[0.08]'
                  }`}
                >
                  {f.label}
                </button>
              );
            })}
          </div>

          <ol className="flex-1 flex md:flex-col gap-3 overflow-x-auto md:overflow-visible hide-scrollbar -mx-3 px-3 md:mx-0 md:px-0">
            {list.length
              ? list.map((it, i) => {
                  const on = i === idx;
                  return (
                    <li key={it.id} className="shrink-0 md:shrink w-[280px] md:w-auto md:flex-1 md:min-h-0 flex">
                      <a
                        href={it.link}
                        target="_blank"
                        rel="noopener noreferrer"
                        onMouseEnter={() => setActive(i)}
                        onFocus={() => setActive(i)}
                        aria-current={on ? 'true' : undefined}
                        className={`group relative overflow-hidden w-full rounded-[18px] p-4 flex items-center gap-4 transition-colors duration-300 ${
                          on
                            ? `${PASTELS[i % PASTELS.length]} text-ft-ink`
                            : 'bg-gray-50 dark:bg-white/[0.04] text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-white/[0.07]'
                        }`}
                      >
                        <span
                          className={`relative w-14 h-14 shrink-0 rounded-[12px] overflow-hidden bg-[#232323] grid place-items-center transition-transform duration-300 ${
                            on ? '-rotate-6 scale-105' : 'group-hover:-rotate-3'
                          }`}
                          aria-hidden="true"
                        >
                          {it.image ? (
                            <img src={it.image} alt="" loading="lazy" referrerPolicy="no-referrer" className="absolute inset-0 w-full h-full object-cover" />
                          ) : (
                            <PixelatedIcon icon={Newspaper} className="w-8 h-8 text-ft-orange" />
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <Eyebrow className="opacity-60">
                            {it.source.name}
                            {it.time > 0 && <> · {timeAgo(it.time, now)}</>}
                          </Eyebrow>
                          <span className="mt-1 block text-[15px] font-medium tracking-[-0.02em] leading-snug line-clamp-2">{it.title}</span>
                        </span>
                        {on && (
                          <span className="absolute left-4 right-4 bottom-2 h-[3px] rounded-full bg-ft-ink/10 overflow-hidden" aria-hidden="true">
                            <span key={`${filter}-${it.id}-${idx}`} className="news-progress block h-full rounded-full bg-ft-ink" onAnimationEnd={() => go(1)} />
                          </span>
                        )}
                      </a>
                    </li>
                  );
                })
              : Array.from({ length: 5 }, (_, i) => (
                  <li
                    key={i}
                    className="shrink-0 md:shrink w-[280px] md:w-auto md:flex-1 rounded-[18px] bg-gray-50 dark:bg-white/[0.04] p-4 flex items-center gap-4"
                    aria-hidden="true"
                  >
                    <span className="w-14 h-14 rounded-[12px] bg-gray-200/70 dark:bg-white/[0.06] animate-pulse" />
                    <span className="flex-1 space-y-2">
                      <Placeholder className="h-2.5 w-20" />
                      <Placeholder className="h-4 w-4/5" />
                    </span>
                  </li>
                ))}
          </ol>
        </div>
      </div>

      {/* Ticker: more headlines drifting sideways (doubled for a seamless loop), pauses on hover */}
      {ticker.length > 0 && (
        <div className="mt-3 rounded-[18px] bg-gray-50 dark:bg-white/[0.04] flex items-center gap-3 pl-4 md:pl-5 py-3 overflow-hidden">
          <span className="shrink-0 inline-flex items-center gap-2 rounded-full bg-ft-ink text-white dark:bg-white dark:text-ft-ink px-3 py-2">
            <Eyebrow>More headlines</Eyebrow>
          </span>
          <div className="svc-marquee min-w-0 flex-1 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_4%,black_96%,transparent)]">
            <div className="svc-track flex w-max gap-3" style={{ animationDuration: '80s' }}>
              {[false, true].map((copy) => ticker.map((it) => <TickerItem key={`${it.id}-${copy}`} item={it} copy={copy} />))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
