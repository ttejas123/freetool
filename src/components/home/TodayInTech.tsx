'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Newspaper } from 'lucide-react';
import { fetchAll, type NewsItem, type NewsResult } from '@/lib/news';
import { PixelatedIcon, Reveal, SectionHead } from './StudioSections';

/*
 * "Today in tech." on the home page: two large pictures with a headline each; the source shows on hover. The rest,
 * with sources, times and search, is on /tech-news.
 * Feeds load once the section nears the screen and refresh every 10 minutes; the section hides itself
 * if they cannot be loaded.
 */

const COUNT = 2;
const REFRESH_MS = 10 * 60 * 1000;

/** The newest stories with a picture; TechCrunch first, as its pictures are photographs that crop well. */
const pick = (r: NewsResult): NewsItem[] => {
  const { tc, devto, hn } = r.bySource;
  const all = [...tc, ...devto, ...hn];
  return [...all.filter((x) => x.image), ...all.filter((x) => !x.image)].slice(0, COUNT);
};

const picture = 'relative grid place-items-center overflow-hidden rounded-[20px] bg-gray-100 dark:bg-white/[0.06] h-[230px] md:h-[clamp(300px,34vw,660px)]';

/** Picture and headline; the pixel newspaper when there is no picture or it fails to load. */
const Story = ({ item }: { item: NewsItem }) => (
  <a href={item.link} target="_blank" rel="noopener noreferrer" className="group block text-gray-900 dark:text-white">
    <span className={`${picture} text-gray-400 dark:text-gray-500`} aria-hidden="true">
      <PixelatedIcon icon={Newspaper} className="h-28 w-28" />
      {item.image && (
        <img
          src={item.image}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={(e) => (e.currentTarget.style.display = 'none')}
          className="absolute inset-0 h-full w-full object-cover transition-transform duration-[1.2s] ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.03] motion-reduce:transition-none"
        />
      )}
    </span>
    <h3 className="mt-5 md:mt-6 max-w-[26em] text-[clamp(1.35rem,1.9vw,2.25rem)] font-light tracking-[-0.04em] leading-[1.15] text-pretty line-clamp-2">{item.title}</h3>
    <span className="mt-2 block text-sm md:text-[15px] font-light text-gray-500 dark:text-gray-400 opacity-0 -translate-y-1 transition-[opacity,translate] duration-500 ease-out group-hover:opacity-100 group-hover:translate-y-0 group-focus-visible:opacity-100 group-focus-visible:translate-y-0 motion-reduce:transition-none">{item.source.name}</span>
  </a>
);

export const TodayInTech = () => {
  const ref = useRef<HTMLElement>(null);
  const [data, setData] = useState<NewsResult | null>(null);
  const [hidden, setHidden] = useState(false);

  // load when near the screen, then refresh every 10 minutes
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const load = (fresh = false) =>
      fetchAll(fresh)
        .then((r) => {
          if (r.items.length < COUNT) return setHidden(true);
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
    return () => {
      near.disconnect();
      clearInterval(timer);
    };
  }, []);

  const stories = useMemo(() => (data ? pick(data) : []), [data]);
  if (hidden) return null;

  return (
    <section ref={ref} aria-label="Today in tech" className="mx-auto max-w-[1920px] px-4 md:px-6 mb-28 md:mb-36">
      <SectionHead
        title={
          <>
            Today
            <br />
            in tech.
          </>
        }
        text={
          <>
            <span className="mr-2.5 text-gray-900 dark:text-white">
              <span className="mr-2 inline-block h-2 w-2 rounded-full bg-ft-orange align-[0.08em]" aria-hidden="true" />
              Live
            </span>
            Fresh from TechCrunch, Dev.to and Hacker News.
          </>
        }
        href="/tech-news/"
        link="All news"
      />

      <Reveal className="grid gap-x-3 gap-y-10 md:grid-cols-[2fr_1fr]">
        {stories.length
          ? stories.map((it) => <Story key={it.id} item={it} />)
          : Array.from({ length: COUNT }, (_, i) => (
              <div key={i} aria-hidden="true">
                <span className={picture} />
                <span className="mt-6 block h-7 w-3/4 rounded bg-gray-100 dark:bg-white/[0.06]" />
              </div>
            ))}
      </Reveal>
    </section>
  );
};
